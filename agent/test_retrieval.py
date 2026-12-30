import json
import time
import unittest
from unittest.mock import patch

from pydantic import ValidationError

import main
from test_main import TEST_MODEL, tool_call


class RetrievalTest(unittest.IsolatedAsyncioTestCase):
    def body(self, message, **extra):
        return main.RunInput(**(TEST_MODEL | extra), message=message, activity={},
                             noteAccess={"port": 1234, "token": "a" * 64})

    async def prepare(self, body):
        state, _ = await main.prepare_turn(body, body.note_access, "test", time.monotonic() + 60, scoped=True)
        return state

    async def test_full_scan_routes_to_manifest_without_starting_paid_task(self):
        for task in ("逐篇阅读笔记", "分析全部笔记", "请无遗漏整理我的日记", "读完我所有的笔记"):
            body = self.body(task)
            result = await main.quick_reply(body, body.note_access, None)
            self.assertIn("全量分析笔记", result["message"])
            self.assertIn("尚未启动", result["message"])
        for task in ("不要读完全部笔记，只找 TCP", "找笔记中与栈相关的片段", "删除全部笔记", "查询笔记总数",
                     "找笔记中相关的题号", "总结今天的笔记", "分析我在笔记里提到的所有问题"):
            body = self.body(task)
            self.assertIsNone(await main.quick_reply(body, body.note_access, None))

    async def test_note_snippets_keep_literal_keyword_and_source(self):
        query = "O(n²) + 10%"
        body = self.body("在笔记里找 " + query, contextWindow=4096)
        state = await self.prepare(body)
        data = {"notes": [{"id": 5, "title": "复习", "field": "body", "snippet": "😀" + query,
                           "start": 2, "end": 3 + len(query), "matchStart": 3, "matchEnd": 3 + len(query)}]}
        messages, tools, _ = main.round_inputs(state)
        search = next(t["function"] for t in tools if t["function"]["name"] == "search_notes")
        self.assertIn("snippet", search["description"])
        with patch("main.gateway_data", return_value=data) as get, patch("main.complete", return_value=tool_call("search_notes", query=query)):
            state.update(await main.act(state))
        get.assert_awaited_once_with(body.note_access, "/notes", {"operation": "search", "query": query})
        self.assertEqual(data, json.loads(state["messages"][-1]["content"]))
        self.assertNotIn(5, state["saved_note_ids"])

    async def test_attachment_miss_is_not_coverage_or_progress(self):
        ref = dict(kind="file", id="a" * 32, title="试卷", chars=120, status="ready")
        state = await self.prepare(self.body("通读附件，找出题号", references=[ref]))
        msg = tool_call("read_attachment", id=ref["id"], query="408-01")
        miss = {"id": ref["id"], "total": 120, "found": False}
        with patch("main.gateway_data", return_value=miss), patch("main.complete", return_value=msg):
            state.update(await main.act(state))
        self.assertEqual({}, main.file_ranges(state["messages"]))
        self.assertEqual(1, state["rounds"].stalled)
        self.assertIn("偏移为 0", main.context_notice(state))

    def test_evidence_rejects_ambiguous_dates_and_missing_keywords(self):
        for args in ({}, {"keyword": " "}, {"keyword": "词" * 101}, {"keyword": "TCP", "from_date": "2026-02-30"},
                     {"keyword": "栈", "from_date": "2026-03-10", "to_date": "2026-03-01"}):
            with self.assertRaises(ValidationError):
                main.QueryLearningStatsArgs(operation="evidence", **args)

    async def test_evidence_keeps_dates_samples_and_memory_boundary(self):
        body = self.body("我对 TCP 掌握得怎么样", memory="我偏好简短讲解", contextWindow=4096)
        state = await self.prepare(body)
        messages, tools, _ = main.round_inputs(state)
        self.assertIn("query_learning_stats", [t["function"]["name"] for t in tools])
        self.assertIn("MEMORY.md", messages[0]["content"])
        self.assertIn("我偏好简短讲解", str(messages))
        data = {"keyword": "TCP", "fromDate": "2026-01-01", "toDate": "2026-01-30",
                "notes": [{"id": 2, "title": "TCP"}], "attempts": [], "wrong": []}
        args = dict(operation="evidence", keyword="TCP", from_date="2026-01-01", to_date="2026-01-30")
        with patch("main.gateway_data", return_value=data) as get, \
                patch("main.complete", return_value=tool_call("query_learning_stats", **args)):
            state.update(await main.act(state))
        get.assert_awaited_once_with(body.note_access, "/stats", args)
        self.assertEqual(data, json.loads(state["messages"][-1]["content"]))
        notice = main.context_notice(state)
        for term in ("2026-01-01", "2026-01-30", "笔记 1", "作答 0", "掌握程度"):
            self.assertIn(term, notice)

    async def test_memory_controls_without_existing_memory(self):
        state = await self.prepare(self.body("怎么删除我的长期记忆？"))
        self.assertIn("MEMORY.md", state["messages"][0]["content"])
        self.assertIn("设置", state["messages"][0]["content"])
