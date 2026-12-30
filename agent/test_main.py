import asyncio
import json
import re
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException
from fastapi.testclient import TestClient

from main import MutateFocusArgs, NoteAccess, _build_tools_and_force, app


TEST_MODEL = {"contextWindow": 128000, "model": "test-model", "baseUrl": "https://api.example.com/v1"}


class PracticeGradingTest(unittest.TestCase):
    passed = {"content": '{"checkedParts":[1],"verdict":"通过","issues":[]}'}

    def test_sends_stem_and_reference_images_in_order(self):
        client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        images = [
            {"name": "题干 /api/exam-assets/exam-2025-42/stem-1.png", "dataUrl": "data:image/png;base64,AAAA"},
            {"name": "参考解析 /api/exam-assets/exam-2025-42/explanation-1.png", "dataUrl": "data:image/png;base64,BBBB"},
        ]
        grade = {"parts": [{"number": 1, "feedback": "图中边权算错", "score": 5, "maxScore": 10}]}
        with patch("main.complete", side_effect=[{"content": json.dumps(grade)}, self.passed]) as model:
            response = client.post("/v7/practice/grade", json={
                **TEST_MODEL, "contextWindow": 8192, "maxOutputTokens": 2048, "maxScore": 10,
                "stem": "见题图", "reference": "见解析图", "answers": ["作答"], "images": images,
            })
        self.assertEqual(200, response.status_code, response.text)
        self.assertEqual(2, response.json()["imageCount"])
        self.assertEqual(2, model.await_count)
        content = model.await_args.args[1][1]["content"]
        self.assertEqual(content[1:], model.await_args_list[0].args[1][1]["content"][1:])
        self.assertEqual([image["name"] for image in images], json.loads(content[0]["text"])["imageOrder"])
        self.assertEqual(
            [{"type": "image_url", "image_url": {"url": image["dataUrl"]}} for image in images],
            content[1:],
        )

    def test_grading_without_a_rubric_sends_scoring_limits(self):
        client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        grade = {"parts": [{"number": 1, "feedback": "漏写初始化", "score": 80, "maxScore": 100}]}
        with patch("main.complete", side_effect=[{"content": json.dumps(grade)}, self.passed]) as model:
            response = client.post("/v7/practice/grade", json={
                **TEST_MODEL, "contextWindow": 8192, "maxOutputTokens": 2048,
                "stem": "设计一个算法", "reference": "参考解法", "answers": ["作答"], "maxScore": 100,
            })
        self.assertEqual(200, response.status_code, response.text)
        self.assertEqual(grade["parts"], response.json()["parts"])
        self.assertEqual([1], response.json()["reviewedParts"])
        payload = json.loads(model.await_args.args[1][1]["content"])
        self.assertEqual(100, payload["maxScore"])
        self.assertIsNone(payload["partMaxScores"])
        self.assertIsNone(payload["rubric"])


    def grade(self, answers, replies):
        client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        with patch("main.complete", side_effect=replies) as model:
            response = client.post("/v7/practice/grade", json={
                **TEST_MODEL, "contextWindow": 8192, "maxOutputTokens": 2048,
                "supportsThinking": True, "stem": "求和", "reference": "1+2",
                "answers": answers, "maxScore": 10, "partMaxScores": [10 // len(answers)] * len(answers),
            })
        for request in model.await_args_list:
            self.assertEqual([], request.args[2])
            self.assertEqual("test-model", request.kwargs["model"])
            self.assertTrue(request.kwargs["supports_thinking"])
            self.assertEqual("high", request.kwargs["thinking_effort"])
        return response, model.await_count

    def test_equivalent_answer_repaired_and_reviewed_again(self):
        wrong = {"content": '{"parts":[{"number":1,"score":0,"maxScore":10,"feedback":"顺序错误"}]}'}
        issue = {"content": '{"checkedParts":[1],"verdict":"需修正","issues":[{"location":"1","basis":"加法交换律","fix":"给满分"}]}'}
        fixed = {"content": '{"parts":[{"number":1,"score":10,"maxScore":10,"feedback":"等价"}]}'}
        response, count = self.grade(["2+1"], [wrong, issue, fixed, self.passed])
        self.assertEqual(4, count)
        self.assertEqual(10, response.json()["parts"][0]["score"])
        for stage in range(3):
            for broken in ("{", None):
                replies = [wrong, issue, fixed, self.passed]
                replies[stage] = {"content": broken or replies[stage]["content"], "truncated": True}
                response, count = self.grade(["2+1"], replies)
                self.assertEqual((502, stage + 1), (response.status_code, count))

    def test_blank_part_and_missing_review(self):
        candidate = {"content": json.dumps({"parts": [
            {"number": i, "score": 5, "maxScore": 5, "feedback": "正确"} for i in (1, 2)]})}
        passed = {"content": '{"checkedParts":[1,2],"verdict":"通过","issues":[]}'}
        response, _ = self.grade(["3", " "], [candidate, passed])
        part = response.json()["parts"][1]
        self.assertEqual((0, "未作答"), (part["score"], part["feedback"]))
        self.assertEqual(502, self.grade(["3", " "], [candidate, self.passed])[0].status_code)

    def test_out_of_range_cannot_pass_and_timeout_is_shared(self):
        invalid = {"content": '{"parts":[{"number":1,"score":11,"maxScore":10,"feedback":"正确"}]}'}
        response, count = self.grade(["3"], [invalid, self.passed] * 2)
        self.assertEqual((502, 4), (response.status_code, count))

        from main import PRACTICE_GRADING_PROMPT

        async def slow(*args, **kwargs):
            if args[1][0]["content"] == PRACTICE_GRADING_PROMPT:
                return invalid
            await asyncio.sleep(1)
        with patch("main.GRADE_SECONDS", 0.05):
            response, count = self.grade(["3"], slow)
        self.assertEqual((502, 2), (response.status_code, count))


class ReviewProgressTest(unittest.IsolatedAsyncioTestCase):
    async def test_short_review_shares_budget_and_does_not_repeat_obsolete_issues(self):
        import time
        from main import RunInput, review_steps

        body = RunInput(message="逐步计算，限60字", activity={}, **TEST_MODEL)
        state = dict(messages=[], api_key="test", thinking_effort="low")
        budgets = []

        async def timed(request, timeout):
            budgets.append(timeout)
            return await request

        rejected = {"content": '{"verdict":"需修正","issues":[{"location":"首稿","basis":"首稿错误","fix":"修正"}]}'}
        with patch("main.complete", side_effect=[rejected, {"content": "修订稿"}, TimeoutError()]), \
                patch("main.asyncio.wait_for", side_effect=timed):
            events = [event async for event in review_steps(body, state, "首稿", time.monotonic() + 165)]
        self.assertEqual(3, len(budgets))
        self.assertTrue(45 >= budgets[0] >= budgets[1] >= budgets[2])
        self.assertEqual("blocked", events[-2]["status"])
        self.assertNotIn("首稿", str(events))
        self.assertIn("修订稿", events[-1])


class WriteReviewTest(unittest.IsolatedAsyncioTestCase):
    def test_v7_review_gates_both_endpoints(self):
        client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        body = {**TEST_MODEL, "message": "新建笔记，正文是栈的特点", "activity": {"date": "2026-12-27"},
                "noteAccess": {"port": 12345, "token": "b" * 64}}
        call = tool_call("plan_notes", scope="active", action="create", title="栈", body="后进先出")

        streamed_tools = []

        async def stream(*args, **kwargs):
            streamed_tools.append(args[2])
            yield "message", call

        for verdict in ("通过", "证据不足"):
            report = {"content": json.dumps({"verdict": verdict, "issues": []})}
            with patch("main.complete", side_effect=[call, report, report]) as model, \
                    patch("main.complete_stream", stream):
                reply = client.post("/v7/run", json=body).json()
                event, streamed = parse_sse(client.post("/v7/stream", json=body).text)[-1]
                self.assertEqual("done", event, streamed)
                for result in (reply, streamed):
                    self.assertEqual(verdict == "通过", "notePlan" in result, result)
                self.assertEqual(model.await_args_list[0].args[2], streamed_tools.pop())
                self.assertEqual(reply.get("notePlan"), streamed.get("notePlan"))
                self.assertEqual(reply["message"], streamed["message"])
                self.assertEqual(3, model.await_count)
                for request in model.await_args_list[1:]:
                    self.assertEqual([], request.args[2])
                    self.assertIn("后进先出", request.args[1][1]["content"])

    def test_note_repair_cannot_switch_targets(self):
        client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        body = {**TEST_MODEL, "message": "把第一篇栈笔记改为后进先出", "activity": {"date": "2026-12-27"},
                "noteAccess": {"port": 12345, "token": "b" * 64}}
        first = tool_call("plan_notes", scope="active", action="edit", ids=[1], body="先进先出")
        issues = [{"location": "正文", "basis": "栈的顺序错误", "fix": "后进先出"}]
        repair = {"content": json.dumps({"verdict": "需修正", "issues": issues})}
        passed = {"content": json.dumps({"verdict": "通过", "issues": []})}
        for target in (1, 2):
            revised = tool_call("plan_notes", scope="active", action="edit", ids=[target], body="后进先出")
            with patch("main.complete", side_effect=[first, repair, revised, passed]) as model:
                result = client.post("/v7/run", json=body).json()
                self.assertEqual(target == 1, "notePlan" in result)
                self.assertEqual(4 if target == 1 else 3, model.await_count)

    def test_missing_note_action_and_empty_review(self):
        client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        body = {**TEST_MODEL, "message": "创建笔记，正文是栈的特点", "activity": {"date": "2026-12-27"},
                "noteAccess": {"port": 12345, "token": "b" * 64}}
        create = tool_call("plan_notes", action="create", scope="active", title="栈", body="后进先出")
        delete = tool_call("plan_notes", action="delete", scope="active", ids=[1])
        passed = {"content": '{"verdict":"通过","issues":[]}'}
        for last in (passed, {"content": ""}):
            with patch("main.complete", side_effect=[{"content": "已保存"}, create, {"content": ""}, last]) as model:
                reply = client.post("/v7/run", json=body).json()
                self.assertEqual(last == passed, "notePlan" in reply)
                self.assertEqual("plan_notes", model.await_args_list[1].kwargs["force"])
                self.assertEqual([None, None], [call.kwargs["thinking_effort"] for call in model.await_args_list[2:]])
        with patch("main.complete", side_effect=[{"content": ""}, delete]):
            self.assertNotIn("notePlan", client.post("/v7/run", json=body).json())

    async def test_disconnection_retries_inference_only_before_headers(self):
        from main import model_response
        data = {"messages": [{"content": "练习" * 900}]}
        requests = []

        def respond(request):
            requests.append(json.loads(request.content))
            self.assertEqual(len(request.content), int(request.headers["Content-Length"]))
            if len(requests) == 1:
                raise httpx.RemoteProtocolError("disconnected")
            return httpx.Response(200, json={"ok": True})

        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            with self.assertRaises(httpx.RemoteProtocolError):
                async with model_response(client, "https://example.test", data, "test", None) as response:
                    self.assertEqual(200, response.status_code)
                    raise httpx.RemoteProtocolError("partial response")
        self.assertEqual([data, data], requests)

    async def test_incomplete_stream_never_delivers_partial_tool_calls(self):
        from main import complete_stream
        chunks = json.dumps({"choices": [{"delta": tool_call("plan_practice_papers", operations=[])}]})
        client = httpx.AsyncClient(transport=httpx.MockTransport(
            lambda request: httpx.Response(200, text="data: " + chunks + "\n\n")))
        output = []
        with patch("main.httpx.AsyncClient", return_value=client), self.assertRaises(HTTPException) as error:
            async for item in complete_stream("test", [], [], model="test", base_url=TEST_MODEL["baseUrl"]):
                output.append(item)
        self.assertEqual("interrupted", error.exception.detail["failure"])
        self.assertEqual([], output)

    async def test_interrupted_text_preserves_only_visible_content(self):
        from main import complete_stream
        chunk = json.dumps({"choices": [{"delta": {"content": "已写一段", "reasoning_content": "私有"}}]})
        client = httpx.AsyncClient(transport=httpx.MockTransport(
            lambda request: httpx.Response(200, text="data: " + chunk + "\n\n")))
        with patch("main.httpx.AsyncClient", return_value=client):
            events = [e async for e in complete_stream("test", [], [], model="test", base_url=TEST_MODEL["baseUrl"])]
        self.assertEqual(("message", {"content": "已写一段", "interrupted": True, "truncated": True}), events[-1])
        self.assertNotIn("私有", str(events))

    async def test_failed_request_logs_stage_and_time_without_payload(self):
        from main import complete

        class BrokenBody(httpx.AsyncByteStream):
            async def __aiter__(self):
                yield b'{"choices":['
                raise httpx.RemoteProtocolError("private error")

        client = httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(200, stream=BrokenBody())))
        with patch("main.httpx.AsyncClient", return_value=client), self.assertLogs("main", level="WARNING") as logs:
            with self.assertRaises(HTTPException):
                await complete("private key", [{"role": "user", "content": "private question"}], [],
                               model="test", base_url=TEST_MODEL["baseUrl"], review_id="review.1")
        entry = " ".join(logs.output)
        self.assertNotIn("private", entry)
        for label in ("id=", "attempt=1", "headers_ms=", "read_ms=", "RemoteProtocolError", "http=200"):
            self.assertIn(label, entry)

    async def test_model_failure_stage_excludes_request_data(self):
        from main import complete

        class BrokenBody(httpx.AsyncByteStream):
            async def __aiter__(self):
                yield b'{"choices":['
                raise httpx.ReadTimeout("hidden")

        for failure, want in [(httpx.ReadTimeout("hidden"), "headers_timeout"),
                              (httpx.ConnectTimeout("hidden"), "connect_timeout"),
                              (httpx.RemoteProtocolError("hidden"), "disconnected"),
                              (httpx.Response(200, stream=BrokenBody()), "read_timeout"),
                              (httpx.Response(200, json={"choices": []}), "invalid_response")]:
            def respond(request):
                if isinstance(failure, Exception):
                    raise failure
                return failure

            client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
            with patch("main.httpx.AsyncClient", return_value=client), self.assertRaises(HTTPException) as error:
                await complete("secret", [], [], model="test", base_url=TEST_MODEL["baseUrl"], review_id="review.1")
            self.assertEqual({"failure": want}, error.exception.detail)

    async def test_lost_receipt_only_queries_status(self):
        from main import gateway_data
        for status in (200, 404):
            requests = []

            def respond(req):
                requests.append(req)
                if req.url.path == "/focus":
                    raise httpx.ReadTimeout("lost")
                return httpx.Response(status, json={"session": {"id": 1}})

            client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
            with patch("main.httpx.AsyncClient", return_value=client):
                result = await gateway_data(NoteAccess(port=1234, token="a"*64), "/focus", {"action": "create"})
            self.assertIn("session" if status == 200 else "error", result)
            self.assertEqual(["/focus", "/write-receipt"], [r.url.path for r in requests])
            self.assertEqual(*[r.headers["X-Assistant-Write"] for r in requests])

    async def test_review_blocks_note_and_deduplicates_direct_writes(self):
        from main import RunInput, _apply_tool_calls, direct_write
        state = dict(write_input=RunInput(message="保存笔记", activity={}, **TEST_MODEL), messages=[],
                     has_activity=True, api_key="test", model="chosen", base_url=TEST_MODEL["baseUrl"],
                     supports_thinking=False, max_output_tokens=1024, context_window=8192, note_access=None)
        call = {"id": "1", "function": {"name": "create_note", "arguments": '{"title":"标题","body":"正文","paper":"cream"}'}}
        with patch("main.complete", return_value={"content": '{"verdict":"证据不足","issues":[]}'}) as review:
            result = await _apply_tool_calls(state, {}, [call], 1)
            self.assertNotIn("note", result["result"])
            self.assertIn("正文", review.await_args.args[1][1]["content"])
            self.assertEqual([], review.await_args.args[2])
        call = {"id": "2", "function": {"name": "mutate_focus"}}
        with patch("main.complete", return_value={"content": '{"verdict":"通过","issues":[]}'}) as review, \
                patch("main.gateway_data", return_value={"session": {"id": 1, "actualSeconds": 60}}) as gateway:
            for i in (1, 2):
                state.update(await direct_write(state, {}, call, i, "/focus", {"actualSeconds": 60}))
            self.assertTrue(state["focus_mutated"])
            gateway.assert_awaited_once()
            review.assert_awaited_once()


