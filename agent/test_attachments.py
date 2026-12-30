import time
import unittest
from pydantic import ValidationError
import main
from test_main import TEST_MODEL

class AttachmentTest(unittest.IsolatedAsyncioTestCase):
    def body(self, text, **kw):
        return main.RunInput(**(TEST_MODEL | {"contextWindow": kw.pop("contextWindow", 128000)}), message=text, activity={}, noteAccess={"port": 1234, "token": "a"*64}, **kw)

    def test_boundaries(self):
        ref = dict(kind="file", id="a"*32, title="a", chars=100000, status="ready")
        self.body("😀"*50000, references=[ref]*10)
        with self.assertRaises(ValidationError):
            self.body("😀"*50001)
        for invalid in ([ref]*11, [dict(ref, id="bad")], [dict(ref, chars=100001)], [dict(ref,status="partial")]):
            with self.assertRaises(ValidationError):
                self.body("读", references=invalid)

    async def test_window(self):
        for size in (4096,128000):
            body = self.body("读附件最后一段", contextWindow=size, references=[dict(kind="file", id="b"*32, title="a", chars=100000,status="ready")])
            state, _ = await main.prepare_turn(body,body.note_access,"test",time.monotonic()+60,scoped=True)
            messages,tools,_ = main.round_inputs(state)
            self.assertIn("read_attachment",[t["function"]["name"] for t in tools])
            self.assertIn("b"*32,str(messages))
            self.assertLessEqual(main.estimated_tokens(messages)+main.estimated_tokens(tools)+main.turn_output(state, messages, tools)+128,size)

    async def test_consecutive_chunks_fit_small_window(self):
        from unittest.mock import patch
        from test_main import tool_call
        text = "行😀" * 3200
        ref = dict(kind="file", id="a"*32, title="测试", chars=len(text), status="ready")
        body = self.body("通读附件", contextWindow=4096, references=[ref])
        state, _ = await main.prepare_turn(body, body.note_access, "test", time.monotonic()+60, scoped=True)

        def read(access, path, args):
            self.assertEqual(path, "/attachments")
            start = args["offset"]
            end = min(len(text), start + args["limit"])
            return dict(id=ref["id"], start=start, end=end, total=len(text), text=text[start:end])

        cursor = 0
        with patch("main.gateway_data", side_effect=read):
            while cursor < len(text):
                messages, tools, _ = main.round_inputs(state)
                await state["rounds"].before_model(state, messages, tools)
                self.assertGreaterEqual(state["rounds"].room, 0)
                msg = tool_call("read_attachment", id=ref["id"], offset=cursor)
                update = await main._apply_tool_calls(state, msg, msg["tool_calls"], state["steps"]+1)
                state.update(update)
                part = main.json.loads(update["messages"][-1]["content"])
                self.assertEqual(part["start"], cursor)
                cursor = part["end"]
                self.assertIn(part["text"], str(main.round_inputs(state)[0]))
                if cursor < len(text):
                    self.assertIn(str(cursor), main.context_notice(state))
        self.assertEqual("", main.context_notice(state))

    def test_window_is_required(self):
        with self.assertRaisesRegex(ValidationError, "上下文窗口"):
            main.RunInput(message="消息", model="m", baseUrl="http://localhost", activity={})

    async def test_early_answer_cannot_skip_requested_full_read(self):
        from unittest.mock import patch
        ref = dict(kind="file", id="c"*32, title="试卷", chars=100000, status="ready")
        body = self.body("通读附件后总结", references=[ref])
        state, _ = await main.prepare_turn(body, body.note_access, "test", time.monotonic()+60, scoped=True)
        ranges = []

        def read(access, path, args):
            start = args["offset"]
            end = min(ref["chars"], start + args["limit"])
            ranges.append((start, end))
            return dict(id=ref["id"], start=start, end=end, total=ref["chars"], text="字"*(end-start))

        with patch("main.gateway_data", side_effect=read), patch("main.complete", return_value={"content":"已读完"}):
            while True:
                update = await main.act(state)
                if "result" in update:
                    break
                state.update(update)
        self.assertTrue(ranges)
        cursor = 0
        for start, end in ranges:
            self.assertEqual(cursor, start)
            self.assertGreater(end, start)
            self.assertLessEqual(end - start, 8000)
            cursor = end
        self.assertEqual(cursor, ref["chars"])
