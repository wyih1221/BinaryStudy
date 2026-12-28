"""Local evidence and duplicate checks for personal practice previews."""

import re
from collections import Counter


def paper_changes(previous, papers):
    changes = []
    if len(previous) != len(papers):
        changes.append(f"套数从 {len(previous)} 调整为 {len(papers)}")
    for i, (before, after) in enumerate(zip(previous, papers), 1):
        details = []
        old, new = before.get("questionIds"), after["questionIds"]
        if not old:
            details.append(f"补齐 {len(new)} 题")
        elif len(old) != len(new):
            details.append(f"题量从 {len(old)} 调整为 {len(new)}")
        elif old != new:
            count = len(set(new) - set(old))
            details.append(f"换题 {count} 道" if count else "调整题序")
        if before.get("title") != after["title"]:
            details.append("调整标题")
        if any(before.get(k) != after.get(k) for k in ("settings", "timeLimitMinutes", "randomCount")):
            details.append("调整设置")
        if details:
            changes.append(f"第{i}卷" + "、".join(details))
    return "；".join(changes)


def paper_issue_label(problem):
    if isinstance(problem, str):
        return problem
    # Do not display free-form reviewer output, tool arguments or private identifiers.
    reasons = []
    number = r"[一二三四五六七八九十0-9]{1,3}"
    for issue in problem.issues:
        where = re.search(rf"(?:第\s*{number}\s*[卷套份]|卷\s*{number})(?:\s*第\s*{number}\s*题)?", issue.location)
        reason = next((label for text in (issue.basis, issue.fix) for pattern, label in (
            ("标题|卷名|主题|偏题", "标题与选题不符"), ("重复|重合", "题目重复"),
            ("薄弱|历史|依据|证据|知识点", "选题与薄弱点依据不符"), ("题量|题数|套数|数量", "题量或套数不符"),
            ("题号|不存在|题库", "题目来源需核对"), ("时限|设置|时间", "试卷设置需核对"),
        ) if re.search(pattern, text)), "选题需要核对")
        reasons.append((where[0] + " " if where else "") + reason)
    return "；".join(dict.fromkeys(reasons))


def topic_selection(task, catalog):
    if re.search(r"指定|命名|标题|卷名|仅|只|原题|随机|重复练|排除|限定|不要|不含|难度|简单|中等|困难|"
                 r"较难|选择题|单选|综合题|大题|真题|年份|分节|模拟卷|exam-|\d{4}年|专项|图示|插图|图片|图表|题干|解析", task):
        return False
    return not any(q["subject"] in task or any(t in task for t in q["topics"]) for q in catalog.values())


