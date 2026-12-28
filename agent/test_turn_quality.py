import asyncio
import json
import time
import unittest
from unittest.mock import patch

import main
from test_main import TEST_MODEL, tool_call


class TurnQualityTest(unittest.IsolatedAsyncioTestCase):
    def body(self, task, **kwargs):
        return main.RunInput(**TEST_MODEL, message=task, activity={"date": "2026-12-28"},
                             noteAccess={"port": 12345, "token": "b" * 64}, **kwargs)

    async def state(self, task, **kwargs):
        body = self.body(task, **kwargs)
        state, _ = await main.prepare_turn(body, body.note_access, "test", time.monotonic()+60, scoped=True)
        return state

    def test_daily_coverage(self):
        def errors(n, text):
            return main.check_study_plan([{"name": "每日安排", "days": n}], text, semantic_review=True)
        self.assertTrue(errors(7, "2026-01-31 复习"))
        self.assertTrue(errors(3, "周三 上午学习\n周三 下午学习\n周四 练习"))
        self.assertFalse(errors(3, "|周三|复习|\n|周四|练习|\n|周五|订正|"))
        self.assertFalse(errors(2, "1月31日 复习\n2月1日 练习"))
        self.assertFalse(errors(14, "".join(f"第{week}周\n" + "".join(f"周{day} 复习\n" for day in "一二三四五六日") for week in (1, 2))))

    async def test_evidence_and_public_warning(self):
        state = await self.state("详细分析刚才的班级、抽签和笔记")
        for i, (name, data) in enumerate([
                ("query_class", {"members": 5}), ("query_fortune", {"count": 4}),
                ("read_note", {"id": 3, "body": "甲", "offset": 8000}),
                ("read_note", {"id": 3, "body": "甲", "offset": 8000}),
                ("read_note", {"id": 3, "body": "乙"})]):
            call = tool_call(name)["tool_calls"][0]
            call["id"] = str(i)
            state["messages"] += [{"role": "assistant", "tool_calls": [call]},
                                  {"role": "tool", "tool_call_id": str(i), "content": json.dumps(data)}]
        report = dict(verdict="证据不足", issues=[dict(location="第2题 internal_id", basis="SECRET"*100, fix="debug_key")])
        with patch("main.complete", return_value={"content": json.dumps(report)}) as model:
            events = [x async for x in main.review_steps(state["write_input"], state, "第2题 复习", state["deadline"])]
        results = json.loads(model.call_args.args[1][-1]["content"])["results"]
        self.assertEqual(4, len(results))
        self.assertEqual(1, str(results).count("甲"))
        self.assertIn("第2题仍需", events[-1])
        self.assertNotRegex(str(events), "SECRET|debug_key|internal_id")
        self.assertFalse(main.review_results(state, self.body("计算总分")))

    async def test_budget_and_effort(self):
        for task, name in (("最近删除的笔记", "query_notes"), ("笔记总数", "query_notes"), ("日历", "query_calendar")):
            state = await self.state(task, contextWindow=4096, maxOutputTokens=1024)
            self.assertIn(name, [t["function"]["name"] for t in main.round_inputs(state)[1]])
        for size in (4096, 128000):
            state = await self.state("继续解释", history=[dict(role="user", content="旧问题"),
                dict(role="user", content="最近问题"), dict(role="assistant", content="新"*6000)],
                contextWindow=size, maxOutputTokens=1024)
            if size == 4096:
                with self.assertRaises(main.ContextLimit):
                    main.round_inputs(state)
            else:
                self.assertIn("最近问题", str(main.round_inputs(state)[0]))
        for effort in ("auto", "low", "medium", "high"):
            state = await self.state("分析学习情况", thinkingEffort=effort)
            with patch("main.complete", side_effect=[{"content": ""}, {"content": '{"verdict":"通过","issues":[]}'}]) as model:
                await main.review_write(state, {"note": {"title": "栈", "body": "测试"}})
            self.assertEqual([state["thinking_effort"]]*2, [c.kwargs["thinking_effort"] for c in model.await_args_list])

    async def test_image_order(self):
        pics = [dict(name=str(i), dataUrl=f"data:image/png;base64,YQ{i}=") for i in range(7)]
        for vision, lost in ((True, False), (True, True), (False, False)):
            history = [dict(role="user", content="原图", images=[] if lost else pics[:6], imageCount=6)]
            state = await self.state("对比第一张图和最后一张与新图", supportsVision=vision, history=history, images=pics[6:])
            if vision and not lost:
                urls = [v["image_url"]["url"] for m in main.round_inputs(state)[0] if isinstance(m["content"], list)
                        for v in m["content"] if "image_url" in v]
                self.assertEqual([p["dataUrl"] for p in pics], urls)
            else:
                self.assertIn("image_gap", state)

    async def test_read_batch(self):
        state = await self.state("查题库")
        calls = [{**tool_call("query_questions", operation="list", scope="official", page=p)["tool_calls"][0], "id":str(i)}
                 for i,p in enumerate([1,1,1,2])]
        with patch("main.gateway_data", return_value={"items": []}) as get:
            res = await main.validated_tool_calls(state, {}, calls, 1)
            self.assertEqual(2, get.await_count)
            self.assertEqual(list("0123"), [m["tool_call_id"] for m in res["messages"][-4:]])
            await main.validated_tool_calls(state, {}, calls[:3], 2)
            self.assertEqual(3, get.await_count)

    async def test_continuations_and_clarification(self):
        state = await self.state("创建笔记")
        for question in ("请补充主题", "主题是什么？", "请指定主题\n"+"补充说明"*100):
            self.assertIn("result", main.missing_step(state, {"content": question}, 1))
        state["recovery"] = dict(reads={"read_note"}, name="preview_note_edit", scope=("edit", 3), log=[])
        with patch("main.note_data", side_effect=[{"id":3,"offset":8000},{"id":3,"offset":16000},{"id":3}]) as get:
            for step, offset in enumerate((0,8000,16000)):
                calls = tool_call("read_note", id=3, offset=offset)["tool_calls"]
                state.update(await main._apply_tool_calls(state, {}, calls, step+1))
                self.assertEqual(step!=2, bool(state["recovery"]["reads"]))
            state["recovery"]["reads"] = {"read_note"}
            bad = await main._apply_tool_calls(state, {}, tool_call("read_note", id=4)["tool_calls"], 4)
            self.assertIn("超出", bad["result"]["message"])
            self.assertEqual(3,get.await_count)
        state["recovery"] = dict(reads={"query_questions"},name="plan_practice_papers",scope=("new_papers",1),log=[])
        with patch("main.gateway_data", side_effect=[{"items":[{"id":"x"}]}, {"stem":"test"}]):
            for op in ("list","detail"):
                calls = tool_call("query_questions", scope="official", operation=op, id="x")["tool_calls"]
                state.update(await main._apply_tool_calls(state, {}, calls, 5))
                self.assertEqual(op=="list",bool(state["recovery"]["optional_reads"]))

    async def test_deadline_and_invalid_timer(self):
        state = await self.state("创建笔记", needTitle=True)
        async def stalled(*args, **kwargs):
            await asyncio.sleep(30)
        result = {"message":"预览", "note":{"title":"栈"}}
        state["deadline"] = time.monotonic()+2.1
        with patch("main.complete", side_effect=stalled):
            await asyncio.wait_for(main.finish_result(state["write_input"],state,result),1)
        self.assertEqual("栈",result["note"]["title"])
        timer = tool_call("plan_utility", action="start_timer",mode="break", minutes=60)["tool_calls"]
        for calls in (timer,timer+tool_call("today_activity")["tool_calls"]):
            res = await main.validated_tool_calls(state,{},calls,1)
            self.assertNotIn("utilityPlan",res["result"])

    def test_editor(self):
        draft = "原文。分数是76。不计入排名。见 https://a.test 和 https://b.test"
        for old,new in (("76","67"),("不",""),("a.test","x.test"),("b.test","x.test")):
            self.assertFalse(main.preserves_facts(draft,draft.replace(old,new)))
        self.assertTrue(main.preserves_facts(draft,draft.replace("原文","正文")))
        self.assertFalse(main.should_delegate_output(object(), '{"a":1}'*100))
