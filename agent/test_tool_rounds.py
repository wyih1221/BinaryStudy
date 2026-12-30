import json
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import main
from test_main import tool_call


def reads(*ids):
    return {"tool_calls": [
        {"id": f"call_{i}", "type": "function", "function": {
            "name": "read_note", "arguments": json.dumps({"id": note_id})}}
        for i, note_id in enumerate(ids)
    ]}


class ToolRoundsTest(unittest.TestCase):
    def ask(self, message, replies, path="run", lookup=None):
        client = TestClient(main.app, headers={"Authorization": "Bearer local-test"})
        body = {"message": message, "activity": {}, "model": "test", "baseUrl": "https://example.org", "contextWindow": 128000,
                "noteAccess": {"port": 12345, "token": "a" * 64}}
        actions = iter(replies)

        async def stream(*args, **kwargs):
            yield "message", next(actions)

        with patch("main.complete", side_effect=actions) as model, \
                patch("main.complete_stream", side_effect=stream) as streaming, \
                patch("main.note_data", side_effect=lookup or (lambda access, op, args: args)) as note:
            response = client.post("/v7/" + path, json=body)
        self.assertEqual(200, response.status_code)
        return response.text, model.call_count + streaming.call_count, note.call_count

    def test_five_reads_one_round_then_exit(self):
        for path in ("run", "stream"):
            with self.assertLogs(main.round_logger, "INFO") as logs:
                text, requests, calls = self.ask("查询笔记", [reads(1, 2, 3, 4, 5), {"content": "查询完毕"}], path)
            self.assertIn("查询完毕", text)
            self.assertEqual((2, 5), (requests, calls))
            self.assertIn("round=1 limit=6 calls=5", " ".join(logs.output))

    def test_extend_at_22_then_finish_on_27(self):
        paper = tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": "练习卷", "questionIds": ["exam-2009-01"]}])
        for path in ("run", "stream"):
            with self.assertLogs(main.round_logger, "INFO") as logs, patch("main.review_write", return_value=None):
                text, requests, calls = self.ask("逐页查询指定笔记并创建一套试卷", [
                    *[reads(i) for i in range(1, 27)], paper], path)
            self.assertIn("paperWrites", text)
            self.assertEqual((27, 26), (requests, calls))
            self.assertIn("round=22 before=24 after=32", " ".join(logs.output))
            self.assertIn("round=27 limit=32 calls=27", " ".join(logs.output))

    def test_repeat_and_three_empty_results_stop(self):
        for ids, expected in [([1, 1, 1, 1], 1), ([1, 2, 3, 4], 3)]:
            text, _, calls = self.ask("查询指定的27篇笔记", [reads(i) for i in ids] * 5,
                                      lookup=lambda *args: {"items": []})
            self.assertEqual(expected, calls)
            self.assertIn("连续 3 轮", text)
            self.assertIn("未读", text)

    def test_hard_limit_never_dispatches_49th(self):
        text, requests, calls = self.ask("查询指定的60篇笔记", [reads(i) for i in range(1, 61)])
        self.assertEqual((48, 48), (requests, calls))
        self.assertIn("48 轮", text)
        self.assertIn("未读", text)

    def test_stop_mid_batch(self):
        for path in ("run", "stream"):
            with patch("main.Request.is_disconnected", side_effect=[False, False, True]):
                text, _, calls = self.ask("查询笔记", [reads(1, 2, 3, 4, 5), {"content": "错误"}], path)
            self.assertEqual(1, calls)
            self.assertIn("用户停止", text)
            self.assertIn("笔记 1", text)
            self.assertIn("笔记 2", text)

    def test_count_and_token_limits(self):
        with patch("main.MAX_TOOL_CALLS", 2):
            text, requests, calls = self.ask("查询笔记", [reads(1, 2, 3, 4)])
        self.assertEqual((1, 2), (requests, calls))
        self.assertIn("次数预算", text)
        with patch("main.MAX_TURN_TOKENS", 1):
            text, requests, calls = self.ask("查询笔记", [reads(1)])
        self.assertEqual((0, 0), (requests, calls))
        self.assertIn("Token 预算", text)

    def test_budget_checked_before_next_dispatch(self):
        text, _, calls = self.ask("查询笔记", [reads(1, 2, 3), {"content": "错误"}],
                                  lookup=lambda *args: {"body": "文" * 130000})
        self.assertEqual(1, calls)
        self.assertIn("预算", text)
