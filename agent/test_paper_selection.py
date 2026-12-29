"""Synthetic profiles and scripted model replies only. No live user data or network."""

import asyncio
from time import perf_counter
import unittest
from unittest.mock import patch

import main
import test_main


def draft(ids):
    return {"operation": "create", "title": "复习", "questionIds": ids}


def state_for(task):
    body = main.RunInput.model_validate({**test_main.TEST_MODEL, "message": task, "activity": {"date": "2026-12-27"},
                                         "noteAccess": {"port": 12345, "token": "a" * 64}})
    return dict(write_input=body, note_access=body.note_access, context_window=8192, has_activity=False,
                saved_note_ids=set(), messages=[{"role": "system", "content": main.NOTE_SYSTEM_PROMPT}])


class PaperSelectionTest(unittest.TestCase):
    def test_inquiry_and_independent_operation(self):
        state = state_for("解释试卷怎么评分，并创建一篇笔记")
        names = {t["function"]["name"] for t in main._build_tools_and_force(state)[0]}
        self.assertIn("plan_notes", names)
        self.assertNotIn("plan_practice_papers", names)
        self.assertEqual("plan_notes", main.required_step(state))
        self.assertTrue(main.personal_papers("能不能帮我按错题生成一套试卷，直接保存？"))
        for task in ("如何根据错题生成试卷？", "请按错题生成试卷，只看方案"):
            self.assertTrue(main.paper_consultation(task))

    def test_scope_boundaries(self):
        self.assertTrue(main.paper_checks(state_for("生成一套试卷，一共10题"), [draft(["a"]), {"operation": "delete", "key": "old"}]))
        with patch("main.gateway_data") as read:
            self.assertIn("日期", asyncio.run(main.load_paper_profile(state_for("根据错题定制一套试卷，只看最近30分钟的记录"))))
            read.assert_not_awaited()
        for text, expected in [("前天", "2026-12-25"), ("最近一周", "2026-12-21"), ("12月1日至12月7日", "2026-12-01")]:
            with patch("main.gateway_data", return_value={"error": "stop"}) as read:
                asyncio.run(main.load_paper_profile(state_for(f"按{text}答错记录生成一套试卷")))
                self.assertEqual(expected, read.call_args.args[-1]["from_date"])
        with patch("main.gateway_data", return_value={"error": "stop"}) as read:
            asyncio.run(main.load_paper_profile(state_for("今天按全部答错记录生成一套试卷")))
            self.assertNotIn("from_date", read.call_args.args[-1])

    def test_quantities(self):
        self.assertEqual(2, main.paper_quantities("帮我出两套试卷，一套选择，一套综合")[0])
        task = "生成一套试卷，每套10题，改为每套12题，共12题"
        self.assertIsNone(main.paper_quantity_conflict(task))
        self.assertEqual((1, 12, 12, {}), main.paper_quantities(task))
        self.assertIn("10 题", main.paper_checks(state_for("生成一套试卷，10道题"), [draft(["a"])]))
        self.assertEqual((2, None, None, {1: 11, 2: 23}), main.paper_quantities("出两套试卷，第一套十一题，第二套二十三题"))
        self.assertEqual((None, None, None, {}), main.paper_quantities("生成三至五套试卷，每套10到20道题，例如每套15题"))

    def test_limits_reach_reviewer_and_preview(self):
        sample = test_main.PaperRecoveryTest()
        for suffix, expected in (("第一套限时30分钟，第二套不限时", [30, None]),
                                 ("按上次时长，但不要限时", [None, None]), ("按上次时长", [45, 45])):
            sample.setUp()
            sample.task = "按答错记录生成两套试卷，" + suffix
            sample.profile.update(recentPapers=[["q0"]], lastLimit=45)
            papers = [draft([q]) for q in sample.variants[:2]]
            papers[0]["timeLimitMinutes"] = 30
            result = sample.run_case("run", [test_main.tool_call("plan_practice_papers", operations=papers)], ["通过"])
            self.assertEqual(expected, [p.get("timeLimitMinutes") for p in result["paperWrites"]])
            self.assertEqual(result["paperWrites"], sample.reviews[0]["proposal"]["paperWrites"])

    def test_profile_sources_and_missing_tags(self):
        history = {q: dict(attempts=1, wrong=int(q in "wxd"), saved=q in "sx", favorite=q in "fx", ungraded=0)
                   for q in "fswxd"}
        catalog = {q: dict(subject="数据结构", topics=[] if q == "w" else ["栈"]) for q in "fswx"}
        with patch("main.gateway_data", return_value=dict(history=history, catalog=catalog)):
            for scope, expected in (("收藏", "fx"), ("错题本", "sx"), ("答错", "wx"),
                                    ("答错和收藏", "fwx"), ("答错且收藏", "x"),
                                    ("答错，不含收藏", "w"), ("收藏，不要答错", "f"),
                                    ("答错，排除我已经收藏", "w")):
                state = state_for(f"只用{scope}原题生成一套试卷")
                self.assertIsNone(asyncio.run(main.load_paper_profile(state)))
                self.assertEqual(set(expected), state["paper_profile"]["originals"])
                for q in catalog:
                    self.assertEqual(q in expected, main.paper_checks(state, [draft([q])]) is None)
            self.assertIn("确认", asyncio.run(main.load_paper_profile(state_for("只用错题生成试卷"))))
            state = state_for("只用答错原题生成一套试卷")
            history["x"]["wrong"] = 0
            self.assertIsNone(asyncio.run(main.load_paper_profile(state)))
            self.assertIn("无标签原题", state["paper_profile"]["summary"])
            self.assertIsNone(main.paper_checks(state, [draft(["w"])]))

    def test_sections(self):
        ids = list("abcdefghij")
        state = state_for("生成一套试卷")
        for order in (ids, ids[::-1], ids[:-1], ids + ["k"], ids[:5] + ids[4:]):
            paper = {**draft(ids), "settings": {"sections": [{"questionIds": order[:5]}, {"questionIds": order[5:]}]}}
            self.assertEqual(order == ids, main.paper_checks(state, [paper]) is None)
            self.assertIn("随机", main.paper_checks(state, [{**paper, "randomCount": 5}]))

    def test_polite_requests_quantities_and_limits(self):
        for task in ("帮我生成一套试卷可以吗？", "帮我生成一套试卷，不要生成解析"):
            self.assertEqual("plan_practice_papers", main.required_step(state_for(task)))
        self.assertTrue(main.personal_papers("请按错题生成一套试卷，可以吗？"))
        self.assertIsNone(main.paper_quantities("生成一套试卷，第一题放栈")[1])
        self.assertEqual({1: 10, 2: 20}, main.paper_quantities("第一套10题第二套20题")[3])
        for text in ("帮我组卷，10题", "生成一套试卷，十道选择题"):
            self.assertEqual(10, main.paper_quantities(text)[1])
        for task, limits in (("第一套限时30分钟，改为全部不限时", [None, None]),
                             ("第一套沿用上次限时", [45, 15]), ("限时30分钟", [30, 30]),
                             ("分别限时30分钟、45分钟", [30, 45])):
            papers = [{}, {"timeLimitMinutes": 15}]
            state = state_for(task)
            state["paper_profile"] = {"summary": {"上次试卷限时（分钟）": 45}}
            self.assertIsNone(main.resolve_limits(papers, state))
            self.assertEqual(limits, [p.get("timeLimitMinutes") for p in papers], task)
        self.assertTrue(main.resolve_limits([{}], state_for("第一套沿用上次限时")))

    def test_random_review_and_attribute_requests(self):
        for text in ("只要中档题", "挑最难的题", "全是选择"):
            with patch("main.gateway_data", return_value={"error": "stop"}) as read:
                asyncio.run(main.load_paper_profile(state_for("根据答错记录生成一套试卷，" + text)))
                self.assertTrue(read.call_args.args[-1]["include_attributes"])
        sample = test_main.PaperRecoveryTest()
        sample.setUp()
        sample.task = "按答错记录生成一套试卷，随机选2题"
        for endpoint in ("run", "stream"):
            paper = {**draft(sample.variants[:3]), "randomCount": 2}
            call = test_main.tool_call("plan_practice_papers", operations=[paper])
            result = sample.run_case(endpoint, [call], ["通过"])
            selected = sample.reviews[0]["selected"]
            self.assertEqual(2, len(selected))
            self.assertEqual(set(selected), set(result["paperWrites"][0]["questionIds"]))
            self.assertNotIn("randomCount", result["paperWrites"][0])

    def test_scripted_replay(self):
        sample = test_main.PaperRecoveryTest()
        sample.setUp()
        original = ["exam-2021-01", "os"]
        sample.profile["history"]["os"] = dict(attempts=1, wrong=1, saved=False, ungraded=0)
        sample.profile["catalog"]["os"] = dict(subject="操作系统", topics=["调度"])
        sample.profile["recentPapers"] = [original]
        for mode in ("普通", "二刷", "稀缺"):
            repeat = mode == "二刷"
            if mode == "稀缺":
                sample.profile["catalog"] = {q: sample.profile["catalog"][q] for q in original}
            sample.task = "按答错记录生成一套试卷" + ("，只用原题二刷" if repeat else "")
            start = perf_counter()
            duplicates = covered = matching = failures = 0
            for i in range(10):
                ids = original[::-1] if mode != "普通" or i == 0 else sample.variants[:2] if i == 1 else [sample.variants[0], "os"]
                call = test_main.tool_call("plan_practice_papers", operations=[draft(ids)])
                result = sample.run_case("run", [call], ["通过"])
                if "paperWrites" not in result:
                    failures += 1
                    continue
                comparison = sample.reviews[0]["paperComparison"]
                duplicates += comparison["逐卷"][0]["近期整卷同题"]
                covered += comparison["已覆盖"]
                matching += comparison["逐卷"][0]["原题数"] == len(ids)
            print(f"模拟组卷 mode={mode} duplicates={duplicates}/10 covered={covered}/20 "
                  f"all_original={matching}/10 failures={failures}/10 elapsed={perf_counter()-start:.3f}s")
            self.assertEqual((10, 20, 10, 0) if mode != "普通" else (1, 19, 1, 0), (duplicates, covered, matching, failures))