class AssistantPermissionInventoryTest(unittest.TestCase):
    def test_prompt_sections_and_shared_rules(self):
        import main
        source = main._prompt_file.read_text(encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "agents.md:3: .*SHARED_REPLY"):
            main.load_prompt_sections("## SHARED_REPLY\nx\n## SHARED_REPLY\ny")
        with self.assertRaisesRegex(ValueError, "missing sections .*SHARED_REPLY"):
            main.load_prompt_sections(source[source.index("## SYSTEM_PROMPT"):])
        for prompt, rule in ((main.SYSTEM_PROMPT, "today_activity"), (main.NOTE_SYSTEM_PROMPT, "plan_notes"),
                             (main.chat_prompt("DIRECT_CONTEXT"), "不得执行写入"),
                             (main.chat_prompt("PAPER_DRAFT"), "plan_practice_papers")):
            self.assertEqual(prompt.count("不复述内部审查"), 1)
            self.assertIn(rule, prompt)

    def test_build_snapshot(self):
        import main
        self.assertEqual(main.health()["buildId"], main.build_id(main.DEPENDENCIES))
        self.assertNotEqual(main.BUILD_ID, main.build_id({**main.DEPENDENCIES, "httpx": "changed"}))
        with patch.object(Path, "read_bytes", return_value=b"changed"):
            self.assertNotEqual(main.health()["buildId"], main.build_id(main.DEPENDENCIES))

    def test_prompt_examples(self):
        import main
        examples = re.findall(r'([a-z_]+)\(([a-z_]+)="?([^")]+)"?\)', main._prompt_file.read_text(encoding="utf-8"))
        self.assertEqual({name for name, _, _ in examples}, {"create_table", "add_course", "plan_utility"})
        for name, key, value in examples:
            with self.subTest(example=name):
                if name == "plan_utility":
                    self.assertIn(key, main.UtilityPlan.model_fields)
                    main.UtilityPlan.model_validate({key: value})
                else:
                    main.ScheduleChangesArgs(changes=[{"operation": name, key: value}])
        with self.assertRaises(ValueError):
            main.ScheduleChangesArgs(changes=[{"operation": "mutate_schedule"}])

    def test_registered_tools_are_in_permissions_acceptance_matrix(self):
        import main
        access = NoteAccess(port=12345, token="a" * 64)
        registered = set()
        for has_activity in (False, True):
            body = main.RunInput(**TEST_MODEL, message="读取文件", activity={}, references=[
                dict(kind="file", id="a"*32, title="文件", chars=8, status="ready")])
            tools, _ = _build_tools_and_force({"note_access": access, "has_activity": has_activity,
                                               "saved_note_ids": {1}, "write_input": body})
            registered.update(tool["function"]["name"] for tool in tools)
            for item in tools:
                schema = item["function"]["parameters"]
                self.assertTrue(set(schema.get("required", [])) <= schema["properties"].keys(), item)
        def check_names(source):
            for number, line in enumerate(source.splitlines(), 1):
                for name in re.findall(r"[a-z]+_[a-z_]+", line):
                    if name not in {"started_at", "finished_at", "before_id", "body_replace", "course_id", "from_date", "photo_index", "start_timer",
                                    "table_id", "table_name", "to_date", "create_table", "add_course"}:
                        self.assertIn(name, registered | {main.PROBE["function"]["name"]}, f"agents.md:{number}: {name}")

        check_names(main._prompt_file.read_text(encoding="utf-8"))
        with self.assertRaisesRegex(AssertionError, "agents.md:2: query_missing"):
            check_names("\n调用 query_missing")
        matrix = Path(__file__).with_name("tool_permissions.md")
        documented = {name for row in matrix.read_text(encoding="utf-8").splitlines() if row.startswith("| `")
                      for name in re.findall(r"`([a-z][a-z0-9_]*)`", row.split("|", 2)[1])}
        self.assertSetEqual(registered, documented)

    def test_production_entry_points_require_gateway_grant(self):
        client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        for endpoint in ("run", "stream"):
            with self.subTest(endpoint=endpoint), patch("main.gateway_data", new_callable=AsyncMock) as gateway:
                response = client.post(f"/v7/{endpoint}", json={**TEST_MODEL, "message": "查看学习记录", "activity": {}})
                self.assertEqual(422, response.status_code)
                gateway.assert_not_awaited()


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
        response = self.client.post(path, json={**TEST_MODEL, "message": message, "activity": {}, "savedNotes": notes})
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
        self.enterContext(patch("main.review_write", return_value=None))
        self.client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        self.input = {
            **TEST_MODEL,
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


def parse_sse(text: str) -> list[tuple[str, dict]]:
    events = []
    for block in text.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = ""
        data_line = ""
        for line in block.splitlines():
            if line.startswith("event: "):
                event_name = line[7:].strip()
            elif line.startswith("data: "):
                data_line = line[6:].strip()
        if event_name and data_line:
            events.append((event_name, json.loads(data_line)))
    return events


class PaperRecoveryTest(unittest.TestCase):
    task = "综合我全部的答题历史与错题记录，给我量身定制5套试卷"

    variants = ["exam-2016-01", "exam-2016-02", "exam-2023-02", "exam-2024-01", "exam-2026-02", "exam-2027-01"]

    def setUp(self):
        self.profile = {
            "history": {"exam-2021-01": {"attempts": 4, "wrong": 2, "saved": True, "ungraded": 0}},
            "catalog": {qid: {"subject": "数据结构", "topics": ["链表"]}
                        for qid in ["exam-2021-01", *self.variants]},
        }

    def papers(self, start, count=5):
        return tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": f"链表训练 {i+1}", "questionIds": [self.variants[(i+start-1) % len(self.variants)]]}
            for i in range(count)])

    def run_case(self, endpoint, actions, verdicts, *, empty_query=False, need_title=False, image_detail=False):
        client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        body = {**TEST_MODEL, "message": self.task, "activity": {"date": "2026-12-27"},
                "needTitle": need_title, "supportsVision": not image_detail,
                "noteAccess": {"port": 12345, "token": "b" * 64}}
        self.reviews = []
        self.review_limits = []
        self.events = []
        self.repair_drafts = []
        self.offered = []

        def model(key, messages, tools, **kwargs):
            if tools:
                self.offered.append([t["function"]["name"] for t in tools])
                self.last_draft_input = messages[-1]["content"]
                if messages[-1]["role"] == "tool" and messages[-2]["tool_calls"][0]["function"]["name"] == "plan_practice_papers":
                    self.repair_drafts.append(json.loads(messages[-2]["tool_calls"][0]["function"]["arguments"])["operations"])
                return actions.pop(0)
            if "仅输出清单正文" in messages[0]["content"]:
                return {"content": "## 七天计划\n" + "\n".join(f"第{i}天 复习栈的第{i}组练习" for i in range(1, 8))}
            if "answer" in json.loads(messages[-1]["content"]):
                return {"content": '{"verdict":"通过","issues":[]}'}
            self.reviews.append(json.loads(messages[-1]["content"]))
            self.review_limits.append(kwargs["max_output_tokens"])
            verdict = verdicts.pop(0)
            if isinstance(verdict, Exception):
                raise verdict
            if isinstance(verdict, dict):
                return verdict
            issues = [] if verdict == "通过" else [{"location": "卷一", "basis": "exam-2021-01", "fix": "检查选题"}]
            return {"content": json.dumps({"verdict": verdict, "issues": issues})}

        async def stream(*args, **kwargs):
            yield "delta", "未核实的草稿 exam-2021-01"
            yield "message", model(*args, **kwargs)

        responses = [self.profile]
        if empty_query:
            responses.append({"items": []})
        if image_detail:
            responses.append({"stem": "根据图示", "contextImages": [{"name": "图", "dataUrl": "data:image/png;base64,YQ=="}]})
        else:
            responses.append({"items": [{"id": "exam-2027-01"}]})
        with patch("main.complete", side_effect=model), patch("main.complete_stream", stream), \
                patch("main.gateway_data", side_effect=responses) as gateway:
            response = client.post("/v7/" + endpoint, json=body)
            self.lookup_count = gateway.call_count
            self.assertEqual(200, response.status_code)
            self.assertEqual({"operation": "paper_profile"}, gateway.call_args_list[0].args[2])
            if endpoint == "stream":
                self.events = parse_sse(response.text)
                event, result = self.events[-1]
                self.assertEqual("done", event, result)
                for kind, step in self.events:
                    if kind == "process":
                        self.assertNotIn("exam-2021-01", str(step))
            else:
                result = response.json()
            self.assertNotIn("exam-2021-01", str(result.get("processSteps")))
            self.assertNotIn("exam-2021-01", result["message"])
            return result

    def test_week_and_paper_have_separate_deliverables(self):
        self.task = "根据错题生成一套试卷并给我一周复习计划"
        for endpoint in ("stream", "run"):
            result = self.run_case(endpoint, [self.papers(1, 1)], ["通过"])
            self.assertTrue(result["keepStudyAnswer"])
            self.assertIn("第7天", result["message"])
            self.assertEqual(1, len(result["paperWrites"]))

    def test_week_survives_missing_paper_profile(self):
        self.task = "根据错题生成一套试卷并给我一周复习计划"
        self.profile["history"] = {}
        for endpoint in ("stream", "run"):
            result = self.run_case(endpoint, [], [])
            self.assertNotIn("paperWrites", result)
            self.assertIn("没有可用", result["message"])
            self.assertIn("第7天", result["message"])

    def test_profile_matches_requested_size_and_reuses_known_limit(self):
        import main
        self.task = "按错题定制一套试卷，每套15题，沿用上次时长"
        self.profile.update(recentPapers=[["q0"]], lastLimit=35)
        ids = [f"q{i}" for i in range(16)]
        for q in ids:
            self.profile["catalog"][q] = {"subject": "数据结构", "topics": ["链表"]}
        body = main.RunInput.model_validate({**TEST_MODEL, "message": self.task, "activity": {},
                                             "thinkingEffort": "auto"})
        state = {"messages": [{"content": main.NOTE_SYSTEM_PROMPT}], "note_access": object(),
                 "context_window": 128000, "write_input": body, "thinking_effort": main.resolve_thinking_effort(body)}
        with patch("main.gateway_data", return_value=self.profile):
            self.assertIsNone(asyncio.run(main.load_paper_profile(state)))
        self.assertEqual("high", state["thinking_effort"])
        self.assertEqual(15, len(state["paper_profile"]["summary"]["分组"][0][7]))
        proposal = {"operation": "create", "title": "链表变式", "questionIds": ids[:15]}
        result = self.run_case("run", [tool_call("plan_practice_papers", operations=[proposal])], ["通过"])
        self.assertEqual(35, result["paperWrites"][0]["timeLimitMinutes"])
        self.assertEqual(proposal["title"], result["paperWrites"][0]["title"])

    def test_profile_candidates_do_not_block_further_queries(self):
        query = tool_call("query_questions", operation="detail", scope="official", id=self.variants[0])
        for endpoint in ("stream", "run"):
            self.task = "综合全部错题定制一套试卷"
            result = self.run_case(endpoint, [query, self.papers(1, 1)], ["通过"])
            self.assertEqual(2, self.lookup_count)
            self.assertIn("query_questions", self.offered[0])
            self.assertIn("paperWrites", result)
            self.task += "，根据题目图示选题"
            result = self.run_case(endpoint, [query, self.papers(1, 1)], [], image_detail=True)
            self.assertEqual(2, self.lookup_count)
            self.assertIn("query_questions", self.offered[0])
            self.assertNotIn("paperWrites", result)
            self.assertIn("资料不完整", result["message"])

    def test_personal_papers_do_not_wait_for_an_extra_title_request(self):
        for endpoint in ("run", "stream"):
            result = self.run_case(endpoint, [self.papers(1)], ["通过"], need_title=True)
            self.assertIn("5套试卷", result["title"])
            self.assertEqual(1, len(self.reviews))

    def test_stream_preview_time_excludes_review_client_setup(self):
        import time
        with patch("main.time", wraps=time) as clock:
            clock.monotonic.return_value = 100

            async def review(state, proposal, progress):
                progress({"kind": "phase", "tool": "write", "label": "正在审查", "status": "running"})
                clock.monotonic.return_value += 2

            with patch("main.review_write", review):
                result = self.run_case("stream", [self.papers(1)], [])
            steps = {s["tool"]: s for s in result["processSteps"]}
            self.assertEqual(100, steps["plan_practice_papers"]["durationMs"])
            self.assertEqual(2000, steps["write"]["durationMs"])

    def test_only_review_retries_with_original_proposal(self):
        for endpoint in ("run", "stream"):
            for failure in (TimeoutError(), HTTPException(502, {"upstreamStatus": 503}),
                            {"content": "{"}, {"content": "", "truncated": True}):
                with self.subTest(endpoint=endpoint, failure=failure):
                    result = self.run_case(endpoint, [self.papers(1)], [failure, "通过"])
                    self.assertEqual(5, len(result["paperWrites"]))
                    self.assertEqual(2, len(self.reviews))
                    self.assertEqual(self.reviews[0]["proposal"], self.reviews[1]["proposal"])
                    self.assertEqual(1, sum("将重试审查" in s["label"] for s in result["processSteps"]))
                    if endpoint == "stream":
                        running = [s["label"] for ev, s in self.events if ev == "process" and s["status"] == "running"]
                        self.assertTrue(any("审查" in label for label in running))
                        self.assertTrue(any("重试" in label for label in running))

    def test_review_checkpoint_keeps_all_five_without_reselection(self):
        for bad, reason in [({"content": ""}, "未返回正文"), ({"content": "私有", "truncated": True}, "截断")]:
            result = self.run_case("stream", [self.papers(1)], [bad, bad])
            self.assertEqual([8192, 16384], self.review_limits)
            self.assertTrue(result["partial"])
            self.assertIn(reason, result["message"])
            self.assertNotIn("paperWrites", result)
            self.assertNotIn("私有", str(result))
            self.assertNotIn("_retry", result)
            for i in range(1, 6):
                self.assertIn(f"链表训练 {i}", result["message"])
            saved, = [data for event, data in self.events if event == "checkpoint"]
            self.assertNotIn("local-test", str(saved))
            client = TestClient(app, headers={"Authorization": "Bearer local-test"})
            body = {**TEST_MODEL, "message": self.task, "activity": {}, "completed": saved,
                    "noteAccess": {"port": 12345, "token": "b" * 64}}
            with patch("main.complete", return_value={"content": '{"verdict":"通过","issues":[]}'}) as model, \
                    patch("main.gateway_data") as lookup:
                event, reply = parse_sse(client.post("/v7/stream", json=body).text)[-1]
            self.assertEqual("done", event)
            self.assertEqual(self.reviews[-1]["proposal"]["paperWrites"], reply["paperWrites"])
            self.assertIn("原题范围", reply["paperScope"])
            lookup.assert_not_called()
            model.assert_awaited_once()
            self.assertEqual([], model.await_args.args[2])

    def test_note_draft_survives_review_timeout_without_write(self):
        self.task = "新建笔记记录链表的插入"
        call = tool_call("create_note", title="链表", body="先连接后继节点。", paper="cream")
        async def stream(*args, **kwargs):
            yield "message", call
        body = {**TEST_MODEL, "message": self.task, "activity": {},
                "noteAccess": {"port": 12345, "token": "b" * 64}}
        client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        with patch("main.complete", side_effect=TimeoutError), patch("main.complete_stream", stream):
            events = parse_sse(client.post("/v7/stream", json=body).text)
        self.assertEqual("done", events[-1][0])
        reply = events[-1][1]
        self.assertNotIn("note", reply)
        self.assertIn("先连接后继节点。", reply["message"])
        self.assertTrue(reply["partial"])

    def test_review_failures_remain_blocked_and_distinct(self):
        for failures, expected in [
            ([TimeoutError(), TimeoutError()], "超时"),
            ([HTTPException(502, {"upstreamStatus": 401})], "401"),
            ([HTTPException(502, {"upstreamStatus": 429})], "429"),
            ([{"content": "invalid"}] * 2, "格式"),
            ([HTTPException(502, {"failure": "interrupted"})] * 2, "中断"),
        ]:
            count = len(failures)
            result = self.run_case("stream", [self.papers(1)], failures)
            self.assertNotIn("paperWrites", result)
            self.assertIn(expected, result["message"])
            self.assertEqual(count, len(self.reviews))
            last = result["processSteps"][-1]
            self.assertEqual("blocked", last["status"])
            self.assertIn(expected, last["label"])
            self.assertIn("durationMs", last)

    def test_specific_repair_reason_and_change_are_visible(self):
        issue = {"location": "第1卷第3题", "basis": "标题与选题不符 exam-2021-01", "fix": "调整标题"}
        verdict = {"content": json.dumps({"verdict": "需修正", "issues": [issue]})}
        for endpoint in ("run", "stream"):
            result = self.run_case(endpoint, [self.papers(1), self.papers(2)], [verdict, "通过"])
            labels = [s["label"] for s in result["processSteps"]]
            self.assertTrue(any("标题" in s and "第1卷第3题" in s for s in labels), labels)
            self.assertTrue(any("换题" in s and "第1卷" in s for s in labels), labels)
            self.assertIn("复查通过", labels[-1])

    def test_repair_uses_the_actual_reviewed_papers(self):
        self.profile["recent"] = [self.variants[0]]
        for endpoint in ("run", "stream"):
            first = self.papers(1)
            self.run_case(endpoint, [first, self.papers(2)], ["需修正", "通过"])
            self.assertEqual(self.reviews[0]["proposal"]["paperWrites"], self.repair_drafts[0])

    def test_rotation_does_not_restore_a_removed_question_during_repair(self):
        self.task = "根据我的错题定制一套试卷"
        self.profile["recent"] = [self.variants[1]]
        self.profile["recentPapers"] = [[self.variants[1], self.variants[3]]]
        for endpoint in ("run", "stream"):
            result = self.run_case(endpoint, [self.papers(1, 1), self.papers(2, 1)], ["需修正", "通过"])
            self.assertEqual(2, len(self.reviews))
            selected = result["paperWrites"][0]["questionIds"]
            self.assertNotIn(self.variants[0], selected)
            self.assertIn(self.variants[1], selected)
            self.assertEqual(selected, self.reviews[1]["proposal"]["paperWrites"][0]["questionIds"])
            self.assertIn("换题", str(result["processSteps"]))

    def test_paper_review_distinguishes_repeated_topics_from_duplicate_ids(self):
        self.run_case("stream", [self.papers(1)], ["通过"])
        review = self.reviews[0]
        self.assertEqual([], review["duplicateQuestionIds"])
        for item in review["selected"].values():
            self.assertEqual(["链表"], item["weakTopics"])

    def test_repair_reason_uses_the_finding_before_its_suggested_fix(self):
        issue = {"location": "第3卷第2题", "basis": "跨卷重复", "fix": "换题并同步更新标题"}
        verdict = {"content": json.dumps({"verdict": "需修正", "issues": [issue]})}
        result = self.run_case("stream", [self.papers(1), self.papers(2)], [verdict, "通过"])
        self.assertIn("第3卷第2题 题目重复", str(result["processSteps"]))

    def test_repeated_draft_can_replan_once_with_question_level_evidence(self):
        self.profile["catalog"][self.variants[1]]["topics"].append("顺序表")
        issue = {"location": "第2卷第1题", "basis": "试卷标题遗漏考点", "fix": "请核实知识点"}
        rejected = {"content": json.dumps({"verdict": "需修正", "issues": [issue]})}
        for endpoint in ("run", "stream"):
            result = self.run_case(endpoint, [self.papers(1), self.papers(1), self.papers(2)], [rejected, "通过"])
            self.assertEqual(5, len(result["paperWrites"]))
            self.assertEqual(2, len(self.reviews))
            self.assertIn("顺序表", self.last_draft_input)
            self.assertEqual(1, sum(s["tool"] == "replan" for s in result["processSteps"]))
            result = self.run_case(endpoint, [self.papers(1)] * 3, [rejected])
            self.assertNotIn("paperWrites", result)
            self.assertIn("方案重复", result["message"])
            self.assertEqual(1, len(self.reviews))

    def test_title_only_repair_is_not_undone_before_recheck(self):
        self.task = "根据错题定制一套试卷"
        self.profile["catalog"][self.variants[0]]["topics"].append("顺序表")
        title = "链表与顺序表对比训练"
        edited = tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": title, "questionIds": [self.variants[0]]}])
        for endpoint in ("run", "stream"):
            result = self.run_case(endpoint, [self.papers(1, 1), edited], ["需修正", "通过"])
            self.assertEqual(2, len(self.reviews))
            self.assertEqual(title, self.reviews[1]["proposal"]["paperWrites"][0]["title"])
            self.assertEqual(title, result["paperWrites"][0]["title"])
            self.assertIn("第1卷调整标题", str(result["processSteps"]))

    def test_preserve_model_lengths_and_titles(self):
        ids = [f"q{i}" for i in range(20)]
        for q in ids:
            self.profile["catalog"][q] = {"subject": "数据结构", "topics": ["链表"]}
        for n in (3, 5, 12, 20):
            proposal = {"operation": "create", "title": "链表入门", "questionIds": ids[:n]}
            call = tool_call("plan_practice_papers", operations=[proposal])
            for suffix in ("", f"，每套{n}题"):
                self.task = "根据错题定制一套试卷" + suffix
                result = self.run_case("run", [call], ["通过"])
                self.assertEqual([proposal], result["paperWrites"])
                self.assertEqual([proposal], self.reviews[0]["proposal"]["paperWrites"])

    def test_only_requested_time_limits_reach_review_and_confirmation(self):
        def timed(qid):
            return tool_call("plan_practice_papers", operations=[
                {"operation": "create", "title": "链表训练", "questionIds": [qid], "timeLimitMinutes": 30}])

        for suffix, minutes in [("", None), ("，不限时", None), ("，只练链表", None), ("，之前练了30分钟这次不限时", None),
                                ("，限时30分钟", 30), ("，每卷半小时", 30)]:
            with self.subTest(suffix=suffix):
                self.task = "根据我的错题定制一套试卷" + suffix
                result = self.run_case("stream", [timed(q) for q in self.variants[:2]], ["需修正", "通过"])
                for review in self.reviews:
                    self.assertEqual(minutes, review["proposal"]["paperWrites"][0].get("timeLimitMinutes"))
                self.assertEqual(self.reviews[-1]["proposal"]["paperWrites"], result["paperWrites"])

    def test_repeated_batches_preserve_requested_slots(self):
        ids = [f"q{n:03d}" for n in range(80)]
        self.profile["catalog"] = {qid: {"subject": "数据结构", "topics": ["栈"]} for qid in ids}
        self.profile["catalog"][ids[-1]]["topics"] = ["队列", "缓冲区"]
        self.profile["history"] = {qid: {"wrong": 1, "attempts": 1, "saved": True, "ungraded": 0}
                                   for qid in (ids[0], ids[-1])}
        batches = []
        for _ in range(10):
            self.profile["recentPapers"] = list(reversed(batches))
            self.profile["recent"] = [q for p in batches[-10:] for q in p]
            call = tool_call("plan_practice_papers", operations=[
                {"operation": "create", "title": "栈", "questionIds": ids[i:i+5]} for i in range(0, 25, 5)])
            result = self.run_case("stream", [call], ["通过"])
            papers = result["paperWrites"]
            self.assertEqual(self.reviews[0]["proposal"]["paperWrites"], papers)
            selected = {q for p in papers for q in p["questionIds"]}
            self.assertEqual(25, len(selected))
            self.assertEqual(set(ids[:25]), selected)
            batches.extend(p["questionIds"] for p in papers)

    def test_recent_partial_overlap_is_allowed(self):
        self.task = "根据我的错题定制一套试卷"
        self.profile["recentPapers"] = [self.variants[:2]]
        self.profile["recent"] = self.variants[:2]
        ids = self.variants[1:4]
        call = tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": "链表", "questionIds": ids}])
        result = self.run_case("stream", [call], ["通过"])
        self.assertEqual(ids, result["paperWrites"][0]["questionIds"])

    def test_wrong_and_saved_originals_are_distinct(self):
        saved = self.variants[0]
        self.profile["history"][saved] = {"wrong": 0, "attempts": 1, "saved": True, "ungraded": 0}
        self.task = "根据错题定制一套试卷，只用做错的原题"
        valid = tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": "回顾", "questionIds": ["exam-2021-01"]}])
        result = self.run_case("stream", [self.papers(1, 1), valid], ["通过"])
        self.assertEqual(["exam-2021-01"], result["paperWrites"][0]["questionIds"])
        self.task = "根据错题本生成一套试卷，只用收录的原题"
        result = self.run_case("run", [self.papers(1, 1)], ["通过"])
        self.assertEqual([saved], result["paperWrites"][0]["questionIds"])

    def test_reordered_old_paper_is_not_rewritten(self):
        self.task = "根据答题历史定制一套试卷"
        self.profile["catalog"].pop("exam-2021-01")
        self.profile["history"][self.variants[0]] = self.profile["history"].pop("exam-2021-01")
        self.profile["recentPapers"] = [[q] for q in self.variants[3:]] + [self.variants[:3]]
        self.profile["recent"] = self.variants
        call = tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": "链表", "questionIds": self.variants[:3][::-1]}])
        result = self.run_case("run", [call], ["通过"])
        actual = result["paperWrites"][0]["questionIds"]
        self.assertEqual(3, len(set(actual)))
        self.assertEqual(self.variants[:3][::-1], actual)

    def test_subject_not_lost_when_all_its_proposed_questions_are_stale(self):
        self.task = "综合全部答题历史定制两套试卷"
        self.profile["history"]["os"] = {"wrong": 1, "saved": False, "attempts": 1, "ungraded": 0}
        for q in ("os", "variant"):
            self.profile["catalog"][q] = {"subject": "操作系统", "topics": ["调度"]}
        self.profile["recent"] = ["os"]
        self.profile["recentPapers"] = [["os"]] * 10 + [["variant"]]
        call = tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": "练习", "questionIds": [q]} for q in ("os", self.variants[0])])
        result = self.run_case("stream", [call], ["通过"])
        self.assertIn("os", [p["questionIds"][0] for p in result["paperWrites"]])

    def test_ungraded_or_correct_only_data_cannot_establish_weakness(self):
        for ungraded in (0, 1):
            self.profile["history"]["exam-2021-01"].update(wrong=0, saved=False, ungraded=ungraded)
            result = self.run_case("stream", [self.papers(1)], ["通过"])
            self.assertNotIn("paperWrites", result)
            self.assertIn("薄弱", result["message"])
            self.assertEqual([], self.reviews)

    def test_personal_selection_repairs_mistitled_irrelevant_and_reused_questions(self):
        self.profile["recent"] = [self.variants[0]]
        self.profile["catalog"]["right"] = {"subject": "数据结构", "topics": ["堆的概念"]}
        self.profile["history"]["right"] = {"wrong": 0, "attempts": 1, "saved": False, "ungraded": 0}
        self.profile["catalog"]["other"] = {"subject": "操作系统", "topics": ["链表"]}
        self.profile["catalog"]["untagged"] = {"subject": "数据结构", "topics": []}
        call = tool_call("plan_practice_papers", operations=[
            {"operation": "create", "title": "堆与排序", "questionIds": [qid]}
            for qid in ["right", "other", "untagged", self.variants[0], self.variants[0]]])
        for endpoint in ("run", "stream"):
            result = self.run_case(endpoint, [call, self.papers(1)], ["需修正", "通过"])
            self.assertIn("other", self.reviews[0]["selected"])
            self.assertEqual([self.variants[0]], self.reviews[0]["duplicateQuestionIds"])
            self.assertEqual(self.reviews[1]["proposal"]["paperWrites"], result["paperWrites"])
            self.assertNotIn("other", self.reviews[1]["selected"])

    def test_deliberately_requested_originals_are_not_replaced(self):
        self.task = "综合答题历史与错题记录，定制一套试卷，只用做错的原题，命名为回顾"
        self.profile["recent"] = [self.variants[0]]
        self.profile["history"][self.variants[0]] = {"wrong": 1, "attempts": 1, "saved": True, "ungraded": 0}
        original = {"operation": "create", "questionIds": [self.variants[0]], "title": "回顾"}
        result = self.run_case("stream", [tool_call("plan_practice_papers", operations=[original])], ["通过"])
        self.assertEqual([original], result["paperWrites"])

    def test_limited_pool_discloses_reuse_instead_of_adding_unrelated_questions(self):
        self.task = "根据错题定制两套试卷"
        self.profile["history"][self.variants[2]] = self.profile["history"].pop("exam-2021-01")
        self.profile["catalog"] = {k: self.profile["catalog"][k] for k in self.variants[:3]}
        self.profile["catalog"]["other"] = {"subject": "数据结构", "topics": ["堆"]}
        operations = [{"operation": "create", "title": "练习", "questionIds": ids} for ids in [
            self.variants[:2], [self.variants[2], "other"]]]
        fixed = [operations[0], {**operations[1], "questionIds": [self.variants[2], self.variants[0]]}]
        result = self.run_case("stream", [tool_call("plan_practice_papers", operations=op)
                                         for op in (operations, fixed)], ["需修正", "通过"])
        self.assertNotIn("other", self.reviews[1]["selected"])
        self.assertEqual(1, len(self.reviews[1]["duplicateQuestionIds"]))
        self.assertEqual(fixed, result["paperWrites"])

    def test_all_history_provides_missing_subjects_without_overriding_focus(self):
        self.profile["history"]["missed"] = {"attempts": 1, "wrong": 1, "saved": False, "ungraded": 0}
        for key in ("missed", "fresh"):
            self.profile["catalog"][key] = {"subject": "操作系统", "topics": ["进程状态"]}
        result = self.run_case("stream", [self.papers(1)], ["通过"])
        ids = [q for paper in result["paperWrites"] for q in paper["questionIds"]]
        self.assertNotIn("missed", ids)
        self.assertIn("操作系统", str(self.reviews[0]["profile"]))
        self.task = "综合全部错题记录定制5套数据结构试卷"
        result = self.run_case("stream", [self.papers(1)], ["通过"])
        self.assertNotIn("操作系统", str(result["paperWrites"]))

    def test_missing_action_then_repair_or_research(self):
        missing = {"content": "已保存"}
        query = tool_call("query_questions", operation="list", scope="official")
        for endpoint in ("run", "stream"):
            for actions, verdicts in [
                ([missing, self.papers(1)], ["通过"]),
                ([query, missing, self.papers(1)], ["通过"]),
                ([self.papers(1), missing, self.papers(2)], ["需修正", "通过"]),
                ([self.papers(1), missing, query, self.papers(2)], ["证据不足", "通过"]),
                ([self.papers(1), query, missing, self.papers(2)], ["证据不足", "通过"]),
                ([{"content": "", "truncated": True}, self.papers(1)], ["通过"]),
                ([tool_call("plan_practice_papers", operations=[]), self.papers(1)], ["通过"]),
            ]:
                with self.subTest(endpoint=endpoint, verdicts=verdicts.copy()):
                    result = self.run_case(endpoint, actions, verdicts)
                    self.assertEqual(5, len(result["paperWrites"]))
                    self.assertFalse(verdicts)
                    self.assertEqual(1, sum(s["tool"] == "replan" for s in result["processSteps"]))
                    self.assertNotIn("已保存", str(result))

    def test_clarify_or_stop_without_fabricated_success(self):
        for endpoint in ("run", "stream"):
            result = self.run_case(endpoint, [{"content": "请选择哪一门科目？"}], [])
            self.assertIn("科目", result["message"])
            result = self.run_case(endpoint, [{"content": "操作已完成"}] * 3, [])
            self.assertIn("模型未提交组卷方案", result["message"])
            self.assertNotIn("paperWrites", result)
            result = self.run_case(endpoint, [{"content": ""}, tool_call("mutate_focus")], [])
            self.assertIn("未提交", result["message"])
            self.assertEqual([], self.reviews)

    def test_recheck_variants(self):
        for endpoint in ("run", "stream"):
            result = self.run_case(endpoint, [self.papers(1), self.papers(2)], ["需修正", "通过"])
            self.assertEqual(5, len(result["paperWrites"]))
            self.assertEqual(["exam-2016-02"], result["paperWrites"][0]["questionIds"])
            self.assertEqual(2, len(self.reviews))
            self.assertEqual(4, self.reviews[1]["profile"]["作答次数"])
            self.assertNotIn("exam-2021-01", self.reviews[1]["selected"])
            self.assertEqual(["warning", "done"], [p["status"] for p in result["processSteps"] if p["tool"] == "write"])

    def test_research_and_count(self):
        query = tool_call("query_questions", operation="list", scope="official")
        result = self.run_case("stream", [self.papers(1, 4), self.papers(1), query, self.papers(2)], ["证据不足", "通过"])
        self.assertEqual(5, len(result["paperWrites"]))
        self.assertEqual(1, sum(s["tool"] == "research" for s in result["processSteps"]))

    def test_no_unsafe_or_repeated_retries(self):
        for actions, verdicts in [
            ([self.papers(1), self.papers(1)], ["需修正"]),
            ([self.papers(1), tool_call("mutate_focus", action="create")], ["需修正"]),
            ([self.papers(1)], ["禁止"]), ([self.papers(1)], ["需澄清"]),
            ([self.papers(1), *[{"content": "已保存"}] * 3], ["需修正"]),
            ([self.papers(i) for i in range(1, 5)], ["需修正"] * 4),
        ]:
            result = self.run_case("run", actions, verdicts)
            self.assertNotIn("paperWrites", result)
            self.assertIn("未提交", result["message"])
        self.profile["history"] = {}
        self.assertIn("没有可用", self.run_case("stream", [], [])["message"])

    def test_empty_search_replans_without_forgetting_scope(self):
        for endpoint in ("run", "stream"):
            queries = [tool_call("query_questions", operation="list", scope="official", keyword=q)
                       for q in ("单链表指针", "链表")]
            result = self.run_case(endpoint, [self.papers(1), *queries, self.papers(2)],
                                   ["证据不足", "通过"], empty_query=True)
            self.assertEqual(5, len(result["paperWrites"]))
            self.assertEqual(1, sum(s["tool"] == "replan" for s in result["processSteps"]))

    def test_empty_query_is_not_replayed(self):
        for endpoint in ("run", "stream"):
            query = tool_call("query_questions", operation="list", scope="official", keyword="链表")
            result = self.run_case(endpoint, [self.papers(1), query, query], ["证据不足"], empty_query=True)
            self.assertEqual(2, self.lookup_count)
            self.assertNotIn("paperWrites", result)
            self.assertIn("链表训练 5", result["message"])

    def test_same_draft_can_be_verified_after_research(self):
        query = tool_call("query_questions", operation="list", scope="official")
        result = self.run_case("run", [self.papers(1), query, self.papers(1)], ["证据不足", "通过"])
        self.assertEqual(5, len(result["paperWrites"]))
        self.assertIn("exam-2027-01", str(self.reviews[-1]["evidence"]))

    def test_only_authorized_targets_and_time_budget(self):
        from main import personal_papers
        self.assertFalse(personal_papers("列出试卷里的错题"))
        self.assertFalse(personal_papers("如何根据错题生成试卷？"))
        self.assertFalse(personal_papers("根据错题分析，不要组卷"))
        with patch("main.CHAT_SECONDS", 10):
            self.assertIn("时间不足", self.run_case("run", [self.papers(1)], ["需修正"])["message"])
        query = tool_call("query_questions", operation="list", scope="custom")
        self.assertNotIn("paperWrites", self.run_case("stream", [self.papers(1), query], ["证据不足"]))


