import unittest
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

import main
from paper_selection import distribution_request, distributed_paper
from test_main import TEST_MODEL, parse_sse, tool_call


class StageRecoveryTest(unittest.TestCase):
    def setUp(self):
        self.review = main.review_write
        self.client = TestClient(main.app, headers={"Authorization": "Bearer local-test"})
        self.body = {**TEST_MODEL, "activity": {"date": "2026-12-15"},
                     "noteAccess": {"port": 12345, "token": "a" * 64},
                     "message": "一、知识点教学 讲栈。 二、智能组卷 创建一份试卷，共1道题。 三、复习总结 讲队列。"}
        self.enterContext(patch("main.review_write", return_value=None))
        self.enterContext(patch("main.needs_review", return_value=False))

    def stream(self, replies, **more):
        with patch("main.complete", side_effect=replies) as model:
            result = self.client.post("/v7/stream", json={**self.body, **more})
        events = parse_sse(result.text)
        self.assertEqual("done", events[-1][0])
        return events[-1][1], {k: v for e, d in events if e == "checkpoint" for k, v in d.items()}, model

    def test_live_stage_timeline_interleaves_provider_text_and_tools(self):
        reads = tool_call("today_activity")
        other = tool_call("query_practice", operation="records", unsupported=1)["tool_calls"][0]
        other["id"] = "other"
        reads["tool_calls"].append(other)
        replies = iter([reads, {"content": "栈"}, {"content": "示例"}, {"content": "队列"}])

        async def stream(*args, **kwargs):
            self.assertTrue(kwargs["show_thinking"])
            yield "reasoning", "核对"
            yield "reasoning", "资料"
            yield "message", next(replies)

        with patch("main.complete_stream", stream):
            events = parse_sse(self.client.post("/v7/stream", json={**self.body, "readOnly": True}).text)
        self.assertEqual("done", events[-1][0])
        done = events[-1][1]
        steps = done["processSteps"]
        self.assertEqual(["phase", "phase", "reasoning", "tool", "tool", "reasoning", "phase", "reasoning",
                          "phase", "reasoning"], [s["kind"] for s in steps])
        self.assertEqual("核对资料", steps[2]["thinking"])
        self.assertEqual("blocked", steps[4]["status"])
        self.assertEqual(steps[3]["durationMs"], steps[4]["durationMs"])
        self.assertGreaterEqual(steps[3]["durationMs"], 100)
        self.assertEqual(done["reasoningMs"], sum(d["durationMs"] for k, d in events if k == "reasoning_end"))
        self.assertNotIn("核对资料", done["message"])
        self.assertEqual(["running", "running", "done", "blocked"],
                         [d["status"] for k, d in events if k == "process" and d["kind"] == "tool"])

    def test_paper_review_is_outside_tool_timer_and_display(self):
        paper = tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": "栈", "questionIds": ["exam-2020-01"]}])
        replies = iter([{"content": "栈"}, paper, {"content": '{"verdict":"通过","issues":[]}'}, {"content": "队列"}])

        async def stream(*args, **kwargs):
            if kwargs.get("review_id"):
                self.assertFalse(kwargs["show_thinking"])
                self.assertIsNone(main.stage_rounds.get().finish_tools)
                yield "reasoning", "仅供内部审查"
            yield "message", next(replies)

        with patch("main.review_write", self.review), patch("main.complete_stream", stream):
            events = parse_sse(self.client.post("/v7/stream", json=self.body).text)
        self.assertNotIn("仅供内部审查", str(events))
        self.assertEqual("栈", events[-1][1]["paperWrites"][0]["title"])
        self.assertEqual(["running", "done"], [data["status"] for event, data in events
                                                if event == "process" and data["kind"] == "tool"])

    def test_resume_skips_delivered_writes_and_restores_unsubmitted_preview(self):
        paper = tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": "练习", "questionIds": ["exam-2020-01"]}])
        result, saved, _ = self.stream([{"content": "栈"}, paper, HTTPException(403)])
        self.assertTrue(result["partial"])
        self.assertIn("权限不足", result["message"])
        self.assertEqual({"1", "2"}, set(saved))
        recovered, _, model = self.stream([{"content": "队列"}], completed=saved)
        self.assertEqual(1, model.await_count)
        self.assertEqual(result["paperWrites"], recovered["paperWrites"])
        saved["2"]["delivered"] = True
        final, _, model = self.stream([{"content": "队列"}], completed=saved)
        self.assertNotIn("paperWrites", final)
        self.assertIn("exam-2020-01", str(model.call_args.args[1]))
        self.assertFalse(final["partial"])

    def test_pending_paper_stage_only_repeats_review(self):
        paper = tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": "原卷", "questionIds": ["exam-2020-01"]}])
        with patch("main.review_write", self.review):
            result, saved, _ = self.stream([{"content": "栈"}, paper, {"content": ""}, {"content": ""}, {"content": "队列"}])
        self.assertTrue(result["partial"])
        self.assertNotIn("paperWrites", result)
        self.assertIn("原卷", result["message"])
        self.assertIn("review", saved["2"])
        recovered, _, model = self.stream([{"content": '{"verdict":"通过","issues":[]}'}], completed=saved)
        self.assertEqual(1, model.await_count)
        self.assertFalse(recovered["partial"])
        self.assertEqual("原卷", recovered["paperWrites"][0]["title"])

    def test_interrupted_read_stage_resumes_from_prefix(self):
        partial = {"content": "栈的特点", "truncated": True, "interrupted": True}
        task = "一、知识点教学 栈 二、知识点教学 队列 三、复习总结 栈与队列"
        result, saved, _ = self.stream([partial, HTTPException(502), {"content": "队列"}, {"content": "小结"}],
                                       message=task)
        self.assertTrue(result["partial"])
        self.assertEqual("栈的特点", saved["1"]["prefix"])
        recovered, _, model = self.stream([{"content": "是后进先出。"}], message=task, completed=saved)
        self.assertEqual(1, model.await_count)
        self.assertIn("栈的特点是后进先出。", recovered["message"])
        self.assertFalse(recovered["partial"])

    def test_bounded_timeout_and_refusal(self):
        error = HTTPException(502, {"failure": "read_timeout"})
        result, saved, model = self.stream([error, error, {"content": "抱歉，我无法执行。"}, {"content": "队列"}],
                                           readOnly=True)
        self.assertIn("读取模型结果超时", result["message"])
        self.assertIn("重试 1 次", str(result["processSteps"]))
        self.assertEqual({"3"}, set(saved))
        self.assertEqual(4, model.await_count)
        self.assertNotIn("paperWrites", result)

    def test_invalid_read_does_not_discard_peer_result(self):
        reads = tool_call("today_activity")
        bad = tool_call("query_practice", operation="records", unsupported=1)["tool_calls"][0]
        bad["id"] = "other"
        reads["tool_calls"].append(bad)
        result, _, model = self.stream([reads, {"content": "栈"}, {"content": "示例"}, {"content": "队列"}],
                                       readOnly=True)
        outputs = [m["content"] for m in model.call_args_list[1].args[1] if m["role"] == "tool"]
        self.assertEqual(2, len(outputs))
        self.assertIn("参数", outputs[1])
        self.assertIn("2026-12-15", outputs[0])
        self.assertIn("队列", result["message"])

    def test_invalid_review_retries_once_without_losing_text(self):
        task = "一、知识点教学 栈 二、制定学习计划 制定计划。 三、复习总结 队列"
        result, saved, model = self.stream([{"content": value} for value in ("栈", "原计划", "invalid", "invalid", "队列")],
                                           message=task)
        self.assertEqual(5, model.await_count)
        self.assertIn("复查结果格式无效", result["message"])
        self.assertIn("原计划", result["message"])
        self.assertNotIn("工具参数校验失败", result["message"])
        self.assertTrue(result["partial"])
        self.assertEqual({"1", "3"}, {k for k, v in saved.items() if "outcome" in v})
        self.assertEqual("原计划", saved["2"]["answer"])
        resumed, _, model = self.stream([{"content": '{"verdict":"通过","issues":[]}'}],
                                        message=task, completed=saved)
        self.assertEqual(1, model.await_count)
        self.assertIn("原计划", resumed["message"])
        self.assertFalse(resumed["partial"])

    def test_plan_tools_only_when_authorized(self):
        for token, allowed in [("写入课表", True), ("不要写入课表", False), ("只读，写入课表", False)]:
            task = f"一、知识点教学 栈 二、制定学习计划 制定两天计划，{token}。 三、复习总结 队列"
            with patch("main.review_steps", return_value=empty_review()):
                _, _, model = self.stream([{"content": "文字"}] * 3, message=task)
            names = {t["function"]["name"] for t in model.call_args_list[1].args[2]}
            self.assertEqual(allowed, "plan_schedule_changes" in names)
            self.assertNotIn("plan_practice_papers", names)


