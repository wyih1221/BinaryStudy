import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from main import app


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
