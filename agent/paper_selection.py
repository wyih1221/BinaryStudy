"""Practice preview timing and review diagnostics."""

import re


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


def apply_time_limit(papers, task, summary):
    duration = r"[\d一二两三四五六七八九十百半]+\s*(?:分钟|小时|min\b)"
    timing = re.sub(r"(?:最近|近|过去|之前|前)\s*" + duration, "", task, flags=re.I)
    timed = re.search(r"限时|计时|时限|时长|用时|沿用上次|沿用之前|按上次时间|" + duration, timing, re.I)
    previous = "上次试卷限时（分钟）"
    if (previous in summary and re.search(r"(?:沿用|按|和).{0,6}上次.{0,5}(?:时长|时间|计时|限时)|限时和上次一样", task)
            and not re.search(duration + r"|不限时|不计时", timing)):
        for paper in papers:
            if summary[previous] is None:
                paper.pop("timeLimitMinutes", None)
            else:
                paper["timeLimitMinutes"] = summary[previous]
        return
    if not timed or re.search(r"不限时|不计时|不设(?:置)?时限|不限制时间|(?:无需|不需要|不要|不用|取消)(?:限时|计时)", task):
        for paper in papers:
            paper.pop("timeLimitMinutes", None)