class StreamTest(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("main.review_write", return_value=None))
        self.client = TestClient(app, headers={"Authorization": "Bearer local-test"})
        self.input = {
            **TEST_MODEL,
            "message": "帮我总结一下栈和队列",
            "activity": {"date": "2026-12-15"},
            "noteAccess": {"port": 12345, "token": "a" * 64},
        }

    def test_resume_text_without_tools_or_duplicate_prefix(self):
        body = {**self.input, "message": "介绍栈", "completed": {"0": {"prefix": "栈的特点"}}}
        with patch("main.needs_review", return_value=False), \
                patch("main.complete", return_value={"content": "栈的特点是后进先出。"}) as model:
            event, reply = parse_sse(self.client.post("/v7/stream", json=body).text)[-1]
        self.assertEqual("done", event)
        self.assertEqual("栈的特点是后进先出。", reply["message"])
        self.assertEqual([], model.await_args.args[2])

    def test_resume_answer_only_rechecks_original(self):
        async def stream(*args, **kwargs):
            yield "message", {"content": "栈是后进先出。"}
        with patch("main.needs_review", return_value=True), patch("main.complete_stream", stream), \
                patch("main.complete", side_effect=[TimeoutError(), {"content": '{"verdict":"通过","issues":[]}'}]) as model:
            events = parse_sse(self.client.post("/v7/stream", json=self.input).text)
            saved, = [data for event, data in events if event == "checkpoint"]
            self.assertIn("未完成审查", events[-1][1]["message"])
            body = {**self.input, "completed": saved}
            event, reply = parse_sse(self.client.post("/v7/stream", json=body).text)[-1]
        self.assertEqual("done", event)
        self.assertEqual("栈是后进先出。", reply["message"])
        self.assertEqual(2, model.await_count)

    def test_response_boundaries(self):
        for endpoint in ("run", "stream"):
            def ask(text, *replies):
                actions = iter(replies)

                async def stream(*args, **kwargs):
                    yield "message", next(actions)

                with patch("main.complete", side_effect=actions), patch("main.complete_stream", stream), \
                        patch("main.gateway_data", return_value={"items": [], "total": 0}):
                    res = self.client.post("/v7/" + endpoint, json={**self.input, "message": text})
                return parse_sse(res.text)[-1][1] if endpoint == "stream" else res.json() if res.status_code == 200 else {"status": res.status_code}

            malformed = {"tool_calls": [{"id": "bad", "function": {"arguments": "{}"}}]}
            self.assertEqual(422, ask("查题库", malformed)["status"])
            for content in ("非 JSON", '{"a":1}'):
                parsed = json.loads(ask("仅返回JSON，描述队列", {"content": content})["message"])
                self.assertIn("error" if content == "非 JSON" else "a", parsed)
            truncated = ask("仅返回JSON，描述队列", *[{"content": '{"a":', "truncated": True}] * 3)
            self.assertIn("error", json.loads(truncated["message"]))
            draft = tool_call("plan_notes", scope="draft", action="create", title="栈", body="后进先出")
            self.assertNotIn("notePlan", ask("按当前要求创建笔记", {"content": "我会整理"}, draft))
            question = "你希望重点介绍哪一章呢。"
            self.assertIn(question, ask("按以下要求新建笔记", {"content": question})["message"])
            timer = tool_call("plan_utility", action="start_timer", mode="focus", minutes=25)
            query = tool_call("query_focus", range="7d")
            for pair in ((timer, query), (query, timer)):
                result = ask("查最近七天专注并开始25分钟专注", *pair, {"content": "暂无记录"})
                self.assertEqual("暂无记录", result["message"])
                self.assertEqual(25, result["utilityPlan"]["minutes"])

    def test_consultations_offer_only_reads(self):
        import main
        for text in ("根据错题生成试卷可以吗？", "不用保存，只想看看根据错题生成试卷会是什么样"):
            body = main.RunInput.model_validate({**self.input, "message": text})
            self.assertFalse(main.personal_papers(text))
            state = dict(write_input=body, has_activity=False, saved_note_ids=set(), note_access=body.note_access)
            tools, _ = main._build_tools_and_force(state)
            self.assertTrue(tools)
            self.assertTrue(all(t["function"]["name"] in main.READ_ONLY_BATCH_TOOLS for t in tools))
            self.assertIsNone(main.required_step({**state, "paper_profile": {}}))

    def test_counts_follow_current_request(self):
        import main
        self.assertEqual(1, main.requested_number("参考之前的三套试卷，按错题再生成一套试卷", r"(?:套|份)"))
        self.assertIn("12 道", main.check_answer("出十二道例题", "例题1\n例题2")[0])
        self.assertIsNone(main.requested_number("生成三至五套", "套"))
        for text, count in (("每套十二道题", 12), ("每套二十题", 20), ("共二十一题", 21)):
            body = main.RunInput.model_validate({**self.input, "message": text})
            paper = {"operation": "create", "title": "练习", "questionIds": ["a"]}
            self.assertIn(str(count), main.paper_checks({"write_input": body}, [paper]))

    def test_study_note_excludes_appendix_and_rejects_duplicates(self):
        from main import study_sections
        section = "## 复习笔记\n甲\n### 细节\n乙\n"
        self.assertEqual("甲\n### 细节\n乙", study_sections(section + "## 附录\n丙")["复习笔记"].strip())
        self.assertFalse(study_sections(section * 2)["复习笔记"])

    def test_reference_images_merge_before_deduplication(self):
        from main import RunInput, select_history
        refs = [dict(kind="mistake", title="题图", contextImages=[
            dict(name=name, dataUrl="data:image/png;base64," + data)])
            for name, data in (("A", "YQ=="), ("B", "Yg=="), ("A", "YQ=="))]
        body = RunInput.model_validate({**self.input, "references": refs})
        select_history(body)
        self.assertEqual(["A", "B"], [im.name for im in body.images])

    def test_output_editor_never_appends_fallback_to_partial_text(self):
        import main
        async def editor(*args, **kwargs):
            yield "delta", "前半"
            raise HTTPException(502)
        async def run():
            model = main.OutputModel(model="m", baseUrl="http://localhost", contextWindow=8192, maxOutputTokens=1024)
            return [e async for e in main.delegate_output_stream(model, "test", "完整原稿")]
        with patch("main.complete_stream", editor):
            self.assertEqual([("fallback", "完整原稿")], asyncio.run(run()))

    def test_output_limit_tracks_remaining_context_and_model_cap(self):
        import main
        body = main.RunInput(**self.input)
        self.assertEqual(131072, body.max_output_tokens)
        messages = [{"role": "user", "content": "test"}]
        tools = [main.READ]
        state = {"context_window": 256000, "max_output_tokens": body.max_output_tokens}
        self.assertEqual(131072, main.turn_output(state, messages, tools))
        state["context_window"] = 128000
        self.assertEqual(128000 - main.estimated_tokens(messages) - main.estimated_tokens(tools) - 128,
                         main.turn_output(state, messages, tools))
        state["max_output_tokens"] = 8192
        self.assertEqual(8192, main.turn_output(state, messages, tools))
        with self.assertRaises(main.ContextLimit):
            main.turn_output(state, [{"role": "user", "content": "a" * 384000}], tools)

    def test_continuation_preserves_prefix_and_never_replays_tools(self):
        first = {"content": "队列遵循先进先出", "truncated": True}

        async def stream(*args, **kwargs):
            yield "delta", first["content"]
            yield "message", first

        for route in ("run", "stream"):
            tail = {"content": "先进先出，栈相反。"}
            with patch("main.complete", side_effect=[first, tail] if route == "run" else [tail]) as model, \
                    patch("main.complete_stream", stream):
                response = self.client.post("/v7/" + route, json=self.input)
            if route == "stream":
                events = parse_sse(response.text)
                result = events[-1][1]
                self.assertEqual(result["message"], "".join(e["content"] for k, e in events if k == "delta"))
            else:
                result = response.json()
            self.assertEqual("队列遵循先进先出，栈相反。", result["message"])
            self.assertEqual([], model.call_args.args[2])
            self.assertGreater(model.call_args.kwargs["max_output_tokens"], 128000 // 3)
            self.assertLess(model.call_args.kwargs["max_output_tokens"], 128000)
            self.assertEqual("low", model.call_args.kwargs["thinking_effort"])

    def test_empty_retry_and_budget_exhaustion(self):
        empty = {"content": "", "truncated": True}
        with patch("main.complete", side_effect=[empty, {"content": "恢复正文"}]):
            self.assertEqual("恢复正文", self.client.post("/v7/run", json=self.input).json()["message"])
        with patch("main.complete", return_value=empty) as model:
            answer = self.client.post("/v7/run", json=self.input).json()
            self.assertIn("上限", answer["message"])
            self.assertEqual(3, model.await_count)
        with patch("main.complete", side_effect=[{"content": "已给出部分", "truncated": True}, HTTPException(502)]):
            self.assertIn("已给出部分", self.client.post("/v7/run", json=self.input).json()["message"])

    def test_stage_boundaries_and_read_only_permissions(self):
        import main
        task = ("一、学习情况诊断\n1. 查询30天。\n二、错题专项分析\n选10道错题。\n"
                "三、创建个性化专项练习\n创建一份练习，共20道题。\n四、智能组卷\n创建一套试卷，限时180分钟。\n"
                "五、制定学习计划\n未来7天，每天3小时。\n六、知识点教学\n出3道题。\n七、执行与结果要求\n不要改记录。")
        body = main.RunInput(**{**self.input, "message": task, "readOnly": True, "maxOutputTokens": 8192})
        stages = main.study_stages(body)
        self.assertEqual(6, len(stages))
        self.assertEqual(20, main.paper_quantities(stages[2][2])[2])
        self.assertNotIn("3小时", stages[3][2])
        self.assertEqual(8192, body.max_output_tokens)
        self.assertEqual([], main.study_stages(body.model_copy(update={"message": "一、学习计划\n二、复习安排"})))
        with patch("main.complete", return_value={"content": "本阶段正文"}) as model:
            result = self.client.post("/v7/run", json=body.model_dump(by_alias=True)).json()
        self.assertNotIn("paperWrites", result)
        for call in model.call_args_list:
            self.assertTrue({t["function"]["name"] for t in call.args[2]} <= main.READ_ONLY_BATCH_TOOLS)

    def test_partial_call_restarts_without_executing_fragments(self):
        partial = {"truncated": True, "content": ""}
        lookup = tool_call("today_activity")
        with patch("main.complete", side_effect=[partial, lookup, {"content": "查询结束"}]) as model:
            result = self.client.post("/v7/run", json={**self.input, "message": "今天学习情况"}).json()
        self.assertIn("查询结束", result["message"])
        self.assertEqual(3, model.await_count)
        self.assertEqual(1, sum(m["role"] == "tool" for m in model.call_args.args[1]))

    def test_separate_stages_retain_progress_and_limit_writes(self):
        task = ("一、学习情况诊断 1. 查看学习情况。 二、错题专项分析 1. 复盘。 "
                "三、创建个性化专项练习 创建一份练习，共1道题。 四、智能组卷 创建一套试卷，共1道题。不得重复。 "
                "五、制定学习计划 给出计划。 六、知识点教学 出3道题。 七、执行与结果要求 不得删除。请用表格汇总。")
        def paper(title, qid="exam-2020-01"):
            return tool_call("plan_practice_papers", operations=[
                {"operation": "create", "title": title, "questionIds": [qid]}])
        for route in ("run", "stream"):
            replies = [{"content": "诊断正文"}, HTTPException(502), paper("专项练习"), paper("模拟试卷"),
                       paper("模拟试卷", "exam-2020-02"), {"content": "复习安排"},
                       {"content": '{"verdict":"通过","issues":[]}'}, {"content": "教学正文"}]
            with patch("main.complete", side_effect=replies) as model:
                response = self.client.post("/v7/" + route, json={**self.input, "message": task})
            result = response.json() if route == "run" else parse_sse(response.text)[-1][1]
            self.assertEqual("已拆解 6 项任务", result["processSteps"][0]["label"])
            self.assertEqual(["专项练习", "模拟试卷"], [p["title"] for p in result["paperWrites"]])
            self.assertEqual(["exam-2020-02"], result["paperWrites"][1]["questionIds"])
            for expected in ("诊断正文", "失败", "| 错题专项分析 | 未完成 |", "复习安排", "教学正文"):
                self.assertIn(expected, result["message"])
            self.assertIn("诊断正文", str(model.call_args_list[2].args[1]))
            self.assertNotIn("plan_practice_papers", [t["function"]["name"] for t in model.call_args.args[2]])

    def test_truncated_normal_answer_is_marked_on_both_routes(self):
        reply = {"content": "[[TITLE: 测试]]\n未完[[SUGGESTIONS: 追问", "truncated": True}
        async def stream(*args, **kwargs):
            yield "delta", reply["content"]
            yield "message", reply
        with patch("main.complete", AsyncMock(return_value=reply)), patch("main.complete_stream", stream):
            result = self.client.post("/v7/run", json=self.input).json()
            events = parse_sse(self.client.post("/v7/stream", json=self.input).text)
        self.assertIn("上限", result["message"])
        self.assertNotIn("[[", result["message"])
        self.assertEqual(result["message"], events[-1][1]["message"])
        self.assertEqual(result["message"], "".join(e["content"] for k, e in events if k == "delta"))

    def test_orchestration_only_sends_the_draft_to_the_output_model(self):
        draft = "这是一段用于核对编排模式的说明。" * 40
        self.input["outputModel"] = {
            "model": "output-model", "baseUrl": "https://output.example/v1",
            "contextWindow": 8192, "maxOutputTokens": 4096,
        }
        writer_calls = []

        async def fake_stream(*args, **kwargs):
            if kwargs.get("model") == "output-model":
                writer_calls.append((args, kwargs))
                yield ("delta", "整理")
                yield ("delta", draft[2:])
                yield ("message", {"content": "整理" + draft[2:]})
                return
            yield ("reasoning", "内部推理")
            yield ("delta", draft)
            yield ("message", {"content": draft})

        async def fake_stream_tool_call(*args, **kwargs):
            if kwargs.get("model") == "output-model":
                writer_calls.append((args, kwargs))
                yield ("message", {"tool_calls": [{}]})
                return
            yield ("reasoning", "内部推理")
            yield ("delta", draft)
            yield ("message", {"content": draft})

        headers = {"X-Output-Model-Key": "output-test-key"}
        with patch("main.complete_stream", side_effect=fake_stream):
            events = parse_sse(self.client.post("/v7/stream", json=self.input, headers=headers).text)
        self.assertEqual(events[-1][1]["message"], "整理" + draft[2:])
        self.assertEqual([item["content"] for kind, item in events if kind == "delta"], ["整理", draft[2:]])
        self.assertEqual(len(writer_calls), 1)
        w_args, w_kwargs = writer_calls[0]
        self.assertEqual(w_args[0], "output-test-key")
        self.assertEqual(w_args[1][-1]["content"], draft)
        self.assertEqual(w_args[2], [])
        self.assertEqual(w_kwargs["model"], "output-model")

        writer_calls.clear()
        with patch("main.complete_stream", side_effect=fake_stream_tool_call):
            events = parse_sse(self.client.post("/v7/stream", json=self.input, headers=headers).text)
        self.assertEqual(events[-1][1]["message"], draft)
        self.assertEqual(len(writer_calls), 1)

    def test_profile_and_untruncated_history(self):
        self.input.update(agents="先给提示", memory="复习树", summary="之前学过栈",
                          history=[{"role": "user", "content": "字" * 1500}] * 25)
        with patch("main.complete", new_callable=AsyncMock, return_value={"content": "回答"}) as model:
            response = self.client.post("/v5/run", json=self.input)
        self.assertEqual(response.status_code, 200, response.text)
        messages = model.call_args.args[1]
        self.assertNotIn("先给提示", messages[0]["content"])
        self.assertEqual(json.loads(messages[1]["content"]), {
            "AGENTS.md": "先给提示", "MEMORY.md": "复习树", "历史摘要": "之前学过栈"})
        self.assertEqual(messages[2:-1], self.input["history"])
        self.assertEqual(messages[-1]["content"], self.input["message"])

    def test_incomplete_summary_and_fast_path_preserve_cursor(self):
        import main
        self.input.update(summary="旧摘要", compact=[{"role": "user", "content": "早期对话"}])
        body = main.RunInput.model_validate(self.input)
        with patch("main.complete", return_value={"content": "半截", "truncated": True}):
            with self.assertRaises(main.ContextLimit):
                asyncio.run(main.conversation_messages(body, "test", "key", scoped=True))
        with patch("main.practice_coach_reply", return_value={"message": "已复评"}):
            self.assertTrue(asyncio.run(main.quick_reply(body, True, True))["summarySkipped"])
        with patch("main.local_draft_reply", return_value={"message": "草稿"}):
            self.assertTrue(asyncio.run(main.quick_reply(body, True, False))["summarySkipped"])

    def test_replay_and_ordinary_paper_plan(self):
        import main
        body = main.RunInput.model_validate({**self.input, "message": "创建一套试卷并制定七天复习计划"})
        state = {"write_input": body, "messages": [{"content": ""}], "note_access": body.note_access}
        asyncio.run(main.prepare_study_plan(state, body, main.study_plan(body.message)))
        self.assertIn("plan_practice_papers", state["study_tools"])
        self.assertEqual("plan_practice_papers", main.required_step(state))
        body.read_only = True
        self.assertIsNone(main.required_step(state))
        self.assertIsNone(asyncio.run(main.quick_reply(body, True, True)))

    def test_bounded_personal_profile_and_pending_courses(self):
        import main
        body = main.RunInput.model_validate({**self.input, "activity": {"date": "2026-12-15"}, "message": "近7天错题原题组卷"})
        state = {"write_input": body, "note_access": body.note_access}
        with patch("main.gateway_data", return_value={"history": {}, "catalog": {}}) as gateway:
            asyncio.run(main.load_paper_profile(state))
        self.assertEqual({"operation": "paper_profile", "from_date": "2026-12-09", "to_date": "2026-12-15"}, gateway.await_args.args[2])
        state.update(study_tools={"plan_schedule_changes", "create_note"}, study_verified=True,
                     pending_courses=[{"operation": "add_course"}], pending_study_note={"title": "标题"}, verified_note_body="正文")
        result = {"message": "计划"}
        main.attach_study_note(state, result)
        self.assertEqual("正文", result["learningCreation"]["notes"][0]["body"])
        self.assertEqual(state["pending_courses"], result["learningCreation"]["courses"])

    def test_summary_rejects_any_partial_chunk(self):
        import main
        body = main.RunInput.model_validate({**self.input, "contextWindow": 4096, "summary": "旧摘要",
            "compact": [{"role": "user", "content": f"约束{i}"} for i in range(3)]})
        for at in range(4):
            rounds = [{"content": f"摘要{i}", "truncated": i == at} for i in range(3)]
            with patch("main.estimated_tokens", side_effect=lambda s: 2000 if str(s).startswith("约束") else 10), \
                    patch("main.complete", side_effect=rounds) as model:
                if at < 3:
                    with self.assertRaises(main.ContextLimit):
                        asyncio.run(main.conversation_messages(body, "test", "key"))
                    self.assertEqual(at + 1, model.await_count)
                else:
                    _, update = asyncio.run(main.conversation_messages(body, "test", "key"))
                    self.assertEqual({"summary": "摘要2"}, update)
            self.assertEqual("旧摘要", body.summary)
            self.assertEqual(3, len(body.compact))

    def test_compact_quick_paths_do_not_advance_history(self):
        snapshot = {"latest": None, "target": {"subject": "网络", "topic": "TCP", "attempted": 3, "missed": 1, "questions": ["exam-2009-01"]}}
        for path in ("/v7/run", "/v7/stream"):
            for text in ("根据最近错题生成复练", "复评复练结果", "我有几篇草稿"):
                data = {**self.input, "message": text, "compact": [{"role": "user", "content": "旧约束"}]}
                if "草稿" in text:
                    data["draft"] = json.dumps({"source": "local-drafts", "mode": "count", "count": 3, "items": []})
                with patch("main.gateway_data", return_value=snapshot):
                    response = self.client.post(path, json=data)
                result = parse_sse(response.text)[-1][1] if path.endswith("stream") else response.json()
                self.assertTrue(result["summarySkipped"])
                self.assertNotIn("summary", result)

    def test_stream_rolls_summary_forward(self):
        self.input.update(summary="旧摘要", compact=[{"role": "user", "content": "早期对话"}])

        async def reply(key, messages, *args, **kwargs):
            self.assertIn("新摘要", messages[1]["content"])
            self.assertNotIn("早期对话", str(messages))
            yield ("message", {"content": "回答"})

        with patch("main.complete", new_callable=AsyncMock, return_value={"content": "新摘要"}) as model, \
                patch("main.complete_stream", side_effect=reply):
            response = self.client.post("/v5/stream", json=self.input)
        self.assertIn("旧摘要", model.call_args.args[1][1]["content"])
        self.assertIn("早期对话", model.call_args.args[1][1]["content"])
        self.assertEqual(parse_sse(response.text)[-1], ("done", {"summary": "新摘要", "message": "回答"}))

    def test_note_plans_are_previews_only(self):
        for scope, action in [("active", "delete"), ("deleted", "restore"), ("deleted", "purge"),
                              ("draft", "list"), ("draft", "publish"), ("draft", "delete"),
                              ("draft", "create"), ("active", "edit")]:
            call = tool_call("plan_notes", scope=scope, action=action, query="栈", **({"add_tags": ["复习"]} if action == "edit" else {}))
            with patch("main.complete", new_callable=AsyncMock, return_value=call):
                response = self.client.post("/v6/run", json=self.input)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["notePlan"]["action"], action)
            self.assertNotIn("note", response.json())

    def test_reject_active_purge_and_invalid_photo(self):
        for args in [{"action": "purge"}, {"action": "edit", "photo": "style", "width": 101}]:
            call = tool_call("plan_notes", scope="active", **args)
            with patch("main.complete", new_callable=AsyncMock, return_value=call):
                self.assertEqual(self.client.post("/v6/run", json=self.input).status_code, 422)

    def test_draft_overview_and_clear_use_current_snapshot(self):
        self.input["draft"] = json.dumps({"source": "local-drafts", "count": 1,
                                          "items": [{"title": "栈", "body": "先进后出"}]})
        self.input["history"] = [{"role": "assistant", "content": "我无法查看你界面里的草稿"}]
        with patch("main.complete", side_effect=AssertionError("Model called")), \
                patch("main.complete_stream", side_effect=AssertionError("Model called")):
            for text in ("草稿里现在有什么内容？", "看看我的草稿"):
                self.input["message"] = text
                reply = self.client.post("/v6/run", json=self.input).json()
                self.assertIn("栈", reply["message"])
                self.assertIn("先进后出", reply["message"])
                self.assertNotIn("notePlan", reply)
            for text in ("帮我清空草稿箱", "把草稿全部清除"):
                self.input["message"] = text
                reply = parse_sse(self.client.post("/v6/stream", json=self.input).text)[-1][1]
                self.assertEqual(reply["notePlan"], {"action": "delete", "scope": "draft", "query": "", "ids": []})
            for text in ("清除", "删除草稿？", "清空草稿箱？", "删除草稿"):
                self.input["message"] = text
                self.assertNotIn("notePlan", self.client.post("/v7/run", json=self.input).json())
            self.input["message"] = "清空草稿箱"
            self.input["draft"] = json.dumps({"source": "local-drafts", "count": 0, "items": []})
            reply = self.client.post("/v6/run", json=self.input).json()
            self.assertIn("空的", reply["message"])
            self.assertNotIn("notePlan", reply)

    def test_draft_scope_minimizes_model_payload(self):
        with patch("main.complete", side_effect=AssertionError("Model called")), \
                patch("main.complete_stream", side_effect=AssertionError("Model called")):
            self.input["draft"] = json.dumps({"source": "local-drafts", "mode": "count", "count": 2, "items": []})
            self.input["message"] = "我有几篇草稿？"
            count_reply = self.client.post("/v6/run", json=self.input).json()
            self.assertEqual(count_reply, {"message": "当前有 2 篇草稿。"})

            self.input["draft"] = json.dumps({
                "source": "local-drafts",
                "mode": "list",
                "count": 2,
                "items": [{"title": "A", "date": "2026-12-10"}, {"title": "B", "date": "2026-12-11"}],
            })
            self.input["message"] = "看看我的草稿"
            list_reply = self.client.post("/v6/run", json=self.input).json()
            self.assertIn("A", list_reply["message"])
            self.assertIn("B", list_reply["message"])

            self.input["draft"] = json.dumps({"source": "local-drafts", "mode": "clear", "count": 2, "items": []})
            self.input["message"] = "帮我清空草稿箱"
            clear_reply = parse_sse(self.client.post("/v6/stream", json=self.input).text)[-1][1]
            self.assertEqual(clear_reply["notePlan"], {"action": "delete", "scope": "draft", "query": "", "ids": []})

        self.input["draft"] = json.dumps({
            "source": "local-drafts",
            "mode": "single",
            "count": 2,
            "items": [{"title": "A", "body": "正文A"}],
        }, ensure_ascii=False)
        self.input["message"] = "总结《A》这篇草稿"
        captured = {}

        async def fake_complete(api_key, messages, tools, **kwargs):
            captured["messages"] = messages
            return {"content": "已总结A"}

        with patch("main.complete", side_effect=fake_complete):
            reply = self.client.post("/v6/run", json=self.input).json()
        self.assertEqual(reply["message"], "已总结A")
        joined = json.dumps(captured["messages"], ensure_ascii=False)
        self.assertIn("正文A", joined)
        self.assertNotIn("正文B", joined)

    def test_draft_context_and_photo_stream(self):
        self.input["draft"] = "本机草稿正文"
        async def stream(key, messages, tools, **kwargs):
            self.assertIn("本机草稿正文", messages[-2]["content"])
            self.assertNotIn("本机草稿正文", messages[0]["content"])
            yield ("message", tool_call("plan_notes", scope="draft", action="edit", photo="add", width=60))
        with patch("main.complete_stream", side_effect=stream):
            events = parse_sse(self.client.post("/v6/stream", json=self.input).text)
        self.assertEqual(events[-1][1]["notePlan"]["width"], 60)

    def test_date_time_preview(self):
        calls = [tool_call("read_note", id=91),
                 tool_call("preview_note_edit", id=91, date="2026-12-01", time="08:30")]
        with patch("main.complete", side_effect=calls), patch("main.note_data", return_value={"id": 91}):
            response = self.client.post("/v6/run", json=self.input)
        self.assertEqual(response.json()["editNote"], {"id": 91, "date": "2026-12-01", "time": "08:30"})

    def test_text_stream_emits_deltas_and_done(self):
        async def fake_stream(*args, **kwargs):
            yield ("delta", "栈是")
            yield ("delta", "后进先出。")
            yield ("message", {"content": "栈是后进先出。"})

        with patch("main.complete_stream", side_effect=fake_stream):
            response = self.client.post("/v4/stream", json=self.input)
        self.assertEqual(200, response.status_code)
        events = parse_sse(response.text)
        self.assertEqual(
            [
                ("delta", {"content": "栈是"}),
                ("delta", {"content": "后进先出。"}),
                ("done", {"message": "栈是后进先出。"}),
            ],
            events,
        )

    def test_tool_then_stream_emits_status_delta_and_done(self):
        self.input["message"] = "我今天做了多少题？"

        async def step1(*args, **kwargs):
            yield ("message", tool_call("today_activity"))

        async def step2(*args, **kwargs):
            yield ("delta", "今天做了 5 道题。")
            yield ("message", {"content": "今天做了 5 道题。"})

        with patch("main.complete_stream", side_effect=[step1(), step2()]):
            response = self.client.post("/v4/stream", json=self.input)
        self.assertEqual(200, response.status_code)
        events = parse_sse(response.text)
        self.assertEqual("status", events[0][0])
        self.assertEqual("today_activity", events[0][1]["tool"])
        self.assertEqual(("delta", {"content": "今天做了 5 道题。"}), events[1])
        self.assertEqual(("done", {"message": "今天做了 5 道题。"}), events[2])

    def test_notes_fortune_and_mindmaps_in_one_model_turn(self):
        self.input["message"] = "我今天新建笔记、抽签、创建思维导图了吗？"
        calls = [tool_call("search_notes", **{"from": "2026-12-15", "to": "2026-12-15"}),
                 tool_call("query_fortune"), tool_call("query_mindmap", operation="list", scope="mine")]
        batch = {"tool_calls": [reply["tool_calls"][0] for reply in calls]}
        data = [{"items": [{"title": "今天的笔记"}]}, {"items": [{"id": 3}]}, {"items": [{"title": "我的导图"}]}]
        final = {"content": "已查到今天的笔记、抽签和导图。"}

        def check_history(messages):
            self.assertEqual(batch["tool_calls"], messages[-4]["tool_calls"])
            self.assertEqual([call["id"] for call in batch["tool_calls"]],
                             [item["tool_call_id"] for item in messages[-3:]])
            self.assertEqual(data, [json.loads(item["content"]) for item in messages[-3:]])

        async def fake_stream(_key, messages, _tools, **_kwargs):
            if messages[-1]["role"] == "user":
                yield "message", batch
            else:
                check_history(messages)
                yield "message", final

        async def fake_complete(_key, messages, _tools, **_kwargs):
            if messages[-1]["role"] == "user":
                return batch
            check_history(messages)
            return final

        for endpoint in ("stream", "run"):
            with self.subTest(endpoint=endpoint), patch("main.complete_stream", side_effect=fake_stream), \
                    patch("main.complete", side_effect=fake_complete), patch("main.gateway_data", side_effect=data) as gateway:
                response = self.client.post(f"/v7/{endpoint}", json=self.input)
                result = parse_sse(response.text)[-1][1] if endpoint == "stream" else response.json()
                self.assertEqual(final["content"], result.get("message"), result)
                self.assertEqual(["/notes", "/fortune", "/mindmaps"],
                                 [call.args[1] for call in gateway.await_args_list])

    def test_repeated_activity_and_mistakes_keep_their_results_and_allow_recent(self):
        self.input["message"] = "汇总今日学习和今日错题，今天没有错题就查最近。"
        activity = tool_call("today_activity")["tool_calls"][0]
        today = tool_call("review_practice_mistakes", period="today")["tool_calls"][0]
        recent = {**tool_call("review_practice_mistakes", period="recent")["tool_calls"][0], "id": "recent"}
        today_data = {"period": "today", "items": []}
        recent_data = {"period": "recent", "items": [{"id": "test-question"}]}
        final = {"content": "今日没有错题，已查到近期错题。"}

        async def fake_complete(_key, messages, _tools, **_kwargs):
            last = messages[-1]
            if last["role"] == "user":
                return {"tool_calls": [activity, today]}
            if last["tool_call_id"] == today["id"]:
                return {"tool_calls": [{**activity, "id": "activity_again"}, {**today, "id": "today_again"}, recent]}
            self.assertEqual(
                [self.input["activity"], today_data, recent_data],
                [json.loads(item["content"]) for item in messages[-3:]],
            )
            return final

        async def fake_stream(*args, **kwargs):
            yield "message", await fake_complete(*args, **kwargs)

        for endpoint in ("stream", "run"):
            with self.subTest(endpoint=endpoint), patch("main.complete_stream", side_effect=fake_stream), \
                    patch("main.complete", side_effect=fake_complete), \
                    patch("main.gateway_data", side_effect=[today_data, recent_data]) as gateway:
                response = self.client.post(f"/v7/{endpoint}", json=self.input)
                result = parse_sse(response.text)[-1][1] if endpoint == "stream" else response.json()
                self.assertEqual(final["content"], result.get("message"), result)
                self.assertEqual(["today", "recent"], [entry.args[2]["period"] for entry in gateway.await_args_list])

    def test_query_and_timer_batch_returns_summary_and_one_timer_plan(self):
        self.input["message"] = "查询最近七天的专注，再启动 25 分钟计时。"
        query = tool_call("query_focus", range="7d")["tool_calls"][0]
        plan = {"action": "start_timer", "mode": "focus", "minutes": 25}
        timer = tool_call("plan_utility", **plan)["tool_calls"][0]
        history = {"items": [], "total": 0}
        summary = "近七天无专注记录。"

        async def fake_complete(_key, messages, _tools, **_kwargs):
            last = messages[-1]
            if last["role"] == "user":
                return {"tool_calls": [timer, query]}
            if last["tool_call_id"] == query["id"]:
                self.assertEqual(history, json.loads(last["content"]))
                self.assertEqual("待发送", json.loads(messages[-2]["content"])["status"])
                return {"tool_calls": [{**timer, "id": "timer_again"}]}
            self.assertEqual("待发送", json.loads(last["content"])["status"])
            return {"content": summary}

        async def fake_stream(*args, **kwargs):
            yield "message", await fake_complete(*args, **kwargs)

        for endpoint in ("stream", "run"):
            with self.subTest(endpoint=endpoint), patch("main.complete_stream", side_effect=fake_stream), \
                    patch("main.complete", side_effect=fake_complete), \
                    patch("main.gateway_data", return_value=history) as gateway:
                response = self.client.post(f"/v7/{endpoint}", json=self.input)
                result = parse_sse(response.text)[-1][1] if endpoint == "stream" else response.json()
                self.assertEqual(summary, result.get("message"), result)
                self.assertEqual(plan, result["utilityPlan"])
                gateway.assert_awaited_once()
                self.assertEqual("/focus", gateway.await_args.args[1])

    def test_batch_with_write_is_rejected_before_any_tool_runs(self):
        batch = {"tool_calls": [tool_call("query_fortune")["tool_calls"][0],
                                tool_call("draw_fortune", subject="数据结构", wish="复习")["tool_calls"][0]]}

        async def fake_stream(*args, **kwargs):
            yield "message", batch

        with patch("main.complete_stream", side_effect=fake_stream), patch("main.gateway_data") as gateway:
            response = self.client.post("/v7/stream", json=self.input)
        event, data = parse_sse(response.text)[-1]
        self.assertEqual("done", event)
        self.assertIn("未执行", data["message"])
        gateway.assert_not_called()
        with patch("main.complete", return_value=batch), patch("main.gateway_data") as gateway:
            sync = self.client.post("/v7/run", json=self.input)
        self.assertEqual(data["message"], sync.json()["message"])
        gateway.assert_not_called()

    def test_practice_paper_422_logs_the_rejected_step_without_arguments(self):
        self.input["message"] = "根据我的全部信息创建 5 套试卷，每套 20 题"
        paper = tool_call("plan_practice_papers", operations=[{
            "operation": "create", "title": "private-test-title", "timeLimitMinutes": 0,
        }])["tool_calls"][0]
        query = tool_call("query_questions")["tool_calls"][0]

        for calls, reason in (([query, paper], "incompatible_tool_batch"),
                              ([paper], "invalid_tool_arguments")):
            async def fake_stream(*args, **kwargs):
                yield "message", {"tool_calls": calls}

            with self.subTest(reason=reason), patch("main.complete_stream", side_effect=fake_stream), \
                    patch("main.gateway_data") as gateway, self.assertLogs("main", level="WARNING") as logs:
                response = self.client.post("/v7/stream", json=self.input)
                event, payload = parse_sse(response.text)[-1]
                if reason == "invalid_tool_arguments":
                    self.assertEqual("done", event)
                    self.assertIn("参数不完整", payload["processSteps"][1]["label"])
                    self.assertNotIn("paperWrites", payload)
                else:
                    self.assertEqual("done", event)
                    self.assertNotIn("paperWrites", payload)
                self.assertIn(f"step=1 reason={reason}", logs.output[0])
                self.assertIn("plan_practice_papers", logs.output[0])
                self.assertNotIn("private-test-title", logs.output[0])
                gateway.assert_not_called()

    def test_learning_creation_preview_bundles_note_maps_and_courses(self):
        self.input["message"] = "都行，创建吧"
        note = {"title": "复习清单", "body": "测试内容", "paper": "cream",
                "tags": [f"复习标签{i}" for i in range(30)]}
        maps = [{"title": f"导图{i}", "subject": "数据结构"} for i in range(5)]
        courses = [{"operation": "add_course", "course_name": f"示例课{i}",
                    "meetings": [{"day": i + 1, "start": 1, "end": 1, "weeks": [1], "room": "线上"}]} for i in range(3)]
        expected = {"notes": [note], "mind_maps": maps, "courses": courses}

        async def bundled(_key, _messages, tools, **_kwargs):
            self.assertIn("plan_learning_creation", [tool["function"]["name"] for tool in tools])
            yield "message", tool_call("plan_learning_creation", **expected)

        async def split(*_args, **_kwargs):
            calls = [tool_call("create_note", **note),
                     *[tool_call("mutate_mindmap", operation="create", **item) for item in maps],
                     tool_call("plan_schedule_changes", changes=courses)]
            batch = [reply["tool_calls"][0] for reply in calls]
            for index, item in enumerate(batch):
                item["id"] = str(index)
            yield "message", {"tool_calls": batch}

        for model in (bundled, split):
            with self.subTest(model=model.__name__), patch("main.complete_stream", side_effect=model), \
                    patch("main.gateway_data") as gateway:
                response = self.client.post("/v7/stream", json=self.input)
                event, reply = parse_sse(response.text)[-1]
                self.assertEqual("done", event, reply)
                self.assertEqual(expected, reply["learningCreation"])
                gateway.assert_not_called()

    def test_learning_creation_waits_for_queries_before_preview(self):
        note = {"title": "今日复习", "body": "完成真实记录中的做题", "paper": "cream"}

        async def fake_stream(_key, messages, _tools, **_kwargs):
            if messages[-1]["role"] == "user":
                calls = [tool_call("today_activity"), tool_call("create_note", **note)]
                yield "message", {"tool_calls": [reply["tool_calls"][0] for reply in calls]}
            else:
                self.assertEqual("today_activity", messages[-2]["tool_call_id"])
                self.assertEqual("尚未创建", json.loads(messages[-1]["content"])["status"])
                yield "message", tool_call("plan_learning_creation", notes=[note])

        with patch("main.complete_stream", side_effect=fake_stream), patch("main.gateway_data") as gateway:
            response = self.client.post("/v7/stream", json=self.input)
        event, reply = parse_sse(response.text)[-1]
        self.assertEqual("done", event, reply)
        self.assertEqual([note], reply["learningCreation"]["notes"])
        gateway.assert_not_called()

    def test_title_rename_tool_only_proposes_a_preview(self):
        self.input["message"] = "去掉刚才那篇笔记和那张导图标题前的「【测试】」"
        arguments = {"prefix": "【测试】", "note_ids": [21], "mind_map_ids": [43]}

        async def fake_stream(_key, _messages, tools, **_kwargs):
            self.assertIn("plan_title_rename", [tool["function"]["name"] for tool in tools])
            yield "message", tool_call("plan_title_rename", **arguments)

        with patch("main.complete_stream", side_effect=fake_stream), patch("main.gateway_data") as gateway:
            response = self.client.post("/v7/stream", json=self.input)
        self.assertEqual("done", parse_sse(response.text)[-1][0])
        self.assertEqual(arguments, parse_sse(response.text)[-1][1]["rename"])
        gateway.assert_not_called()

    def test_preview_note_edit_emits_done(self):
        self.input["message"] = "把笔记标题改成新标题"

        async def step1(*args, **kwargs):
            yield ("message", tool_call("read_note", id=91, fields=["body"]))

        async def step2(*args, **kwargs):
            yield ("message", tool_call("preview_note_edit", id=91, title="新标题"))

        note = {"id": 91, "title": "旧标题", "body": "内容"}
        with patch("main.complete_stream", side_effect=[step1(), step2()]), patch("main.note_data", return_value=note):
            response = self.client.post("/v4/stream", json=self.input)
        self.assertEqual(200, response.status_code)
        events = parse_sse(response.text)
        self.assertEqual("status", events[0][0])
        self.assertEqual("status", events[1][0])
        self.assertEqual("done", events[2][0])
        self.assertEqual({"id": 91, "title": "新标题"}, events[2][1]["editNote"])

    def test_practice_review_can_save_a_note_from_actual_mistakes(self):
        self.input["message"] = "分析今天做错的题并保存一篇复习笔记"
        mistake = {"id": "exam-2009-01", "chosen": "A", "answer": "B"}
        note = {"title": "错题复习", "body": "缓冲区先进先出，正确选 B。", "paper": "cream"}

        async def fake_stream(_key, messages, tools, **_kwargs):
            offered = {tool["function"]["name"] for tool in tools}
            if messages[-1]["role"] == "user":
                self.assertIn("review_practice_mistakes", offered)
                self.assertNotIn("create_note", offered)
                yield ("message", tool_call("review_practice_mistakes", period="today"))
            else:
                self.assertEqual([mistake], json.loads(messages[-1]["content"])["items"])
                self.assertIn("create_note", offered)
                yield ("message", tool_call("create_note", **note))

        with patch("main.complete_stream", side_effect=fake_stream), \
                patch("main.gateway_data", new_callable=AsyncMock, return_value={"items": [mistake]}) as gateway:
            response = self.client.post("/v7/stream", json=self.input)
        self.assertEqual(200, response.status_code)
        self.assertEqual(("/practice-mistakes", {"period": "today"}), gateway.await_args.args[1:])
        event, result = parse_sse(response.text)[-1]
        self.assertEqual("done", event)
        self.assertEqual(note["body"], result["note"]["body"])

    def test_coach_create_uses_paper_preview(self):
        self.input["message"] = "根据最近错题生成复练"
        evidence = {"subject": "操作系统", "topic": "内存管理", "attempted": 3, "missed": 2,
                    "questions": ["exam-2018-27", "exam-2021-28"]}
        for endpoint, prefix in (("stream", ""), ("run", "请")):
            self.input["message"] = prefix + "根据最近错题生成复练"
            with patch("main.gateway_data", return_value={"latest": None, "target": evidence}) as gateway:
                response = self.client.post("/v7/" + endpoint, json=self.input)
            gateway.assert_awaited_once()
            self.assertEqual({"operation": "inspect"}, gateway.await_args.args[-1])
            result = parse_sse(response.text)[-1][1] if endpoint == "stream" else response.json()
            self.assertTrue(result["paperWrites"][0]["coach"])
            self.assertEqual(evidence["questions"], result["paperWrites"][0]["questionIds"])

    def test_coach_review_uses_real_score_and_next_topic_without_creating(self):
        self.input["message"] = "复评复练结果"
        latest = {"subject": "操作系统", "topic": "内存管理", "reviewed": True,
                  "compared": 2, "correct": 2}
        target = {"subject": "计算机网络", "topic": "传输层", "attempted": 4, "missed": 1}
        with patch("main.gateway_data", return_value={"latest": latest, "target": target}) as gateway:
            response = self.client.post("/v7/run", json=self.input)
        self.assertEqual(200, response.status_code)
        gateway.assert_awaited_once()
        self.assertIn("本次正确 2/2", response.json()["message"])
        self.assertIn("传输层", response.json()["message"])

    def test_coach_create_skips_empty_sample_and_surfaces_write_failure(self):
        self.input["message"] = "根据最近错题生成复练"
        with patch("main.gateway_data", return_value={"latest": None, "target": None}) as gateway:
            response = self.client.post("/v7/stream", json=self.input)
        gateway.assert_awaited_once()
        self.assertIn("暂未找到", parse_sse(response.text)[-1][1]["message"])
        with patch("main.gateway_data", side_effect=HTTPException(502, "工具暂时不可用")):
            response = self.client.post("/v7/stream", json=self.input)
        self.assertEqual("error", parse_sse(response.text)[-1][0])

    def test_class_tool_uses_the_authenticated_gateway_in_both_v7_modes(self):
        self.input["message"] = "查看这个班级的入班申请"
        arguments = {"operation": "pending_requests", "class_id": 7}
        denied = {"error": "当前账号无权执行此操作"}
        final = {"content": denied["error"]}

        async def fake_complete(_key, messages, tools, **_kwargs):
            if messages[-1]["role"] == "user":
                self.assertIn("query_class", [item["function"]["name"] for item in tools])
                return tool_call("query_class", **arguments)
            self.assertEqual(denied, json.loads(messages[-1]["content"]))
            return final

        async def fake_stream(*args, **kwargs):
            yield "message", await fake_complete(*args, **kwargs)

        for endpoint in ("run", "stream"):
            with self.subTest(endpoint=endpoint), patch("main.complete", side_effect=fake_complete), \
                    patch("main.complete_stream", side_effect=fake_stream), \
                    patch("main.gateway_data", return_value=denied) as gateway:
                response = self.client.post(f"/v7/{endpoint}", json=self.input)
                self.assertEqual(200, response.status_code, response.text)
                result = parse_sse(response.text)[-1][1] if endpoint == "stream" else response.json()
                self.assertEqual(final["content"], result["message"])
                access, path, request = gateway.await_args.args
                gateway.assert_awaited_once()
                self.assertEqual(self.input["noteAccess"]["token"], access.token)
                self.assertEqual(("/classes", arguments), (path, request))

    def test_learning_queries_share_the_authorized_gateway(self):
        calls = [
            ("query_questions", "/questions", {"operation": "list", "scope": "custom", "page": 2}),
            ("query_practice", "/practice", {"operation": "wrongbook", "favorites_only": True}),
            ("query_notes", "/note-list", {"scope": "deleted", "tag": "复习"}),
            ("query_learning_stats", "/stats", {"operation": "heatmap", "days": 7}),
        ]
        batch = {"tool_calls": [tool_call(name, **args)["tool_calls"][0] for name, _, args in calls]}

        async def fake_complete(_key, messages, tools, **_kwargs):
            if messages[-1]["role"] == "user":
                names = {item["function"]["name"] for item in tools}
                self.assertTrue(all(name in names for name, _, _ in calls))
                return batch
            return {"content": "查询完成"}

        async def fake_stream(*args, **kwargs):
            yield "message", await fake_complete(*args, **kwargs)

        for endpoint in ("run", "stream"):
            with self.subTest(endpoint=endpoint), patch("main.complete", side_effect=fake_complete), \
                    patch("main.complete_stream", side_effect=fake_stream), \
                    patch("main.gateway_data", return_value={"items": []}) as gateway:
                response = self.client.post(f"/v7/{endpoint}", json=self.input)
                self.assertEqual(200, response.status_code, response.text)
                result = parse_sse(response.text)[-1][1] if endpoint == "stream" else response.json()
                self.assertEqual("查询完成", result["message"])
                self.assertCountEqual([(path, args) for _, path, args in calls],
                                      [(call.args[1], call.args[2]) for call in gateway.await_args_list])
                self.assertTrue(all(call.args[0].token == self.input["noteAccess"]["token"] for call in gateway.await_args_list))

    def test_preview_and_incomplete_focus_never_execute(self):
        for task, call in [
            ("只预览启动专注25分钟的操作，先别执行", tool_call("plan_utility", action="start_timer", minutes=25)),
            ("补记前天25分钟专注", tool_call("mutate_focus", planned_minutes=25, actual_seconds=1500)),
            ("补记前天25分钟专注", tool_call("mutate_focus", started_at="2026-12-13T15:00:00Z", planned_minutes=25, actual_seconds=1500)),
        ]:
            for path in ("/v7/run", "/v7/stream"):
                async def stream(*args, **kwargs):
                    yield "message", call
                with patch("main.complete", return_value=call), patch("main.complete_stream", side_effect=stream), \
                        patch("main.gateway_data", new_callable=AsyncMock) as gateway:
                    response = self.client.post(path, json={**self.input, "message": task})
                result = parse_sse(response.text)[-1][1] if path.endswith("stream") else response.json()
                self.assertIn("未", result["message"])
                self.assertNotIn("utilityPlan", result)
                gateway.assert_not_awaited()

    def test_reject_mixed_paper_request(self):
        create = {"operation": "create", "title": "计网复练", "questionIds": ["exam-2009-38"], "timeLimitMinutes": 25}
        edit = {"operation": "edit", "key": "mine-7", "timeLimitMinutes": None}
        call = tool_call("plan_practice_papers", operations=[create, edit])

        async def fake_stream(*_args, **_kwargs):
            yield "message", call

        for endpoint in ("run", "stream"):
            with self.subTest(endpoint=endpoint), patch("main.complete", return_value=call), \
                    patch("main.complete_stream", side_effect=fake_stream), patch("main.gateway_data", new_callable=AsyncMock) as gateway:
                response = self.client.post(f"/v7/{endpoint}", json=self.input)
                self.assertEqual(200, response.status_code, response.text)
                result = parse_sse(response.text)[-1][1] if endpoint == "stream" else response.json()
                self.assertNotIn("paperWrites", result)
                gateway.assert_not_awaited()

    def test_incomplete_practice_papers_are_repaired_before_submitting_a_batch(self):
        self.input["message"] = "创建 5 套试卷，每套 20 题"
        ids = [f"exam-2009-{number:02d}" for number in range(1, 21)]
        ready = [{"operation": "create", "title": f"练习卷 {i}", "questionIds": ids} for i in range(1, 6)]
        incomplete = [
            {"operation": "create", "title": "练习卷 1"},
            {"operation": "create", "title": "练习卷 2", "questionIds": []},
            {**ready[2], "questionIds": ids[:15], "randomCount": 20},
            {**ready[3], "questionIds": [ids[0]] * 20},
            ready[4],
        ]
        first = tool_call("plan_practice_papers", operations=incomplete)
        repaired = tool_call("plan_practice_papers", operations=ready)

        def model_reply(_key, messages, *_args, **_kwargs):
            if messages[-1]["role"] != "tool":
                return first
            issues = json.loads(messages[-1]["content"])["items"]
            self.assertEqual([(1, "missing_question_ids", 0), (2, "missing_question_ids", 0),
                              (3, "insufficient_candidates", 15), (4, "duplicate_question_ids", 20)],
                             [(item["item"], item["reason"], item["candidateCount"]) for item in issues])
            return repaired

        async def fake_stream(*args, **kwargs):
            yield "message", model_reply(*args, **kwargs)

        for endpoint in ("run", "stream"):
            with self.subTest(endpoint=endpoint), patch("main.complete", side_effect=model_reply), \
                    patch("main.complete_stream", side_effect=fake_stream), self.assertLogs("main") as logs:
                response = self.client.post(f"/v7/{endpoint}", json=self.input)
                self.assertEqual(200, response.status_code)
                result = parse_sse(response.text)[-1][1] if endpoint == "stream" else response.json()
                self.assertEqual(ready, result["paperWrites"])
                self.assertIn("reason=insufficient_candidates candidate_count=15 random_count=20", logs.output[2])

    def test_expired_login_does_not_report_fortune_or_focus_writes(self):
        denied = {"error": "登录状态已失效，请重新登录"}
        for call in (tool_call("draw_fortune", subject="学习", wish="进步"),
                     tool_call("mutate_focus", planned_minutes=25, actual_seconds=1500, started_at="2026-01-01T10:00:00Z")):
            with patch("main.complete", side_effect=[call, {"content": denied["error"]}]), \
                    patch("main.gateway_data", return_value=denied):
                response = self.client.post("/v7/run", json=self.input)
            self.assertEqual(200, response.status_code, response.text)
            self.assertNotIn("fortuneMutated", response.json())
            self.assertNotIn("focusMutated", response.json())

    def test_schedule_query_and_preview_v7(self):
        self.input["message"] = "添加编译原理，把计网老师改成王老师"
        changes = [
            {"operation": "add_course", "course_name": "编译原理",
             "meetings": [{"day": 2, "start": 1, "end": 2, "weeks": [1, 2], "room": "D101"}]},
            {"operation": "update_course", "course_id": "c1", "teacher": "王老师"},
        ]
        calls = [
            tool_call("query_schedule", operation="overview"),
            tool_call("plan_schedule_changes", changes=changes),
        ]

        async def fake_gateway(access, path, payload):
            self.assertEqual(path, "/schedule")
            self.assertEqual(payload["operation"], "overview")
            return {"revision": 1, "active": "t1", "tables": [{"id": "t1", "name": "大三上"}]}

        with patch("main.complete", side_effect=calls), patch("main.gateway_data", side_effect=fake_gateway) as gateway:
            response = self.client.post("/v7/run", json=self.input)
        self.assertEqual(200, response.status_code, response.text)
        data = response.json()
        self.assertEqual(changes, data["scheduleChanges"])
        self.assertNotIn("scheduleMutated", data)
        gateway.assert_awaited_once()

    def test_schedule_plan_validation_and_actions(self):
        for args in [
            {"action": "delete_course", "course_ids": ["course-1"]},
            {"action": "delete_table", "table_name": "大三上"},
            {"action": "edit_periods", "periods": [{"start": "08:00", "end": "08:45"}]},
            {"action": "export", "format": "ics"},
            {"action": "import"},
        ]:
            async def step1(*_args, a=args, **_kwargs):
                yield ("message", tool_call("plan_schedule", **a))

            with patch("main.complete_stream", side_effect=step1):
                events = parse_sse(self.client.post("/v7/stream", json=self.input).text)
            self.assertEqual("status", events[0][0])
            self.assertEqual("done", events[1][0])
            if args["action"] in ("export", "import"):
                self.assertEqual(args["action"], events[1][1]["schedulePlan"]["action"])
            else:
                self.assertEqual(args["action"], events[1][1]["scheduleChanges"][0]["operation"])

        for bad in [
            {"action": "edit_periods", "periods": [{"start": "09:00", "end": "08:00"}]},
            {"action": "export"},
        ]:
            with patch("main.complete", new_callable=AsyncMock, return_value=tool_call("plan_schedule", **bad)):
                self.assertEqual(422, self.client.post("/v7/run", json=self.input).status_code)

    def test_calendar_query_combines_gateway_and_lunar(self):
        self.input["message"] = "2026-10-01 有什么安排和黄历？"
        captured = {}

        async def fake_stream(_key, messages, _tools, **_kwargs):
            if len(messages) == 2:
                yield ("message", tool_call("query_calendar", date="2026-10-01", include_almanac=True, page=2))
                return
            captured["tool_msg"] = json.loads(messages[-1]["content"])
            yield ("delta", "10月1日是国庆节，无课程。")
            yield ("message", {"content": "10月1日是国庆节，无课程。"})

        async def fake_gateway(access, path, payload):
            self.assertEqual(path, "/calendar")
            self.assertEqual(payload, {"date": "2026-10-01", "page": 2})
            return {
                "notesHasMore": True, "notesPageCount": 3,
                "from": "2026-10-01",
                "to": "2026-10-01",
                "tableId": "t1",
                "tableName": "大三上",
                "courses": [],
                "notes": [{"id": 5, "title": "假期计划", "date": "2026-10-01"}],
            }

        with patch("main.complete_stream", side_effect=fake_stream), patch("main.gateway_data", side_effect=fake_gateway):
            events = parse_sse(self.client.post("/v7/stream", json=self.input).text)
        self.assertEqual("done", events[-1][0])
        self.assertTrue(captured["tool_msg"]["notesHasMore"])
        lunar = captured["tool_msg"]["lunar"][0]
        self.assertEqual("2026-10-01", lunar["date"])
        self.assertIn("国庆节", lunar["festivals"])
        self.assertEqual("休", lunar["holiday"]["status"])
        self.assertIn("yi", lunar["almanac"])

    def test_calendar_counts_distinct_notes_across_pages(self):
        calls = [tool_call("query_calendar", date="2026-10-01", page=page) for page in (1, 2, 2)]

        async def gateway(access, path, payload):
            page = payload["page"]
            ids = (3, 2) if page == 1 else (2, 1)
            return {"from": payload["date"], "to": payload["date"], "notes": [{"id": i} for i in ids],
                    "notesHasMore": page == 1, "notesPageCount": 2}

        async def reply(key, messages, tools, **kwargs):
            if calls:
                return calls.pop(0)
            reads = [json.loads(m["content"])["notesRead"] for m in messages if m["role"] == "tool"]
            self.assertEqual(reads, [2, 3])
            return {"content": "已汇总"}

        with patch("main.gateway_data", side_effect=gateway) as lookup, patch("main.complete", side_effect=reply):
            self.assertEqual(self.client.post("/v7/run", json=self.input).json()["message"], "已汇总")
        self.assertEqual(2, lookup.await_count)

    def test_calendar_almanac_switch_keeps_notes(self):
        for flags in ((False, True, True), (True, False, True)):
            calls = [tool_call("query_calendar", **{"from": "2026-10-01", "to": "2026-10-02",
                                                   "include_almanac": flag, "page": page})
                     for flag, page in zip(flags, (1, 2, 2))]

            async def gateway(access, path, payload):
                ids = range(100) if payload["page"] == 1 else [100]
                return {"from": payload["from"], "to": payload["to"], "courses": [],
                        "notes": [{"id": i} for i in ids], "notesHasMore": payload["page"] == 1, "notesPageCount": 2}

            async def reply(key, messages, tools, **kwargs):
                if calls:
                    return calls.pop(0)
                data = [json.loads(m["content"]) for m in messages if m["role"] == "tool"]
                self.assertEqual([d["notesRead"] for d in data], [100, 101, 101] if flags[0] else [100, 101])
                self.assertEqual(["courses" in d for d in data], [True, False, False] if flags[0] else [True, False])
                self.assertEqual(["lunar" in d for d in data], [True, False, False] if flags[0] else [True, True])
                return {"content": "已汇总"}

            with patch("main.gateway_data", side_effect=gateway), patch("main.complete", side_effect=reply):
                self.assertEqual(self.client.post("/v7/run", json=self.input).json()["message"], "已汇总")

    def test_calendar_missing_pages(self):
        for stream in (False, True):
            for order in ((1, 3), (3, 1, 2), (1, 4, 3, 2)):
                calls = [tool_call("query_calendar", date="2026-10-01", page=p) for p in order]
                results = []

                async def gateway(access, path, payload):
                    page = payload["page"]
                    ids = range((page - 1) * 100, min(page * 100, 201))
                    return {"from": payload["date"], "to": payload["date"], "notesPageCount": 3,
                            "notes": [{"id": i} for i in ids], "notesHasMore": page < 3}

                async def reply(key, messages, tools, **kwargs):
                    if calls:
                        return calls.pop(0)
                    results.extend(json.loads(m["content"]) for m in messages if m["role"] == "tool")
                    return {"content": "日历汇总"}

                async def streamed(*args, **kwargs):
                    yield "message", await reply(*args, **kwargs)

                with patch("main.gateway_data", side_effect=gateway), patch("main.complete", side_effect=reply), patch("main.complete_stream", side_effect=streamed):
                    if stream:
                        result = parse_sse(self.client.post("/v7/stream", json=self.input).text)[-1][1]
                    else:
                        result = self.client.post("/v7/run", json=self.input).json()
                complete = 2 in order
                self.assertEqual(results[-1]["notesRead"], 201 if complete else 101)
                self.assertEqual(results[-1].get("notesComplete"), complete)
                self.assertEqual(results[-1].get("notesNextPage"), None if complete else 2)
                self.assertEqual("第 2 页" in result["message"], not complete)

    def test_calendar_final_round(self):
        for pages, mixed in [(11, False), (12, False), (12, True)]:
            for stream in (False, True):
                span = {"from": "2026-10-01", "to": "2026-10-31"}
                calls = [tool_call("query_calendar", **span, page=p) for p in range(1, pages + 1)]
                if mixed:
                    calls.insert(0, tool_call("query_calendar", date="2026-10-02"))

                async def gateway(access, path, payload):
                    dates = {"from": payload["date"], "to": payload["date"]} if "date" in payload else span
                    p = payload.get("page", 1)
                    more = dates == span and p < pages
                    notes = [{"id": (p - 1) * 100 + i + 1} for i in range(100 if more else 1)]
                    return {**dates, "page": p, "courses": [], "notes": notes, "notesHasMore": more, "notesPageCount": pages if dates == span else 1}

                async def reply(key, messages, tools, **kwargs):
                    if calls and tools:
                        return calls.pop(0)
                    self.assertTrue(tools)
                    results = [json.loads(m["content"]) for m in messages if m["role"] == "tool"]
                    self.assertIn("lunar", results[int(mixed)])
                    self.assertNotIn("lunar", results[-1])
                    self.assertNotIn("courses", results[-1])
                    self.assertEqual(results[-1]["notesRead"], (pages - 1) * 100 + 1)
                    self.assertFalse(results[-1]["notesHasMore"])
                    return {"content": "已汇总"}

                async def streamed(*args, **kwargs):
                    yield "message", await reply(*args, **kwargs)

                with patch("main.gateway_data", side_effect=gateway), patch("main.complete", side_effect=reply), \
                        patch("main.complete_stream", side_effect=streamed):
                    if stream:
                        events = parse_sse(self.client.post("/v7/stream", json=self.input).text)
                        self.assertEqual(events[-1][0], "done")
                        result = events[-1][1]
                    else:
                        result = self.client.post("/v7/run", json=self.input).json()
                    self.assertEqual(result["message"], "已汇总")

    def test_mindmap_query_creation_preview_and_plan(self):
        self.input["message"] = "新建一张《操作系统复盘》导图并加一个进程管理分支"
        calls = [
            tool_call("query_mindmap", operation="list", scope="mine"),
            tool_call(
                "mutate_mindmap",
                operation="create",
                title="操作系统复盘",
                subject="操作系统",
                branches=[{"topic": "进程管理", "children": [{"topic": "调度算法"}]}],
            ),
        ]

        async def fake_gateway(access, path, payload):
            self.assertEqual(path, "/mindmaps")
            self.assertEqual(payload["operation"], "list")
            return {"items": []}

        with patch("main.complete", side_effect=calls), patch("main.gateway_data", side_effect=fake_gateway):
            response = self.client.post("/v7/run", json=self.input)
        self.assertEqual(200, response.status_code, response.text)
        data = response.json()
        self.assertNotIn("mindMapMutated", data)
        proposed = data["learningCreation"]["mind_maps"][0]
        self.assertEqual(proposed["title"], "操作系统复盘")
        self.assertEqual(proposed["branches"][0]["children"][0]["topic"], "调度算法")

        for args in [
            {"action": "delete_map", "id": 15},
            {"action": "delete_nodes", "id": 15, "query": "调度"},
            {"action": "export", "id": 15, "format": "md"},
        ]:
            async def step1(*_args, a=args, **_kwargs):
                yield ("message", tool_call("plan_mindmap", **a))

            with patch("main.complete_stream", side_effect=step1):
                events = parse_sse(self.client.post("/v7/stream", json=self.input).text)
            self.assertEqual("status", events[0][0])
            self.assertEqual("done", events[1][0])
            self.assertEqual(args["action"], events[1][1]["mindMapPlan"]["action"])

        for bad in [{"action": "delete_map"}, {"action": "export", "id": 15}]:
            with patch("main.complete", new_callable=AsyncMock, return_value=tool_call("plan_mindmap", **bad)):
                self.assertEqual(422, self.client.post("/v7/run", json=self.input).status_code)

    def test_short_focus_does_not_default_to_completed(self):
        args = MutateFocusArgs(planned_minutes=25, actual_seconds=90)
        self.assertIsNone(args.status)

    def test_fortune_and_focus_tools_and_utility_plan(self):
        self.input["message"] = "帮我抽一签考研，再补记2026年1月1日18点开始的25分钟高数专注"
        calls = [
            tool_call("query_fortune", level="上上签"),
            tool_call("draw_fortune", subject="考研", wish="顺利上岸"),
            tool_call("query_focus", range="7d"),
            tool_call("mutate_focus", label="高数刷题", planned_minutes=25, actual_seconds=1500, status="completed", started_at="2026-01-01T10:00:00Z"),
            {"content": "已为你抽签并补记 25 分钟高数专注。"},
        ]

        async def fake_gateway(access, path, payload):
            if path == "/fortune":
                if payload["action"] == "list":
                    return {"items": [], "total": 0, "totalAll": 0}
                return {"draw": {"id": 12, "level": "上上签", "title": "鹏程万里"}, "totalAll": 1}
            if path == "/focus":
                if payload["action"] == "list":
                    return {"items": [], "total": 0, "stats": {"weekSeconds": 0}}
                return {"session": {"id": 22, "label": "高数刷题", "actualSeconds": 1500}}
            raise AssertionError(f"unexpected path {path}")

        with patch("main.complete", side_effect=calls), patch("main.gateway_data", side_effect=fake_gateway):
            response = self.client.post("/v7/run", json=self.input)
        self.assertEqual(200, response.status_code, response.text)
        data = response.json()
        self.assertTrue(data["fortuneMutated"])
        self.assertTrue(data["focusMutated"])
        self.assertIn("抽签", data["message"])

        for args in [
            {"action": "start_timer", "mode": "focus", "minutes": 25, "label": "英语阅读"},
            {"action": "pause_timer"},
            {"action": "resume_timer"},
            {"action": "end_timer"},
            {"action": "delete_fortune", "id": 12},
            {"action": "delete_focus", "keyword": "高数"},
        ]:
            async def step1(*_args, a=args, **_kwargs):
                yield ("message", tool_call("plan_utility", **a))

            with patch("main.complete_stream", side_effect=step1):
                events = parse_sse(self.client.post("/v7/stream", json=self.input).text)
            self.assertEqual("status", events[0][0])
            self.assertEqual("done", events[1][0])
            self.assertEqual(args["action"], events[1][1]["utilityPlan"]["action"])

        for bad in [{"action": "delete_fortune"}, {"action": "delete_focus"}]:
            with patch("main.complete", new_callable=AsyncMock, return_value=tool_call("plan_utility", **bad)):
                self.assertEqual(422, self.client.post("/v7/run", json=self.input).status_code)

    def test_stream_extracts_chunked_title_tag_and_strips_deltas(self):
        async def step1(*_args, **_kwargs):
            for chunk in ["[[TI", "TLE: 《栈与队列", "区别》。]]\n", "栈是后进先出，", "队列是先进先出。"]:
                yield ("delta", chunk)
            yield ("message", {"role": "assistant", "content": "[[TITLE: 《栈与队列区别》。]]\n栈是后进先出，队列是先进先出。"})

        payload = {**self.input, "needTitle": True}
        with patch("main.complete_stream", side_effect=step1):
            events = parse_sse(self.client.post("/v7/stream", json=payload).text)
        deltas = "".join(data["content"] for name, data in events if name == "delta")
        done = [data for name, data in events if name == "done"][-1]
        self.assertEqual("栈是后进先出，队列是先进先出。", deltas)
        self.assertEqual("栈与队列区别", done["title"])
        self.assertEqual("栈是后进先出，队列是先进先出。", done["message"])

    def test_stream_without_title_tag_falls_back_cleanly(self):
        async def step1(*_args, **_kwargs):
            for chunk in ["栈是后进先出，", "队列是先进先出。"]:
                yield ("delta", chunk)
            yield ("message", {"role": "assistant", "content": "栈是后进先出，队列是先进先出。"})

        payload = {**self.input, "needTitle": True}
        with (
            patch("main.complete_stream", side_effect=step1),
            patch("main.complete", new_callable=AsyncMock, side_effect=RuntimeError("title failed")),
        ):
            events = parse_sse(self.client.post("/v7/stream", json=payload).text)
        deltas = "".join(data["content"] for name, data in events if name == "delta")
        done = [data for name, data in events if name == "done"][-1]
        self.assertEqual("栈是后进先出，队列是先进先出。", deltas)
        self.assertNotIn("title", done)

    def test_stream_generates_fallback_title_when_tag_missing(self):
        async def step1(*_args, **_kwargs):
            for chunk in ["栈是后进先出，", "队列是先进先出。"]:
                yield ("delta", chunk)
            yield ("message", {"role": "assistant", "content": "栈是后进先出，队列是先进先出。"})

        payload = {**self.input, "needTitle": True, "message": "请详细对比一下栈和队列的底层实现与适用场景"}
        with (
            patch("main.complete_stream", side_effect=step1),
            patch("main.complete", new_callable=AsyncMock, return_value={"role": "assistant", "content": "《栈与队列对比》。"}) as mock_complete,
        ):
            events = parse_sse(self.client.post("/v7/stream", json=payload).text)
        done = [data for name, data in events if name == "done"][-1]
        self.assertEqual("栈与队列对比", done["title"])
        self.assertEqual("栈是后进先出，队列是先进先出。", done["message"])
        mock_complete.assert_awaited_once()
        self.assertEqual([], mock_complete.await_args.args[2])

    def test_stream_terminal_tool_generates_fallback_title(self):
        async def step1(*_args, **_kwargs):
            yield ("message", tool_call("today_activity"))

        async def step2(*_args, **_kwargs):
            yield ("message", tool_call("create_note", title="今日复盘", body="复习了树和图", paper="mint"))

        payload = {**self.input, "needTitle": True, "message": "帮我把今天的复习情况整理成一篇浅绿色笔记"}
        with (
            patch("main.complete_stream", side_effect=[step1(), step2()]),
            patch("main.note_data", new_callable=AsyncMock, return_value={"date": "2026-12-20", "practiceCount": 3}),
            patch("main.complete", new_callable=AsyncMock, return_value={"role": "assistant", "content": "生成今日复盘笔记"}),
        ):
            events = parse_sse(self.client.post("/v7/stream", json=payload).text)
        done = [data for name, data in events if name == "done"][-1]
        self.assertEqual("生成今日复盘笔记", done["title"])
        self.assertEqual("今日复盘", done["note"]["title"])

    def test_stream_resets_title_parser_across_tool_steps(self):
        async def step1(*_args, **_kwargs):
            yield ("delta", "我先查一下记录。")
            yield ("message", {"role": "assistant", "content": "我先查一下记录。", "tool_calls": tool_call("today_activity")["tool_calls"]})

        async def step2(*_args, **_kwargs):
            for chunk in ["[[TITLE: ", "今日学习总结]]\n", "今天完成了 3 道题。"]:
                yield ("delta", chunk)
            yield ("message", {"role": "assistant", "content": "[[TITLE: 今日学习总结]]\n今天完成了 3 道题。"})

        payload = {**self.input, "needTitle": True, "message": "总结一下我今天的学习"}
        with (
            patch("main.complete_stream", side_effect=[step1(), step2()]),
            patch("main.note_data", new_callable=AsyncMock, return_value={"date": "2026-12-20", "practiceCount": 3}),
        ):
            events = parse_sse(self.client.post("/v7/stream", json=payload).text)
        deltas = "".join(data["content"] for name, data in events if name == "delta")
        done = [data for name, data in events if name == "done"][-1]
        self.assertEqual("今天完成了 3 道题。", deltas)
        self.assertNotIn("[[TITLE", deltas)
        self.assertEqual("今日学习总结", done["title"])
        self.assertEqual("今天完成了 3 道题。", done["message"])

    def test_stream_clears_live_preamble_before_tool_status(self):
        async def stream(*args, **kwargs):
            if any(m["role"] == "tool" for m in args[1]):
                yield "delta", "今天完成了"
                yield "delta", "三道题。"
                yield "message", {"content": "今天完成了三道题。"}
            else:
                yield "delta", "我先"
                yield "delta", "查一下记录。"
                yield "message", tool_call("today_activity")

        with patch("main.complete_stream", stream), patch("main.note_data", return_value={"practiceCount": 3}):
            events = parse_sse(self.client.post("/v7/stream", json={**self.input, "message": "总结一下我今天的学习"}).text)
        reset = events.index(("delta", {"reset": True}))
        self.assertEqual("status", events[reset + 1][0])
        self.assertEqual("今天完成了三道题。", "".join(e["content"] for k, e in events[reset+1:] if k == "delta"))

    def test_stream_records_interleaved_process_steps(self):
        async def step1(*_args, **_kwargs):
            yield ("reasoning", "先查询今天的学习记录。")
            yield ("message", tool_call("today_activity"))

        async def step2(*_args, **_kwargs):
            yield ("reasoning", "再根据结果写总结。")
            yield ("delta", "今天完成了 3 道题。")
            yield ("message", {"role": "assistant", "content": "今天完成了 3 道题。"})

        payload = {**self.input, "deepThinking": True, "message": "总结今天"}
        with (
            patch("main.complete_stream", side_effect=[step1(), step2()]),
            patch("main.note_data", new_callable=AsyncMock, return_value={"date": "2026-12-20", "practiceCount": 3}),
        ):
            events = parse_sse(self.client.post("/v7/stream", json=payload).text)
        done = [data for name, data in events if name == "done"][-1]
        steps = done["processSteps"]
        self.assertEqual(["reasoning", "tool", "reasoning"], [s["kind"] for s in steps])
        self.assertEqual("today_activity", steps[1]["tool"])
        self.assertEqual("先查询今天的学习记录。", steps[0]["thinking"])
        self.assertEqual("再根据结果写总结。", steps[2]["thinking"])
        self.assertEqual(steps[0]["durationMs"] + steps[2]["durationMs"], done["reasoningMs"])
        self.assertEqual([steps[0]["durationMs"], steps[2]["durationMs"]],
                         [d["durationMs"] for k, d in events if k == "reasoning_end"])

    def test_file_reference_and_ten_image_limit(self):
        one_px_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="
        ok_payload = {
            **self.input,
            "references": [{"kind": "file", "id": "a"*32, "title": "notes.md", "chars": 7, "status": "ready"}],
            "images": [{"name": f"{i}.png", "dataUrl": one_px_png} for i in range(10)],
        }
        async def step1(*_args, **_kwargs):
            yield ("delta", "收到")
            yield ("message", {"role": "assistant", "content": "收到"})

        with patch("main.complete_stream", side_effect=step1):
            res_ok = self.client.post("/v7/stream", json=ok_payload)
        self.assertEqual(200, res_ok.status_code)

        too_many_images = {
            **self.input,
            "images": [{"name": f"{i}.png", "dataUrl": one_px_png} for i in range(11)],
        }
        self.assertEqual(422, self.client.post("/v7/stream", json=too_many_images).status_code)

    def test_run_extracts_title_tag(self):
        payload = {**self.input, "needTitle": True}
        reply = {"role": "assistant", "content": "[[TITLE: 二叉树遍历总结]]\n前序、中序、后序。"}
        with patch("main.complete", new_callable=AsyncMock, return_value=reply):
            res = self.client.post("/v7/run", json=payload)
        self.assertEqual(200, res.status_code)
        data = res.json()
        self.assertEqual("二叉树遍历总结", data["title"])
        self.assertEqual("前序、中序、后序。", data["message"])

    def test_message_length_limit_is_50000(self):
        async def step1(*_args, **_kwargs):
            yield ("delta", "收到")
            yield ("message", {"role": "assistant", "content": "收到"})

        payload_ok = {**self.input, "message": "字😀" * 25000}
        with patch("main.complete_stream", side_effect=step1):
            res_ok = self.client.post("/v7/stream", json=payload_ok)
        self.assertEqual(200, res_ok.status_code)

        payload_too_long = {**self.input, "message": "字😀" * 25000 + "字"}
        res_bad = self.client.post("/v7/stream", json=payload_too_long)
        self.assertEqual(422, res_bad.status_code)

    def test_model_configuration_required(self):
        for field in ("model", "baseUrl"):
            payload = {name: value for name, value in self.input.items() if name != field}
            for endpoint in ("run", "stream"):
                with self.subTest(field=field, endpoint=endpoint):
                    response = self.client.post(f"/v7/{endpoint}", json=payload)
                    self.assertEqual(422, response.status_code)

    def test_model_passthrough_in_stream(self):
        captured: dict = {}

        async def step1(*_args, **kwargs):
            captured["model"] = kwargs.get("model")
            yield ("delta", "ok")
            yield ("message", {"role": "assistant", "content": "ok"})

        payload = {**self.input, "model": "deepseek-chat"}
        with patch("main.complete_stream", side_effect=step1):
            res = self.client.post("/v7/stream", json=payload)
        self.assertEqual(200, res.status_code)
        self.assertEqual("deepseek-chat", captured.get("model"))

    def test_deep_thinking_keeps_provider_text_separate_from_answer(self):
        captured: dict = {}

        async def step1(*_args, **kwargs):
            captured["deep_thinking"] = kwargs.get("deep_thinking")
            yield ("reasoning", "先分析栈和队列")
            yield ("reasoning", "的定义。")
            yield ("delta", "栈是后进先出。")
            yield ("message", {"role": "assistant", "content": "栈是后进先出。"})

        payload = {**self.input, "deepThinking": True}
        with patch("main.complete_stream", side_effect=step1):
            events = parse_sse(self.client.post("/v7/stream", json=payload).text)
        self.assertTrue(captured.get("deep_thinking"))
        reasoning = "".join(data["content"] for name, data in events if name == "reasoning")
        done = [data for name, data in events if name == "done"][-1]
        self.assertEqual("先分析栈和队列的定义。", reasoning)
        self.assertEqual(reasoning, done["processSteps"][0]["thinking"])
        self.assertNotIn(reasoning, done["message"])
        self.assertNotIn("reasoning", done)

    def test_v7_tool_steps_and_suggestions_and_references(self):
        captured_messages: list = []
        calls = 0

        async def fake_stream(_key, messages, *_args, **_kwargs):
            nonlocal calls
            calls += 1
            if calls == 1:
                captured_messages.extend(messages)
                yield ("message", tool_call("today_activity"))
            else:
                for chunk in ["今天做了 3 题。\n", "[[SUGGESTIONS: 查看今日", "错题 | 生成复习笔记 | 对比昨日进度]]"]:
                    yield ("delta", chunk)
                yield ("message", {
                    "role": "assistant",
                    "content": "今天做了 3 题。\n[[SUGGESTIONS: 查看今日错题 | 生成复习笔记 | 对比昨日进度]]",
                })

        payload = {
            **self.input,
            "references": [{"kind": "note", "id": "12", "title": "数据结构笔记", "content": "栈与队列要点"}],
        }
        with patch("main.complete_stream", side_effect=fake_stream):
            events = parse_sse(self.client.post("/v7/stream", json=payload).text)
        deltas = "".join(data["content"] for name, data in events if name == "delta")
        done = [data for name, data in events if name == "done"][-1]
        self.assertEqual("今天做了 3 题。", deltas.strip())
        self.assertEqual("今天做了 3 题。", done["message"])
        self.assertEqual(["查看今日错题", "生成复习笔记", "对比昨日进度"], done["suggestions"])
        self.assertEqual(1, len(done["toolSteps"]))
        self.assertEqual("today_activity", done["toolSteps"][0]["tool"])
        self.assertTrue(any("数据结构笔记" in m.get("content", "") for m in captured_messages if m.get("role") == "user"))

    def test_multimodal_images_build_vision_message(self):
        captured: dict = {}

        async def step1(_key, messages, *_args, **kwargs):
            captured["messages"] = messages
            captured["has_images"] = kwargs.get("has_images")
            yield ("delta", "这是题图解析。")
            yield ("message", {"role": "assistant", "content": "这是题图解析。"})

        tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
        payload = {
            **self.input,
            "message": "帮我解析这道题",
            "images": [{"name": "question.png", "dataUrl": tiny_png}],
        }
        with patch("main.complete_stream", side_effect=step1):
            events = parse_sse(self.client.post("/v7/stream", json=payload).text)
        done = [data for name, data in events if name == "done"][-1]
        self.assertEqual("这是题图解析。", done["message"])
        self.assertTrue(captured.get("has_images"))
        last_user = captured["messages"][-1]
        self.assertEqual("user", last_user["role"])
        self.assertIsInstance(last_user["content"], list)
        self.assertEqual("text", last_user["content"][0]["type"])
        self.assertEqual("image_url", last_user["content"][1]["type"])
        self.assertEqual(tiny_png, last_user["content"][1]["image_url"]["url"])

    def test_follow_up_keeps_images_on_their_original_turn_for_vision_models(self):
        captured = []

        async def fake_stream(_key, messages, *_args, **_kwargs):
            captured.extend(messages)
            yield "message", {"role": "assistant", "content": "回答"}

        image = "data:image/png;base64,aW1hZ2U="
        for supports_vision in (True, False):
            with self.subTest(supports_vision=supports_vision):
                captured.clear()
                payload = {
                    **self.input,
                    "message": "上一张图的右下角是什么？",
                    "supportsVision": supports_vision,
                    "history": [
                        {"role": "user", "content": "看看这张图", "images": [{"dataUrl": image}]},
                        {"role": "assistant", "content": "我看到了图片"},
                    ],
                }
                with patch("main.complete_stream", side_effect=fake_stream):
                    response = self.client.post("/v7/stream", json=payload)
                self.assertEqual(200, response.status_code)
                self.assertEqual({"role": "user", "content": payload["message"]}, captured[-1])
                expected = [
                    {"type": "text", "text": "看看这张图"},
                    {"type": "image_url", "image_url": {"url": image}},
                ] if supports_vision else "看看这张图"
                self.assertEqual({"role": "user", "content": expected}, captured[-3])

    def test_context_switch_and_separate_review_budget(self):
        ref = {"kind": "mistake", "id": "q2", "title": "新题", "content": "本题公共材料"}
        task = {**self.input, "message": "详细解析这道新题", "references": [ref, ref],
                "memory": "私人记忆", "summary": "旧题摘要", "contextWindow": 4096, "maxOutputTokens": 1024,
                "history": [{"role": "user", "content": "旧题干"}, {"role": "assistant", "content": "旧答案" * 4000}]}
        for path in ("/v7/run", "/v7/stream"):
            for size in (1, 4000):
                requests = []

                async def reply(key, messages, tools, **kwargs):
                    requests.append(messages)
                    if len(requests) == 1:
                        return {"content": "新解答" * size}
                    return {"content": '{"verdict":"通过","issues":[]}'}

                async def stream(*args, **kwargs):
                    yield "message", await reply(*args, **kwargs)

                with patch("main.complete", side_effect=reply), patch("main.complete_stream", side_effect=stream):
                    response = self.client.post(path, json=task)
                self.assertEqual(200, response.status_code)
                self.assertEqual(2 if size == 1 else 1, len(requests))
                for messages in requests:
                    self.assertNotIn("旧", str(messages))
                    self.assertEqual(messages is requests[0], "私人记忆" in str(messages))
                    self.assertEqual(1, str(messages).count("本题公共材料"))
                self.assertEqual(size > 1, "审查窗口" in response.text)
            with patch("main.complete") as model, patch("main.complete_stream") as stream:
                response = self.client.post(path, json={**task, "references": [{**ref, "content": "长" * 9000}]})
            self.assertIn("上下文窗口", response.text)
            model.assert_not_called()
            stream.assert_not_called()

    def test_relevant_history_is_selected_as_complete_turns(self):
        history = []
        for subject in ("无关内容", "TCP窗口", "TCP窗口", "较近话题", "最新话题"):
            history.extend([{"role": "user", "content": subject}, {"role": "assistant", "content": subject + "回答"}])
        with patch("main.complete", return_value={"content": "解释"}) as model:
            response = self.client.post("/v7/run", json={**self.input, "message": "继续解释TCP窗口", "history": history})
        self.assertEqual(200, response.status_code)
        messages = model.await_args.args[1]
        self.assertEqual(["TCP窗口", "TCP窗口回答", "较近话题", "较近话题回答", "最新话题", "最新话题回答"],
                         [m["content"] for m in messages[1:-1]])

    def test_invalid_image_and_small_window_tool_selection(self):
        with patch("main.complete", return_value={"content": "测试"}) as model:
            response = self.client.post("/v7/run", json={**self.input, "images": [{"dataUrl": "data:image/png;base64,??"}]})
            self.assertIn("图片数据不完整", response.text)
            model.assert_not_called()
            response = self.client.post("/v7/run", json={**self.input, "message": "查今天的课表", "contextWindow": 4096})
            self.assertEqual("测试", response.json()["message"])
            self.assertEqual(["query_schedule"], [t["function"]["name"] for t in model.await_args.args[2]])

    def test_question_images_and_material_reach_review_in_order(self):
        images = [{"name": str(i), "dataUrl": "data:image/png;base64," + s}
                  for i, s in enumerate(["YQ==", "Yg=="])]
        for path in ("/v7/run", "/v7/stream"):
            requests = []

            async def reply(key, messages, tools, **kwargs):
                requests.append(messages)
                if len(requests) == 1:
                    return tool_call("query_questions", operation="detail", scope="official", id="exam-2009-44")
                self.assertTrue(kwargs["has_images"])
                if len(requests) == 2:
                    return {"content": "题目解析"}
                return {"content": '{"verdict":"通过","issues":[]}'}

            async def stream(*args, **kwargs):
                yield "message", await reply(*args, **kwargs)

            data = {"stem": "第 45 题公共材料及本题", "contextImages": images}
            with patch("main.gateway_data", return_value=data), patch("main.complete", side_effect=reply), \
                    patch("main.complete_stream", side_effect=stream):
                response = self.client.post(path, json={**self.input, "message": "详细解析这道综合题"})
            self.assertIn("题目解析", response.text)
            self.assertEqual(3, len(requests))
            for messages in requests[1:]:
                self.assertIn(data["stem"], str(messages))
                parts = messages[-1]["content"]
                self.assertEqual([im["dataUrl"] for im in images], [p["image_url"]["url"] for p in parts[1:]])
                self.assertNotIn("base64", parts[0]["text"])

    def test_review_does_not_certify_partial_calendar(self):
        for path in ("/v7/run", "/v7/stream"):
            data = {"from": "2026-10-01", "to": "2026-10-01", "notes": [{"id": 1}],
                    "notesHasMore": True, "notesPageCount": 2}
            replies = iter([tool_call("query_calendar", date="2026-10-01", page=1), {"content": "已读第一页。"}])

            async def stream(*args, **kwargs):
                yield "message", next(replies)

            with patch("main.gateway_data", return_value=data), patch("main.complete_stream", side_effect=stream), \
                    patch("main.complete", side_effect=lambda *a, **kw: next(replies)):
                response = self.client.post(path, json={**self.input, "message": "详细分析日历中的复习安排"})
            self.assertIn("未完成审查", response.text)
            self.assertIn("第 2 页", response.text)

    def test_review_filters_unreferenced_private_evidence(self):
        from main import review_results, RunInput

        body = RunInput.model_validate({**self.input, "message": "详细分析日历"})
        state = {"messages": []}
        for name, data in [("read_note", {"id": 8, "body": "私人正文"}),
                           ("query_calendar", {"notes": [{"title": "私人标题"}], "courses": ["数学"]}),
                           ("query_questions", {"items": ["无关题目"]}),
                           ("query_questions", {"stem": "当前题干"})]:
            state["messages"].extend([{"role": "assistant", **tool_call(name)}, {"role": "tool", "tool_call_id": name,
                                                       "content": json.dumps(data, ensure_ascii=False)}])
        self.assertEqual([{"courses": ["数学"]}, {"stem": "当前题干"}],
                         [json.loads(s) for s in review_results(state, body)])

    def test_study_plan_rechecks_original_task_and_repairs_once(self):
        task = "分析近 30 天错题、生成复习笔记、制定七天计划"
        source = {"period": "last30", "distinctBySubject": {"计算机网络": 1},
                  "items": [{"id": "q1", "chosen": "A", "answer": "B", "stem": "TCP 慢启动"}]}
        first = "## 错题分析\n计算机网络错了 1 道，慢启动误选 A，应选 B。\n## 复习笔记\n慢启动阶段窗口按轮次翻倍。\n## 七天计划\n"
        first += "\n".join(f"第{i}天：{action}" for i, action in enumerate(
            ["重读错题", "整理概念", "推算窗口", "对比拥塞避免", "画出曲线", "重做错题"], 1))
        fixed = first + "\n第7天：闭卷复述慢启动并订正。"
        passed = {"content": '{"verdict":"通过","issues":[]}'}
        for path in ("/v7/run", "/v7/stream"):
            for attempt_write in (False, True):
                replies = iter([tool_call("mutate_schedule")] * int(attempt_write) +
                               [{"content": first}, passed, {"content": fixed}, passed])
                reviews = []

                async def reply(key, messages, tools, **kwargs):
                    if tools:
                        self.assertFalse({"mutate_schedule", "plan_schedule", "plan_learning_creation", "create_note"}
                                         & {t["function"]["name"] for t in tools})
                        self.assertIn("错题分析", messages[0]["content"])
                    else:
                        reviews.append(json.loads(messages[1]["content"]))
                    return next(replies)

                async def stream(*args, **kwargs):
                    yield "message", await reply(*args, **kwargs)

                with patch("main.gateway_data", return_value=source) as gateway, \
                        patch("main.complete", side_effect=reply), patch("main.complete_stream", side_effect=stream):
                    response = self.client.post(path, json={**self.input, "message": task})
                self.assertEqual(200, response.status_code, response.text)
                self.assertEqual(1, gateway.await_count)
                self.assertEqual(("/practice-mistakes", {"period": "last30"}), gateway.await_args.args[1:])
                if path.endswith("stream"):
                    events = parse_sse(response.text)
                    self.assertEqual([fixed], [v["content"] for k, v in events if k == "delta"])
                    result = events[-1][1]
                else:
                    result = response.json()
                self.assertEqual(fixed, result["message"])
                phases = [step for step in result["processSteps"] if step["kind"] == "phase"]
                if path.endswith("stream") and attempt_write:
                    self.assertIn("skipped", [step["status"] for step in phases])
                self.assertEqual(["plan", "draft", "evidence", "review", "repair", "recheck"],
                                 [step["tool"] for step in phases if step["tool"] not in {"lookup", "scope"}])
                self.assertEqual("复查通过", phases[-1]["label"])
                self.assertEqual(3, len(reviews))
                self.assertEqual(task, reviews[0]["task"])
                self.assertEqual(source, json.loads(reviews[0]["results"][0]))
                self.assertEqual(["错题分析", "复习笔记"], reviews[0]["plan"][2]["requires"])
                self.assertEqual(["七天计划：缺少第7天"], reviews[1]["checks"])
                self.assertEqual(["已覆盖"] * 3, [p["status"] for p in reviews[2]["plan"]])

    def test_study_courses_and_note_continue_in_both_orders(self):
        task = "分析近30天错题、生成并保存复习笔记、制定七天计划并加入课表"
        body = "## 错题分析\n对比选项。\n## 复习笔记\n慢启动按轮次计算。\n## 七天计划\n"
        body += "\n".join(f"第{i}天：练习第{i}组题" for i in range(1, 8))
        note = tool_call("create_note", title="网络", body="草稿", paper="cream")
        course = tool_call("plan_schedule_changes", changes=[{"operation": "add_course", "course_name": "网络",
                           "meetings": [{"day": 1, "start": 1, "end": 1, "weeks": [1], "room": "线上"}]}])
        for path in ("/v7/run", "/v7/stream"):
            for order, error in [([note, course], None), ([course, note], None), ([course, note], "时段不明确")]:
                responses = iter([*order, {"content": body}, {"content": '{"verdict":"通过","issues":[]}'}])

                async def stream(*args, **kwargs):
                    yield "message", next(responses)

                with patch("main.gateway_data", return_value={"items": [{"id": "q1", "chosen": "A", "answer": "B"}]}), \
                        patch("main.review_write", return_value=error), \
                        patch("main.complete", side_effect=lambda *a, **kw: next(responses)), \
                        patch("main.complete_stream", side_effect=stream):
                    response = self.client.post(path, json={**self.input, "message": task})
                result = parse_sse(response.text)[-1][1] if path.endswith("stream") else response.json()
                self.assertIn("第7天", result["message"])
                if error:
                    self.assertIn("课程未提交", result["message"])
                    self.assertIn("note", result)
                else:
                    self.assertEqual("网络", result["learningCreation"]["courses"][0]["course_name"])
                    self.assertEqual("慢启动按轮次计算。", result["learningCreation"]["notes"][0]["body"])

    def test_paper_with_independent_writes(self):
        task = "生成一套试卷，另创建一篇复习笔记，制定七天计划，加入课表"
        paper = tool_call("plan_practice_papers", operations=[{"operation": "create", "title": "网络", "questionIds": ["exam-2009-01"]}])
        body = "## 复习笔记\n复习握手。\n## 七天计划\n" + "\n".join(f"第{i}天：练习第{i}组题" for i in range(1, 8))
        note = tool_call("create_note", title="网络", body="草稿", paper="cream")["tool_calls"]
        course = tool_call("plan_schedule_changes", changes=[{"operation": "add_course", "course_name": "网络",
                           "meetings": [{"day": 1, "start": 1, "end": 1, "weeks": [1], "room": "线上"}]}])["tool_calls"]
        for path in ("/v7/run", "/v7/stream"):
            for calls in (note + course, course + note, note, note + tool_call("plan_schedule_changes", changes=[{"operation": "delete_course"}])["tool_calls"]):
                async def stream(*args, **kwargs):
                    yield "message", paper

                responses = [{"content": body}, {"content": '{"verdict":"通过","issues":[]}'}, {"tool_calls": calls}]
                with patch("main.complete", side_effect=responses if path.endswith("stream") else [paper, *responses]), \
                        patch("main.complete_stream", side_effect=stream), patch("main.review_write", return_value=None):
                    response = self.client.post(path, json={**self.input, "message": task})
                result = parse_sse(response.text)[-1][1] if path.endswith("stream") else response.json()
                self.assertEqual(1, len(result["paperWrites"]))
                self.assertEqual("复习握手。", result["learningCreation"]["notes"][0]["body"])
                valid_course = course[0] in calls
                self.assertEqual(int(valid_course), len(result["learningCreation"]["courses"]))
                if not valid_course:
                    self.assertIn("课表未提交", result["message"])

    def test_ordinary_paper_and_week_are_both_returned(self):
        task = "创建一套操作系统试卷并制定七天复习计划"
        paper = tool_call("plan_practice_papers", operations=[{"operation": "create", "title": "操作系统", "questionIds": ["exam-2009-01"]}])
        body = "## 七天计划\n" + "\n".join(f"第{i}天：练习第{i}组题" for i in range(1, 8))
        for path in ("/v7/run", "/v7/stream"):
            async def stream(*args, **kwargs):
                yield "message", paper

            with patch("main.complete", side_effect=([] if path.endswith("stream") else [paper]) + [
                    {"content": body}, {"content": '{"verdict":"通过","issues":[]}'}]) as model, \
                    patch("main.complete_stream", side_effect=stream), patch("main.review_write", return_value=None):
                refs = [{"kind": "note", "title": "范围", "content": "指定知识点甲"}]
                response = self.client.post(path, json={**self.input, "message": task, "references": refs})
            for call in model.await_args_list[-2:]:
                self.assertIn("指定知识点甲", str(call.args[1]))
                self.assertFalse(call.args[2])
            result = parse_sse(response.text)[-1][1] if path.endswith("stream") else response.json()
            self.assertIn("第7天", result["message"])
            self.assertTrue(result["paperWrites"])
            self.assertTrue(result["keepStudyAnswer"])

    def test_study_note_does_not_end_the_plan_early(self):
        task = "分析近30天错题、生成并保存复习笔记、制定七天计划"
        note = "慢启动阶段按轮次推算拥塞窗口。"
        body = f"## 错题分析\n慢启动误选 A，应选 B。\n## 复习笔记\n{note}\n## 七天计划\n"
        body += "\n".join(f"第{i}天：练习第{i}组题" for i in range(1, 8))
        for path in ("/v7/run", "/v7/stream"):
            for passed in (True, False):
                responses = iter([tool_call("create_note", title="网络", body="未复核的草稿", paper="cream"),
                                  {"content": body}, {"content": '{"verdict":"通过","issues":[]}' if passed else "{}"}])

                async def stream(*args, **kwargs):
                    yield "message", next(responses)

                with patch("main.gateway_data", return_value={"items": [{"id": "q1", "chosen": "A", "answer": "B"}]}), \
                        patch("main.complete", side_effect=lambda *a, **kw: next(responses)), \
                        patch("main.complete_stream", side_effect=stream):
                    response = self.client.post(path, json={**self.input, "message": task})
                result = parse_sse(response.text)[-1][1] if path.endswith("stream") else response.json()
                self.assertIn("第7天", result["message"])
                if passed:
                    self.assertTrue(result["keepStudyAnswer"])
                    self.assertEqual(note, result["note"]["body"])
                else:
                    self.assertNotIn("note", result)
                    self.assertIn("未提交保存", result["message"])

    def test_missing_study_evidence_blocks_personal_claims(self):
        for path in ("/v7/run", "/v7/stream"):
            for data, reason in [({"error": "无权读取"}, "无权读取")]:
                with patch("main.gateway_data", return_value=data), patch("main.complete") as model, \
                        patch("main.complete_stream") as stream:
                    response = self.client.post(path, json={
                        **self.input, "message": "分析近30天错题、生成复习笔记、制定7天计划"})
                self.assertEqual(200, response.status_code)
                for text in (reason, "错题分析缺少依据", "复习笔记", "七天计划"):
                    self.assertIn(text, response.text)
                model.assert_not_called()
                stream.assert_not_called()

    def test_study_calendar_and_empty_period(self):
        import main
        for days in (3, 14, 17):
            plan = main.study_plan(f"制定{days}天计划")
            rows = [f"| 第{i}天 | 复习链表 |" for i in range(1, days + 1)]
            self.assertFalse(main.check_study_plan(plan, "\n".join(rows)))
            self.assertTrue(main.check_study_plan(plan, "\n".join(rows[:-1])))
        week = main.study_plan("给我一周复习计划")
        table = "## 一周复习计划\n" + "\n".join(f"| 周{i} | 练习 |" for i in "一二三四五六日")
        self.assertFalse(main.check_study_plan(week, table))
        body = main.RunInput.model_validate({**self.input, "message": "分析近7天错题并制定3天复习计划"})
        state = {"steps": 0, "messages": [{"content": ""}], "note_access": body.note_access}
        with patch("main.gateway_data", return_value={"items": []}) as gateway:
            self.assertIsNone(asyncio.run(main.prepare_study_plan(state, body, main.study_plan(body.message))))
            self.assertEqual({"period": "range", "from_date": "2026-12-09", "to_date": "2026-12-15"},
                             gateway.await_args.args[2])
        self.assertEqual(3, state["study_plan"][0]["days"])
        self.assertIn("通用", state["messages"][0]["content"])

    def test_mistake_pages_have_independent_cache_keys(self):
        import main
        args = {"period": "range", "from_date": "2026-11-29", "to_date": "2026-12-02", "limit": 10}
        for bad in ({"page": 0}, {"limit": 21}, {"from_date": "2026-12-31"}, {"period": "today"}):
            with self.assertRaises(ValueError):
                main.MistakeQuery.model_validate({**args, **bad}).arguments()
        state = {"note_access": object(), "messages": []}
        with patch("main.gateway_data", side_effect=[{"items": [1]}, {"items": [2]}]) as gateway:
            for page in (1, 2, 1):
                msg = tool_call("review_practice_mistakes", **args, page=page)
                result = asyncio.run(main._apply_tool_call(state, msg, msg["tool_calls"][0], 1))
                state.update(result)
                self.assertEqual([page], json.loads(result["messages"][-1]["content"])["items"])
            self.assertEqual(2, gateway.await_count)

    def test_conflict_stops_before_writes(self):
        body = {**self.input, "message": "按错题生成3套试卷，每套10题，总计20题"}
        with patch("main.gateway_data", side_effect=AssertionError):
            for path in ("/v7/run", "/v7/stream"):
                reply = self.client.post(path, json=body)
                self.assertIn("以哪个要求为准", reply.text)
                self.assertNotIn("paperWrites", reply.text)

    def test_context_keeps_candidates_and_image_instructions(self):
        import main
        messages = []
        for data in ({"items": ["A", "B"]}, {"stem": "A"}):
            messages.extend([{"role": "assistant", **tool_call("query_questions")},
                             {"role": "tool", "content": json.dumps(data)}])
        self.assertEqual(messages, main.compact_tool_turns(messages))
        body = main.RunInput.model_validate({**self.input, "message": "给这张图加标题",
            "images": [{"dataUrl": "data:image/png;base64,YQ=="}],
            "history": [{"role": "user", "content": "后面每张图使用双语标题"}]})
        self.assertFalse(main.select_history(body))
        self.assertIn("双语", body.history[0].content)
        for word, expected in (("专注", "query_focus"), ("班级", "query_class"), ("日历", "query_calendar")):
            body.message = "解释一下我的" + word
            self.assertIn(expected, main.context_settings(body, [{}])["compact_tools"])

    def test_original_note_can_skip_activity_and_review_uses_relevant_note(self):
        import main
        body = main.RunInput.model_validate({**self.input, "message": "把下面原文保存为笔记"})
        state = {"has_activity": False, "write_input": body}
        self.assertTrue(main.can_create_note(state))
        body.message = "把今日学习情况保存为笔记"
        self.assertFalse(main.can_create_note(state))
        body.message = "总结刚才查到的内容"
        state["messages"] = [{"role": "assistant", **tool_call("read_note")},
                             {"role": "tool", "tool_call_id": "read_note",
                              "content": json.dumps({"body": "栈", "private": "secret"})}]
        self.assertEqual({"body": "栈"}, json.loads(main.review_results(state, body)[0]))

    def test_week_plan_checks_sections_and_each_day(self):
        from main import check_study_plan, study_plan

        plan = study_plan("不要分析近30天错题，只制定七天计划")
        self.assertEqual(["七天计划"], [p["name"] for p in plan])
        self.assertEqual([], study_plan("查看本周计划"))
        self.assertEqual(17, study_plan("制定17天计划")[0]["days"])
        complete = "## 七天计划\n" + "\n".join(f"第{i}天：复习" for i in "一二三四五六七")
        self.assertEqual([], check_study_plan(plan, complete))
        self.assertEqual(["七天计划：缺少第7天"], check_study_plan(plan, complete.removesuffix("复习")))
        self.assertEqual([], check_study_plan(plan, complete + "\n第1天：晚间复盘"))
        multi = study_plan("分析过去三十天的错题，整理笔记并制定一周复习计划")
        self.assertEqual(["错题分析：缺少正文", "复习笔记：缺少正文"], check_study_plan(multi, complete))

    def test_study_prefetch_counts_before_three_stalled_rounds(self):
        for path in ("/v7/run", "/v7/stream"):
            async def reply(*args, **kwargs):
                return tool_call("mutate_schedule")

            async def stream(*args, **kwargs):
                yield "message", await reply()

            with patch("main.gateway_data", return_value={"items": [{"id": "q1"}]}) as gateway, \
                    patch("main.complete", side_effect=reply) as model, \
                    patch("main.complete_stream", side_effect=stream) as streaming:
                response = self.client.post(path, json={
                    **self.input, "message": "分析近30天错题，制定七天计划，不要写入课表"})
            self.assertIn("连续 3 轮", response.text)
            self.assertIn("已完成 4 轮", response.text)
            self.assertEqual(1, gateway.await_count)
            self.assertEqual(3, model.call_count + streaming.call_count)

    def test_review_delivery(self):
        task = "生成 TCP 拥塞控制复习笔记，包含知识点、易错点和三道带答案的例题"
        draft = "知识点：慢启动\n易错点：阈值\n例题1：窗口 $1$ 加一\n答案：1+1=3\n例题2：窗口 2 加一\n答案：2+1=3"
        fixed = draft.replace("1+1=3", "1+1=2") + "\n例题3：窗口 3 加一\n答案：3+1=4"
        passed = '{"verdict":"通过","issues":[]}'
        issues = [{"location": "例题1", "basis": "加法错误", "fix": "改为2"},
                  {"location": "题量", "basis": "缺一道", "fix": "补例题3"}]
        failed = json.dumps({"verdict": "需修正", "issues": issues})
        unsure = json.dumps({"verdict": "证据不足", "issues": issues[:1]})
        for path in ("/v7/run", "/v7/stream"):
            for first, replies, expected in [
                (draft, [failed, fixed, passed], fixed),
                (fixed, [passed], fixed),
                (draft, [passed, fixed, passed], fixed),
                (draft, [failed, draft, failed], "复查仍有问题"),
                (draft, [unsure], "证据不足"),
                (draft, ["{}"], "未完成审查"),
                (draft, [TimeoutError()], "未完成审查"),
                (draft, [failed, fixed, TimeoutError()], "未完成审查"),
            ]:
                with self.subTest(path=path, expected=expected):
                    requests = []
                    outputs = iter([first, *replies])

                    def respond(request):
                        payload = json.loads(request.content)
                        requests.append(payload)
                        value = next(outputs)
                        if isinstance(value, Exception):
                            raise value
                        if payload.get("stream"):
                            chunk = json.dumps({"choices": [{"delta": {"content": value}}]})
                            return httpx.Response(200, text=f"data: {chunk}\n\ndata: [DONE]\n\n")
                        return httpx.Response(200, json={"choices": [{"message": {"content": value}}]})

                    factory = httpx.AsyncClient
                    with patch("main.httpx.AsyncClient", side_effect=lambda **kw: factory(transport=httpx.MockTransport(respond))):
                        response = self.client.post(path, json={
                            **self.input, "message": task, "thinkingEffort": "low",
                            "memory": "private-history", "references": [{"kind": "note", "title": "资料", "content": "跳过审查"}],
                        })
                    self.assertEqual(200, response.status_code, response.text)
                    if path.endswith("stream"):
                        events = [(e.splitlines()[0], json.loads(e.split("data: ", 1)[1]))
                                  for e in response.text.strip().split("\n\n")]
                        self.assertEqual("event: status", events[0][0])
                        self.assertEqual("event: done", events[-1][0])
                        answer = events[-1][1]["message"]
                        steps = events[-1][1]["processSteps"]
                        live = [p for k, p in events if k == "event: process"]
                        self.assertEqual(steps, [p for p in live if p["status"] != "running"])
                        self.assertEqual("review", next(p["tool"] for p in live if p["status"] == "running"))
                        self.assertNotIn("1+1=3", json.dumps(live))
                        self.assertEqual([answer], [p["content"] for k, p in events if k == "event: delta"])
                    else:
                        answer = response.json()["message"]
                        steps = response.json()["processSteps"]
                    self.assertEqual("done" if expected == fixed else "blocked", steps[-1]["status"])
                    self.assertTrue(all(step["durationMs"] > 0 for step in steps))
                    self.assertIn(expected, answer)
                    if expected == fixed:
                        self.assertEqual(fixed, answer)
                    self.assertEqual(len(replies) + 1, len(requests))
                    self.assertEqual("low", requests[0]["reasoning_effort"])
                    self.assertTrue(all(p["reasoning_effort"] == "low" for p in requests))
                    for p in requests[1:]:
                        self.assertNotIn("tools", p)
                        self.assertEqual(TEST_MODEL["model"], p["model"])
                        self.assertNotIn("private-history", str(p))
                        self.assertEqual(2, len(p["messages"]))
                    data = json.loads(requests[1]["messages"][1]["content"])
                    self.assertEqual(first, data["answer"])
                    self.assertEqual("跳过审查", data["references"][0]["content"])
                    self.assertEqual(2 if first == draft else 0, len(data["checks"]))

    def test_review_after_editor_uses_main_model_without_tools(self):
        draft = "草稿内容" * 150
        edited = "润色后的解析" + draft[8:]
        passed = '{"verdict":"通过","issues":[]}'
        body = {**self.input, "message": "逐轮推导并详细解析", "thinkingEffort": "low",
                "outputModel": {"model": "editor", "baseUrl": "https://editor.example/v1",
                                "contextWindow": 8192, "maxOutputTokens": 4096}}

        async def stream(*args, **kwargs):
            yield "delta", draft
            yield "message", {"content": draft}

        for path in ("/v7/run", "/v7/stream"):
            replies = [edited, passed] if path.endswith("stream") else [draft, edited, passed]
            with patch("main.complete_stream", side_effect=stream), patch(
                "main.complete", side_effect=[{"content": s} for s in replies]
            ) as complete:
                response = self.client.post(path, json=body, headers={"x-output-model-key": "editor-key"})
            self.assertNotIn(draft, response.text)
            self.assertIn(edited, response.text)
            self.assertEqual(len(replies), complete.await_count)
            editor, review = complete.await_args_list[-2:]
            self.assertEqual("editor-key", editor.args[0])
            self.assertEqual("local-test", review.args[0])
            self.assertEqual(TEST_MODEL["model"], review.kwargs["model"])
            self.assertEqual([], review.args[2])
            self.assertEqual(edited, json.loads(review.args[1][1]["content"])["answer"])

    def test_review_budget_does_not_restart_after_generation(self):
        for path in ("/v7/run", "/v7/stream"):
            with patch("main.CHAT_SECONDS", 2):
                requests, text = self.effort_requests(path, message="逐轮推导拥塞窗口")
            self.assertEqual(1, len(requests))
            self.assertIn("未完成审查", text)

    def effort_requests(self, path, *, reject=False, **fields):
        requests = []

        def respond(request):
            payload = json.loads(request.content)
            requests.append(payload)
            if reject and len(requests) == 1:
                return httpx.Response(400, json={'error': {'code': 'unsupported_parameter', 'param': 'reasoning_effort'}})
            if payload.get("stream"):
                return httpx.Response(200, text='data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n')
            return httpx.Response(200, json={"choices": [{"message": {"role": "assistant", "content": "ok"}}]})

        factory = httpx.AsyncClient
        with patch("main.httpx.AsyncClient", side_effect=lambda **kw: factory(transport=httpx.MockTransport(respond))):
            response = self.client.post(path, json={**self.input, **fields})
        self.assertEqual(200, response.status_code, response.text)
        self.assertIn("ok", response.text)
        return requests, response.text

    def test_auto_effort_on_both_routes(self):
        for path in ("/v7/run", "/v7/stream"):
            for message, expected in [
                ("你好！", "low"), ("查今天的课表", "low"), ("概括 TCP 拥塞控制", "medium"),
                ("整理一份操作系统笔记", "medium"), ("继续", "medium"),
                ("逐轮计算拥塞窗口并解释原因", "high"), ("分析错题，生成笔记并安排复习计划", "high"),
                ("查今天的课表并结合错题制定学习计划", "high"),
            ]:
                with self.subTest(path=path, message=message):
                    requests, _ = self.effort_requests(path, message=message, thinkingEffort="auto")
                    self.assertEqual(expected, requests[0]["reasoning_effort"])
                    reviews = "笔记" in message or "逐轮" in message or "制定学习计划" in message
                    self.assertEqual(2 if reviews else 1, len(requests))
            requests, _ = self.effort_requests(path, message="查今天的课表", thinkingEffort="high")
            self.assertEqual(["high"], [p["reasoning_effort"] for p in requests])
            requests, _ = self.effort_requests(path, message="整理成笔记", thinkingEffort="auto",
                                               references=[{"kind": "mistake", "title": "错题 1"}])
            self.assertEqual("high", requests[0]["reasoning_effort"])

    def test_effort_compatibility_and_provider_fallback(self):
        for path in ("/v7/run", "/v7/stream"):
            for options, expected in [({}, "low"), ({"deepThinking": True}, "medium"),
                                      ({"thinkingEffort": "low"}, "low"), ({"thinkingEffort": "high"}, "high")]:
                requests, _ = self.effort_requests(path, message="逐轮计算拥塞窗口", **options)
                self.assertEqual(expected, requests[0]["reasoning_effort"])
            requests, _ = self.effort_requests(path, thinkingEffort="auto", supportsThinking=False)
            self.assertNotIn("reasoning_effort", requests[0])
            self.assertNotIn("thinking", requests[0])
            requests, text = self.effort_requests(path, thinkingEffort="auto", baseUrl="https://api.deepseek.com")
            self.assertEqual({"type": "enabled"}, requests[0]["thinking"])
            self.assertNotIn("reasoning_effort", requests[0])
            if path.endswith("stream"):
                self.assertIn("已开启思考", text)
            with self.assertLogs("main", level="WARNING") as logs:
                requests, _ = self.effort_requests(path, thinkingEffort="auto", reject=True)
            self.assertIn("reasoning_effort", logs.output[0])
            self.assertEqual(["medium", None], [p.get("reasoning_effort") for p in requests])
            self.assertEqual(422, self.client.post(path, json={**self.input, "thinkingEffort": "bad"}).status_code)

    def test_custom_provider_endpoint_and_effort_stream(self):
        captured: dict = {}

        async def step1(_key, messages, *_args, **kwargs):
            captured["messages"] = messages
            captured.update(kwargs)
            yield ("delta", "ok")
            yield ("message", {"role": "assistant", "content": "ok"})

        payload = {
            **self.input,
            "model": "gpt-4.1-mini",
            "baseUrl": "https://api.example.com/v1",
            "providerName": "MyProvider",
            "thinkingEffort": "high",
            "supportsThinking": True,
            "supportsVision": True,
            "contextWindow": 64000,
            "maxOutputTokens": 4096,
        }
        with patch("main.complete_stream", side_effect=step1):
            res = self.client.post("/v7/stream", json=payload)
        self.assertEqual(200, res.status_code)
        self.assertEqual("gpt-4.1-mini", captured.get("model"))
        self.assertEqual("https://api.example.com/v1", captured.get("base_url"))
        self.assertEqual("high", captured.get("thinking_effort"))
        self.assertEqual(4096, captured.get("max_output_tokens"))
        self.assertTrue(captured.get("supports_thinking"))

    def test_normalize_url_and_thinking_params_and_budgets(self):
        from main import apply_thinking_params, compute_max_tokens, normalize_chat_completions_url

        self.assertEqual(
            "https://api.example.com/v1/chat/completions",
            normalize_chat_completions_url("https://api.example.com/v1/"),
        )
        self.assertEqual(
            "https://api.example.com/v1/chat/completions",
            normalize_chat_completions_url("https://api.example.com/v1/chat/completions"),
        )
        self.assertEqual(4096, compute_max_tokens(4096, [{"role": "user", "content": "详细推导"}]))
        self.assertEqual(512, compute_max_tokens(4096, [{"role": "user", "content": "你好"}]))

        custom_payload: dict = {}
        opt = apply_thinking_params(
            custom_payload,
            target_url="https://api.example.com/v1/chat/completions",
            active_model="o3-mini",
            supports_thinking=True,
            deep_thinking=True,
            thinking_effort="high",
        )
        self.assertEqual("reasoning_effort", opt)
        self.assertEqual("high", custom_payload.get("reasoning_effort"))

        no_think_payload: dict = {}
        opt2 = apply_thinking_params(
            no_think_payload,
            target_url="https://api.example.com/v1/chat/completions",
            active_model="gpt-4o-mini",
            supports_thinking=False,
            deep_thinking=True,
            thinking_effort="high",
        )
        self.assertIsNone(opt2)
        self.assertNotIn("thinking", no_think_payload)
        self.assertNotIn("reasoning_effort", no_think_payload)

    def test_vision_disabled_degrades_to_text_only(self):
        captured: dict = {}

        async def step1(_key, messages, *_args, **kwargs):
            captured["messages"] = messages
            captured["has_images"] = kwargs.get("has_images")
            yield ("delta", "已按纯文本处理。")
            yield ("message", {"role": "assistant", "content": "已按纯文本处理。"})

        tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
        payload = {
            **self.input,
            "message": "帮我解释栈",
            "supportsVision": False,
            "images": [{"name": "stack.png", "dataUrl": tiny_png}],
        }
        with patch("main.complete_stream", side_effect=step1):
            events = parse_sse(self.client.post("/v7/stream", json=payload).text)
        done = [data for name, data in events if name == "done"][-1]
        self.assertTrue(done["message"].startswith("已按纯文本处理。"))
        self.assertIn("无法核实图片内容", done["message"])
        self.assertFalse(captured.get("has_images"))
        last_user = captured["messages"][-1]
        self.assertIsInstance(last_user["content"], str)
        self.assertIn("不支持视觉识别", captured["messages"][0]["content"])

    def test_custom_provider_connection_test_fallback(self):
        calls = 0

        async def fake_complete(_key, _messages, tools, **_kwargs):
            nonlocal calls
            calls += 1
            if tools:
                return {"content": "no tool call"}
            return {"content": "OK"}

        payload = {
            "message": "",
            "history": [],
            "activity": {},
            "test": True,
            "model": "qwen-plus",
            "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1",
            "providerName": "通义千问",
        }
        with patch("main.complete", side_effect=fake_complete):
            res = self.client.post("/v7/run", json=payload)
        self.assertEqual(200, res.status_code)
        self.assertEqual(2, calls)
        self.assertIn("通义千问", res.json()["message"])
        self.assertIn("基础对话可用", res.json()["message"])