def refine_papers(profile, papers, task, *, previous=()):
    """Only rebalance unconstrained batches. Named, random and sectioned papers keep their explicit targets."""
    # Apply this before review, also for constrained papers and every repaired draft.
    duration = r"[\d一二两三四五六七八九十百半]+\s*(?:分钟|小时|min\b)"
    timing = re.sub(r"(?:最近|近|过去|之前|前)\s*" + duration, "", task, flags=re.I)
    timed = re.search(r"限时|计时|时限|时长|用时|" + duration, timing, re.I)
    if not timed or re.search(r"不限时|不计时|不设(?:置)?时限|不限制时间|(?:无需|不需要|不要|不用|取消)(?:限时|计时)", task):
        for paper in papers:
            paper.pop("timeLimitMinutes", None)
    if not profile["by_topic"] or any(p.get("settings") is not None or p.get("randomCount") is not None for p in papers):
        return
    catalog, history, recent = profile["catalog"], profile["history"], profile["recent"]
    matches = profile["matches"]
    last_used, prior_sets = profile["last_used"], profile["prior_sets"]
    # Keep the five-question short-practice default separate from explicit lengths.
    shortened = []
    if not re.search(r"每[套份卷]|题量|[0-9一二两三四五六七八九十百]\s*道?题|全卷|整卷|长卷|不限题数", task):
        for i, paper in enumerate(papers, 1):
            if len(paper["questionIds"]) > 5:
                shortened.append(str(i))
                paper["questionIds"] = paper["questionIds"][:5]
    proposed = Counter(q for p in papers for q in p["questionIds"])
    removed = {q for p in previous if p.get("questionIds") for q in p["questionIds"]} - proposed.keys()
    revisit = bool(re.search(r"(?:复习|重做|回顾|巩固|复练)(?:我的|这些|历史|之前的)?错题|错题(?:复习|重做|回顾|巩固|复练)", task))
    originals = {q for q, row in history.items() if row["wrong"] or row["saved"]} & matches.keys()

    def priority(q):
        row = history.get(q)
        graded = row["attempts"] - row["ungraded"] if row else 0
        error_rate = row["wrong"] / graded if graded else 0
        return (revisit and q not in originals, -max(matches[q].values()), -error_rate,
                q in recent, last_used.get(q, 0), q in history)

    topics = {q: {(catalog[q]["subject"], t) for t in matches[q]} for q in matches}
    missing = set()
    neglected = set()
    if len(papers) > 1 and re.search(r"全部|综合|全面", task):
        missing = {catalog[q]["subject"] for q in matches} - {catalog[q]["subject"] for q in proposed if q in matches}
        neglected = set().union(*topics.values())
        for q in last_used.keys() | recent | proposed.keys():
            if q in topics:
                neglected.difference_update(topics[q])
    added = []
    covered = set()
    used = set()
    coverage = Counter()
    issues = Counter()
    renamed = []
    for i, paper in enumerate(papers, 1):
        ids = paper["questionIds"]
        original = ids.copy()
        for j, qid in enumerate(ids):
            # Use a redundant slot for an omitted subject, without sacrificing a unique weak topic.
            redundant = qid in matches and all(coverage[key] for key in topics[qid])
            last = j == len(ids) - 1
            if qid not in matches:
                reason = "缺少弱项依据"
            elif qid in used:
                reason = "跨卷重复"
            elif revisit and qid not in originals and originals - used - set(ids):
                reason = "未优先复习错题"
            elif last and not revisit and len(ids) > 1 and frozenset(ids) in prior_sets:
                reason = "整卷重复"
            elif (missing or neglected) and redundant and not (revisit and qid in originals):
                reason = "考点重复"
            else:
                reason = None
            if reason:
                def rank(candidate):
                    subject = catalog[candidate]["subject"]
                    duplicate = last and frozenset([*ids[:j], candidate]) in prior_sets
                    return (candidate in removed, subject not in missing,
                            not (topics[candidate] & neglected), subject != catalog[qid]["subject"],
                            not (topics[candidate] & topics.get(qid, set())), duplicate and not revisit, priority(candidate),
                            candidate in proposed, min(coverage[key] for key in topics[candidate]), candidate)

                candidates = matches.keys() - used - set(ids[j + 1:])
                if not candidates and qid not in matches:
                    candidates = matches.keys() - set(ids)
                if reason == "未优先复习错题":
                    candidates &= originals - set(ids)
                if candidates:
                    ids[j] = min(candidates, key=rank)
                    if ids[j] != qid:
                        issues[reason] += 1
            selected = ids[j]
            used.add(selected)
            subject = catalog[selected]["subject"]
            if selected in matches and subject in missing:
                added.append(subject)
                missing.remove(subject)
            if selected in topics:
                covered.update(neglected & topics[selected])
                neglected.difference_update(topics[selected])
                coverage.update(topics[selected])
        # A title-only correction must reach the reviewer unchanged.
        if (not previous or original != ids) and all(q in matches for q in ids):
            subjects = "、".join(dict.fromkeys(catalog[q]["subject"] for q in ids))
            focus = "、".join(dict.fromkeys(max(matches[q], key=matches[q].get) for q in ids))
            title = f"{subjects} · {focus}（第{i}卷）"
            if len(title) > 100:
                title = f"{subjects} · 多知识点综合练习（第{i}卷）"
            on_topic = re.fullmatch(rf"{re.escape(focus)}(?:训练|练习|专项|试卷)*\s*\d*", paper["title"])
            if title != paper["title"] and not on_topic:
                paper["title"] = title
                renamed.append(str(i))
    details = [f"替换{reason}的 {n} 题" for reason, n in issues.items()]
    if added:
        details.append("补充" + "、".join(added) + "薄弱点")
    if covered:
        details.append(f"补入近期未覆盖的 {len(covered)} 个薄弱知识点")
    if shortened:
        details.append("第" + "、".join(shortened) + "卷按短练习选取 5 题")
    if any(n > 1 for n in proposed.values()) and "跨卷重复" not in issues:
        details.append("已检查跨卷重复题")
    if renamed:
        details.append("按实际知识点调整第" + "、".join(renamed) + "卷标题")
    total = sum(len(p["questionIds"]) for p in papers)
    details.append(f"{sum(q in matches for p in papers for q in p['questionIds'])}/{total} 题匹配答错或收录知识点")
    if len(used) < total:
        details.append(f"可选题有限，跨卷复用 {total - len(used)} 题")
    if used & recent:
        details.append(f"与最近十套卷有 {len(used & recent)} 题相同")
    if repeated := sum(frozenset(p["questionIds"]) in prior_sets for p in papers):
        details.append(f"{repeated} 套与历史试卷题组相同")
    return "；".join(details)