async def empty_review():
    yield "计划"


class DistributionTest(unittest.TestCase):
    def test_exact_counts_wrong_minimum_and_exclusions(self):
        task = "共3道题，数据结构2道、操作系统1道，简单题1道、中等题2道，至少包含1道曾经做错的题"
        data = {"catalog": {str(i): {"subject": s, "level": level, "topics": []}
                            for i, (s, level) in enumerate([("数据结构", "简单"), ("数据结构", "中等"),
                                                          ("操作系统", "简单"), ("操作系统", "中等")])},
                "history": {"3": {"wrong": 1}}}
        request = distribution_request(task)
        paper, gap = distributed_paper(task, request, data, {"2"})
        self.assertIsNone(gap)
        self.assertEqual({"0", "1", "3"}, set(paper["questionIds"]))
        paper, gap = distributed_paper(task, request, data, {"3"})
        self.assertIsNone(paper)
        self.assertIn("仅有 0", gap)

    def test_score_verification(self):
        task = "2道单项选择题和2道综合应用题，单项选择题每题2分，共4分。综合应用题共10分。数据结构7分、操作系统7分。总分14分"
        data = {"history": {}, "catalog": {s+k: {"subject": s, "type": k, "topics": []}
                                          for s in ("数据结构", "操作系统") for k in ("单选题", "综合题")}}
        paper, gap = distributed_paper(task, distribution_request(task), data, set())
        self.assertIsNone(gap)
        self.assertEqual([2, 2, 5, 5], list(paper["settings"]["points"].values()))
        paper, gap = distributed_paper(task.replace("14分", "15分"), distribution_request(task), data, set())
        self.assertIsNone(paper)
        self.assertIn("实际 14", gap)
