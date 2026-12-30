import asyncio
import json
import time
import unittest
from unittest.mock import AsyncMock, patch

import main
from test_main import TEST_MODEL, tool_call


class TurnQualityTest(unittest.IsolatedAsyncioTestCase):
    def body(self, task, **kwargs):
        return main.RunInput(**(TEST_MODEL | {"contextWindow": kwargs.pop("contextWindow", 128000)}), message=task, activity={"date": "2026-12-28"},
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
        self.assertFalse(errors(14, "".join(f"第{week}周\n" + "".join(f"周{day} 复习第{week}周{day}组\n" for day in "一二三四五六日") for week in (1, 2))))

        self.assertTrue(errors(7, "".join(f"第{i}天 复习\n" for i in range(1, 8))))
        self.assertTrue(main.check_study_plan([dict(name="计划", days=3, consecutive=True)],
                        "1月1日 甲\n1月3日 乙\n2月9日 丙", semantic_review=True))
        self.assertFalse(errors(3, "第1天 读书\n周二 刷题\n周三 复习"))

    async def test_compact_and_attachments(self):
        for text in ("帮我开始25分钟专注", "查专注记录并暂停计时"):
            state = await self.state(text, contextWindow=4096, maxOutputTokens=1024)
            self.assertIn("plan_utility", [t["function"]["name"] for t in main.round_inputs(state)[1]])
        for text in ("在吗", "帮我解释冒泡排序"):
            state = await self.state(text)
            messages, tools, _ = main.round_inputs(state)
            self.assertFalse(tools)
            self.assertLess(main.estimated_tokens(messages), 1000)
        pic = dict(name="原图", dataUrl="data:image/png;base64,YQ==")
        state = await self.state("你好", supportsVision=True, history=[dict(role="user", content="旧图", images=[pic])])
        self.assertNotIn(pic["dataUrl"], str(main.round_inputs(state)[0]))
        state = await self.state("再解释一次", history=[dict(role="user", content="甲"), dict(role="assistant", content="新"*6000)],
                                 contextWindow=4096, maxOutputTokens=1024)
        with self.assertRaises(main.ContextLimit):
            main.round_inputs(state)
        for text in ("帮我根据错题生成一套复练", "刚才那篇笔记叫什么？"):
            body = self.body(text, references=[dict(kind="file", title="范围", id="b"*32, chars=4, status="ready")])
            self.assertIsNone(await main.quick_reply(body, body.note_access, main.practice_coach_action(text)))

    async def test_review_and_live_delta(self):
        from types import SimpleNamespace
        state = await self.state("把刚才草稿存为正式笔记", draft="草稿证据", history=[dict(role="user", content="旧任务")])
        with patch("main.complete", return_value={"content": '{"verdict":"通过","issues":[]}'}) as model:
            await main.review_write(state, {"note": {"title": "栈", "body": "测试"}})
        evidence = json.loads(model.call_args.args[1][-1]["content"])
        self.assertEqual("草稿证据", evidence["draft"])
        self.assertEqual("旧任务", evidence["recent"][0]["content"])
        self.assertFalse(main.preserves_facts("栈是后进先出的。", "栈是先进先出的。"))
        finished = False

        async def stream(*args, **kwargs):
            nonlocal finished
            yield "delta", "你好"
            finished = True
            yield "message", {"content": "你好"}

        request = SimpleNamespace(headers={}, url=SimpleNamespace(path="/v7/stream"), is_disconnected=AsyncMock(return_value=False))
        with patch("main.complete_stream", stream):
            response = await main.run_stream(self.body("你好"), request, "Bearer test")
            flags = [finished async for event in response.body_iterator if "event: delta" in event]
        self.assertEqual([False], flags)

    async def test_live_answer_with_tools_and_split_tags(self):
        from types import SimpleNamespace
        finished = False

        async def stream(key, messages, tools, **kwargs):
            nonlocal finished
            self.assertTrue(tools)
            parts = ["[[TI", "TLE: 数据结构]]\n", "栈和", "队列", "不同。\n[", "[SUG", "GESTIONS: 举例]]"]
            for part in parts:
                yield "delta", part
            finished = True
            yield "message", {"content": "".join(parts)}

        request = SimpleNamespace(headers={}, url=SimpleNamespace(path="/v7/stream"), is_disconnected=AsyncMock(return_value=False))
        with patch("main.complete_stream", stream):
            response = await main.run_stream(self.body("栈和队列有什么区别", needTitle=True), request, "Bearer test")
            parts = [(finished, json.loads(event.split("data: ")[1])["content"])
                     async for event in response.body_iterator if "event: delta" in event]
        self.assertFalse(parts[0][0])
        self.assertEqual("栈和队列不同。", "".join(text for _, text in parts))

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
        twins = [pics[0], dict(pics[0], name="副本")]
        for text, expected in (("比较栈和队列", 0), ("比较第一张和第二张图", 2)):
            state = await self.state(text, supportsVision=True, history=[dict(role="user", content="旧图", images=twins)])
            self.assertEqual(expected, str(main.round_inputs(state)[0]).count(pics[0]["dataUrl"]))
            with patch("main.complete", return_value={"content": '{"verdict":"通过","issues":[]}'}) as model:
                _ = [x async for x in main.review_steps(state["write_input"], state, "答复", state["deadline"])]
            self.assertEqual(expected, str(model.call_args.args[1]).count(pics[0]["dataUrl"]))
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
            self.assertEqual(2, get.await_count)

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
