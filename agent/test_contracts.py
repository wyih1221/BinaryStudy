import asyncio
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

import main
from test_main import TEST_MODEL, tool_call


class AgentContractTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app, headers={"Authorization": "Bearer test"})
        self.body = {**TEST_MODEL, "message": "", "activity": {}, "test": True}

    def test_probe(self):
        ok = {"content": "OK"}
        for reply in ({"content": "gateway error"}, {"content": "OK", "truncated": True}, tool_call("test_connection")):
            with patch("main.complete", return_value=reply) as model:
                result = self.client.post("/v7/run", json=self.body)
                self.assertEqual(502, result.status_code)
                self.assertEqual("invalid_probe", result.json()["detail"]["failure"])
                self.assertEqual(1, model.await_count)
        for args in ("{}", "[]", '{"unexpected":true}', "{", None):
            call = tool_call("test_connection")
            call["tool_calls"][0]["function"]["arguments"] = args
            with patch("main.complete", side_effect=[ok, call]) as model:
                result = self.client.post("/v7/run", json=self.body)
                self.assertEqual(200, result.status_code)
                self.assertIn("工具调用测试通过" if args == "{}" else "工具调用未通过验证", result.json()["message"])
                self.assertEqual(args == "{}", result.json()["toolsVerified"])
                self.assertEqual(2, model.await_count)

    def test_bad_request_retry(self):
        factory = httpx.AsyncClient
        for error, retry in [
            ({"message": "invalid messages"}, False),
            ({"message": "unsupported parameter: temperature"}, False),
            ({"param": "reasoning_effort", "code": "invalid_value", "message": "unsupported reasoning_effort value"}, False),
            ({"message": "Unsupported parameter: 'reasoning_effort'"}, True),
            ({"param": "reasoning_effort", "code": "unknown_parameter"}, True),
        ]:
            requests = []

            def transport(request):
                requests.append(json.loads(request.content))
                return httpx.Response(400, json={"error": error})

            with patch("main.httpx.AsyncClient", side_effect=lambda **kw: factory(transport=httpx.MockTransport(transport))):
                with self.assertRaises(main.HTTPException):
                    asyncio.run(main.complete("test", [], [], model="test", base_url=TEST_MODEL["baseUrl"],
                                              thinking_effort="high"))
            self.assertEqual(["high", None] if retry else ["high"], [r.get("reasoning_effort") for r in requests])

    def test_thinking_rejection(self):
        calls = []
        factory = httpx.AsyncClient

        def transport(request):
            calls.append(json.loads(request.content))
            if len(calls) == 1:
                return httpx.Response(400, json={"error": {"message": "Parameter 'thinking' is not supported"}})
            return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})

        with patch("main.httpx.AsyncClient", side_effect=lambda **kw: factory(transport=httpx.MockTransport(transport))):
            asyncio.run(main.complete("test", [], [], model="test", base_url="https://api.deepseek.com",
                                      thinking_effort="high"))
        self.assertEqual(2, len(calls))
        self.assertEqual({"type": "enabled"}, calls[0].pop("thinking"))
        self.assertEqual(*calls)

    def test_permissions(self):
        matrix = Path(main.__file__).with_name("tool_permissions.md").read_text(encoding="utf-8")
        self.assertIn(f"协议 v{main.PROTOCOL_VERSION}。", matrix)
        rows = {}
        for line in matrix.splitlines():
            if line.startswith(("| plan_", "| /practice-coach")):
                name, scope, actions, executor = line.strip("| ").split(" | ")
                rows[name, scope] = set(actions.split(",")), executor
        self.assertEqual(({"inspect"}, "服务端只读"), rows["/practice-coach", "复练"])
        self.assertEqual(({"import", "export"}, "客户端"), rows["plan_schedule", "文件"])
        self.assertEqual(rows["plan_schedule", "文件"][0],
                         set(main.PLAN_SCHEDULE["function"]["parameters"]["properties"]["action"]["enum"]))
        self.assertEqual(rows["plan_schedule_changes", "课表"],
                         (set(main.MutateScheduleArgs.model_json_schema()["properties"]["operation"]["enum"]), "服务端预览"))
        props = main.PLAN["function"]["parameters"]["properties"]
        self.assertEqual(set(props["scope"]["enum"]), set(main.NOTE_ACTIONS))
        self.assertEqual(set(props["action"]["enum"]), set.union(*main.NOTE_ACTIONS.values()))
        for scope, actions in main.NOTE_ACTIONS.items():
            documented, executor = rows["plan_notes", scope]
            self.assertEqual(actions, documented)
            self.assertTrue(executor.startswith("客户端" if scope == "draft" else "服务端预览"))

    def test_locked_build_and_health(self):
        main.verify_environment()
        before = self.client.get("/health").json()
        self.assertEqual({"status": "ok", "protocolVersion": 7, "buildId": main.BUILD_ID}, before)
        self.assertIn("pydantic", main.LOCKED)
        with patch.dict(main.DEPENDENCIES, {"httpcore": "different"}):
            self.assertNotEqual(before["buildId"], main.build_id(main.DEPENDENCIES))
            with self.assertRaises(RuntimeError):
                main.verify_environment()

    def test_profile_attributes_in_actual_requests(self):
        q = "exam-2021-01"
        profile = {"history": {q: dict(attempts=2, wrong=1, ungraded=0, saved=False)},
                   "catalog": {q: dict(subject="数据结构", topics=["栈"], type="单选题", level="中等")}}
        for task, attrs in [("", {}), ("帮我选择章节", {}), ("中等难度", {"level": "中等"}),
                            ("只要选择题", {"type":"单选题"}), ("中等难度综合题或单选题", {"level":"中等","type":"单选题"})]:
            body = {**TEST_MODEL, "message": "按答错记录生成一套试卷，" + task, "activity": {"date":"2026-12-28"},
                    "noteAccess": {"port":12345, "token":"b"*64}}
            paper = tool_call("plan_practice_papers", operations=[dict(operation="create", title="栈", questionIds=[q])])
            with patch("main.gateway_data", return_value=profile) as gateway, patch("main.complete", side_effect=[
                paper, {"content": '{"verdict":"通过","issues":[]}'}]) as model:
                result = self.client.post("/v7/run", json=body)
            self.assertIn("paperWrites", result.json())
            self.assertEqual(bool(attrs), bool(gateway.call_args.args[-1].get("include_attributes")))
            draft, review = model.await_args_list
            prompt = draft.args[1][0]["content"]
            for rule in ("一次提交全部", "不设固定默认题数", "timeLimitMinutes", "样本不足"):
                self.assertEqual(1, prompt.count(rule))
            stats = json.loads(prompt.splitlines()[-1])
            self.assertEqual(attrs, stats.get("样本属性", {}).get(q, {}))
            data = json.loads(review.args[1][-1]["content"])
            self.assertNotIn("样本属性", data["profile"])
            self.assertEqual(attrs, {k:v for k,v in data["selected"][q].items() if k in ("type","level")})
