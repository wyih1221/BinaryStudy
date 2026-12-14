import json
import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from main import app


def tool_call(name, **arguments):
    return {"tool_calls": [{
        "id": name,
        "type": "function",
        "function": {"name": name, "arguments": json.dumps(arguments, ensure_ascii=False)},
    }]}


class RecentNoteTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app, headers={"Authorization": "Bearer local-test"})

    def send(self, message, notes, path="/v2/run"):
        response = self.client.post(path, json={"message": message, "activity": {}, "savedNotes": notes})
        self.assertEqual(200, response.status_code, response.text)
        return response.json()

    def test_explicit_follow_up_uses_latest_saved_note_without_model(self):
        notes = [{"id": 18, "title": "今天的总结"}, {"id": 3, "title": "上篇总结"}]
        with patch("main.complete", side_effect=AssertionError("Unexpected model call")):
            for path in ("/run", "/v2/run"):
                for message in ("刚才那篇笔记叫什么？打开给我", "请打开刚刚保存的那篇笔记", "刷新后再打开刚才那篇笔记"):
                    with self.subTest(path=path, message=message):
                        self.assertEqual(18, self.send(message, notes, path)["openNoteId"])

    def test_new_conversation_does_not_open_a_note(self):
        with patch("main.complete", side_effect=AssertionError("Unexpected model call")):
            result = self.send("刚才那篇笔记叫什么？打开给我", [])
        self.assertEqual({"message": "当前会话没有已保存且可打开的笔记。"}, result)

    def test_named_or_mixed_requests_still_use_model(self):
        notes = [{"id": 18, "title": "今天的总结"}]
        with patch("main.complete", new_callable=AsyncMock, return_value={"content": "模型回复"}) as complete:
            for message in ("打开《昨天的总结》", "打开刚才那篇笔记，再帮我总结一下"):
                with self.subTest(message=message):
                    self.assertEqual({"message": "模型回复"}, self.send(message, notes))
            self.assertEqual(2, complete.await_count)

    def test_edit_tool_only_returns_the_requested_changes_for_an_available_note(self):
        notes = [{"id": 18, "title": "今天的总结"}]
        result = {"tool_calls": [{"function": {
            "name": "preview_note_edit",
            "arguments": '{"id":18,"mood":"开心","paper":"rose"}',
        }}]}
        with patch("main.complete", new_callable=AsyncMock, return_value=result) as complete:
            reply = self.send("把刚才那篇的心情改成开心，纸色换成浅粉色", notes, "/v3/run")
            self.assertIn("preview_note_edit", [tool["function"]["name"] for tool in complete.await_args.args[2]])
            self.assertEqual("preview_note_edit", complete.await_args.kwargs["force"])
        self.assertEqual({"id": 18, "mood": "开心", "paper": "rose"}, reply["editNote"])


class PersonalNoteTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        self.input = {
            "message": "把上个月手写的线性表笔记正文和标签改一下",
            "activity": {"date": "2026-12-14"},
            "noteAccess": {"port": 12345, "token": "a" * 64},
        }

    def test_search_read_and_preview_with_empty_history(self):
        calls = [
            tool_call("search_notes", query="线性表", **{"from": "2026-11-01", "to": "2026-11-30"}),
            tool_call("read_note", id=91, fields=["body", "tags"]),
            tool_call("preview_note_edit", id=91, body="新正文", tags=[]),
        ]
        results = [
            {"notes": [{"id": 91, "title": "线性表", "date": "2026-11-08"}]},
            {"id": 91, "title": "线性表", "body": "原始正文", "tags": ["旧标签"]},
        ]
        with patch("main.complete", side_effect=calls) as complete, patch("main.note_data", side_effect=results) as note_data:
            response = self.client.post("/v4/run", json=self.input)
        self.assertEqual(200, response.status_code, response.text)
        self.assertEqual({"id": 91, "body": "新正文", "tags": []}, response.json()["editNote"])
        self.assertEqual(["search", "read"], [call.args[1] for call in note_data.await_args_list])
        first, second, third = [call.args[1] for call in complete.await_args_list]
        self.assertNotIn("12345", json.dumps(third))
        self.assertNotIn("原始正文", json.dumps(first + second, ensure_ascii=False))
        self.assertIn("原始正文", json.dumps(third, ensure_ascii=False))
        self.assertNotIn("preview_note_edit", [item["function"]["name"] for item in complete.await_args_list[1].args[2]])

    def test_preview_rejected_when_read_is_denied(self):
        calls = [tool_call("read_note", id=92), tool_call("preview_note_edit", id=92, body="新正文")]
        with patch("main.complete", side_effect=calls), patch("main.note_data", return_value={"error": "笔记不存在或不可访问"}):
            response = self.client.post("/v4/run", json=self.input)
        self.assertEqual(422, response.status_code, response.text)

    def test_open_with_content_question_keeps_the_answer_and_entry(self):
        self.input["message"] = "12月6日我写了什么笔记？内容是什么？也帮我打开。"
        note = {"id": 91, "title": "12月6日学习", "date": "2026-12-06"}
        answer = "你写了《12月6日学习》，主要记录了线性表的插入和删除。"
        calls = [
            tool_call("search_notes", **{"from": note["date"], "to": note["date"]}),
            tool_call("read_note", id=91, fields=["body"]),
            tool_call("open_saved_note", id=91),
            {"content": answer},
        ]
        results = [{"notes": [note]}, {**note, "body": "线性表的插入和删除"}]
        with patch("main.complete", side_effect=calls) as complete, patch("main.note_data", side_effect=results):
            response = self.client.post("/v4/run", json=self.input)
        self.assertEqual(200, response.status_code, response.text)
        self.assertEqual({"message": answer, "openNoteId": 91}, response.json())
        history = complete.await_args.args[1]
        self.assertIn("线性表的插入和删除", history[-3]["content"])
        self.assertEqual("open_saved_note", history[-1]["tool_call_id"])

    def test_content_follow_up_reads_the_recent_note_body(self):
        self.input["message"] = "内容是什么？"
        self.input["history"] = [
            {"role": "user", "content": "12月6日我写了什么笔记？"},
            {"role": "assistant", "content": "这篇笔记叫《12月6日学习》。"},
        ]
        answer = "这篇笔记记录了线性表的插入和删除。"
        calls = [tool_call("recent_note", fields=["body"]), {"content": answer}]
        note = {"id": 91, "title": "12月6日学习", "body": "线性表的插入和删除"}
        with patch("main.complete", side_effect=calls) as complete, patch("main.note_data", return_value=note) as note_data:
            response = self.client.post("/v4/run", json=self.input)
        self.assertEqual(200, response.status_code, response.text)
        self.assertEqual({"message": answer, "openNoteId": 91}, response.json())
        self.assertEqual(("recent", {"fields": ["body"]}), note_data.await_args.args[1:])
        self.assertIn(note["body"], complete.await_args.args[1][-1]["content"])

    def test_explicit_recent_open_returns_the_title_without_model(self):
        self.input["message"] = "打开刚才那篇笔记"
        note = {"id": 91, "title": "12月6日学习"}
        with patch("main.complete", side_effect=AssertionError("Unexpected model call")), patch("main.note_data", return_value=note):
            response = self.client.post("/v4/run", json=self.input)
        self.assertEqual(200, response.status_code, response.text)
        self.assertEqual({"message": "这篇笔记叫《12月6日学习》。", "openNoteId": 91}, response.json())

    def test_recent_request_can_search_when_the_conversation_has_no_note(self):
        self.input["message"] = "打开刚才那篇笔记"
        calls = [tool_call("search_notes"), {"content": "找到多篇笔记，请提供标题。"}]
        results = [{"error": "笔记不存在或不可访问"}, {"notes": [{"id": 91}, {"id": 92}]}]
        with patch("main.complete", side_effect=calls), patch("main.note_data", side_effect=results) as note_data:
            response = self.client.post("/v4/run", json=self.input)
        self.assertEqual(200, response.status_code, response.text)
        self.assertEqual(["recent", "search"], [call.args[1] for call in note_data.await_args_list])
