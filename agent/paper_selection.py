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


def paper_action_text(task):
    task = re.sub(r"(?:不要|不必|无需|不用|先别|暂不)(?:生成|创建|提供|附带|写)?(?:答案|解析|详解|提示)", "", task)
    if re.search(r"请|帮我|给我", task):
        task = re.sub(r"可以吗[？?。]*$", "", task)
    return task


def paper_inquiry(task):
    task = paper_action_text(task)
    if not re.search(r"试卷|组卷|套卷|套题|复练", task):
        return False
    if re.search(r"只想看|只看(?:看|方案|示例)|仅咨询|(?:先别|暂不|不要|不用|无需|不需要|不想)(?:生成|创建|组卷|出卷)", task):
        return True
    for part in re.split(r"[，。；,;？?]|并且|然后|并(?=创建|生成|新建|保存)", task):
        if not re.search(r"试卷|组卷|套卷|套题|复练", part) or re.search(r"如何|怎么|假设|是否可以|可以吗|解释|介绍", part):
            continue
        if re.search(r"能不能|能否", part) and not re.search(r"帮我|给我|直接保存", task):
            continue
        if re.search(r"定制|生成|组卷|出卷|出.{0,6}试卷|创建|新建|制作|安排|编辑|删除|修改|设计", part):
            return False
    return bool(re.search(r"能不能|能否|可以吗|如何|怎么|是否可以|假设|解释|介绍|[?？]", task))


def independent_write(task):
    for part in re.split(r"[，。；,;？?]|并且|然后|并(?=创建|生成|新建|保存)", task):
        if not re.search(r"不要|无需|不用|先别|暂不|如何|怎么|是否|可以吗|能否|假设|只看", part):
            if re.search(r"(?:创建|新建|写入|加入|存为|保存|编辑|修改|删除).{0,12}(?:笔记|导图|课表|日程|课程)", part):
                return part


def paper_consultation(task):
    return paper_inquiry(task) and not independent_write(task)


def personal_papers(task):
    task = paper_action_text(task)
    return bool(not paper_inquiry(task) and re.search(r"试卷|组卷|套卷|套题", task)
                and re.search(r"错题|收藏|收录|做错|答错|答题历史|做题记录|作答记录|薄弱", task)
                and re.search(r"定制|(?<![列找筛导])出\s*(?:卷|[一二两三四五六七八九十0-9几]|试卷)|生成|组卷|创建|新建|设计|制作|安排", task)
                and not re.search(r"(?:不要|无需|不用|不需要|不想|不)(?:生成|创建|组卷|试卷|出卷)|编辑|删除|修改|导出", task))


def paper_sources(task):
    labels = {"wrong": "实际答错", "saved": "错题本收录", "favorite": "题库收藏"}
    sources = []
    if re.search(r"答错|做错", task) or (re.search(r"错题(?!本)", task) and not re.search(r"答题历史|做题记录", task)):
        sources.append("wrong")
    if re.search(r"错题本|收录", task):
        sources.append("saved")
    if "收藏" in task:
        sources.append("favorite")
    if not sources:
        sources = ["wrong", "saved"]
    excluded = set()
    for mention in re.findall(r"(?:不含|不要|排除|去掉|剔除|不选|不包括|不使用|不出|不包含|不要用)(?:我|已|曾经|所有|题库|的|用|选|任何|全部|被|之前|已经|过)*(收藏|答错|做错|错题本|错题|收录)", task):
        excluded.add("favorite" if mention == "收藏" else "saved" if mention in ("错题本", "收录") else "wrong")
    sources = [key for key in sources if key not in excluded]
    intersection = bool(re.search(r"交集|既.+又|(?:同时|且)[^，。；]{0,8}(?:收藏|收录|答错|做错|错题)", task))
    label = ("与" if intersection else "或").join(labels[s] for s in sources)
    if excluded:
        label += "，排除" + "、".join(labels[s] for s in sorted(excluded))
    return sources, intersection, label, excluded


def originals_only(task):
    return bool(re.search(r"(?:只用|仅用|只选|仅选|全用|全部用|只出|只要|仅限)[^，。；]{0,12}(?:原题|做错|答错|错题|收藏|收录)|只练原题|原题二刷", task))


def section_issue(paper):
    sections = (paper.get("settings") or {}).get("sections")
    if sections is None or sections == []:
        return None
    if paper.get("randomCount"):
        return "随机抽题不能同时指定固定分节。"
    if not isinstance(sections, list) or any(not isinstance(s, dict) or not isinstance(s.get("questionIds"), list)
                                              or not s["questionIds"] for s in sections):
        return "每个分节都需要题号列表。"
    ids = [q for section in sections for q in section["questionIds"]]
    if (any(not isinstance(q, str) or not q.strip() for q in ids) or len(ids) != len(set(ids))
            or (paper.get("questionIds") is not None and ids != paper["questionIds"])):
        return "分节须按题单顺序恰好覆盖全部题目一次。"


def paper_comparison(profile, papers):
    recent = [set(ids) for ids in profile["prior"]]
    targets = {(profile["catalog"][q]["subject"], t) for q in profile["originals"]
               for t in profile["catalog"][q]["topics"]}
    covered = set()
    overlaps = []
    for paper in papers:
        ids = set(paper["questionIds"])
        covered.update((profile["catalog"][q]["subject"], t) for q in ids for t in profile["matches"].get(q, {}))
        overlaps.append({"与近期单卷最多重合题数": max((len(ids & old) for old in recent), default=0),
                         "近期整卷同题": ids in recent, "原题数": len(ids & profile["originals"])})
    return {"逐卷": overlaps, "目标知识点数": len(targets), "已覆盖": len(covered), "未覆盖示例": sorted(targets - covered)[:10]}


def timing_request(task):
    task = re.split(r"(?:改为|改成|更正为|最后决定)(?=(?:全部|都|统一|所有|一律|不限时))", task)[-1]
    duration = r"[\d一二两三四五六七八九十百半]+\s*(?:分钟|小时|min\b)"
    timing = re.sub(r"(?:最近|近|过去|之前|前|上次限时)\s*" + duration, "", task, flags=re.I)
    if re.search(r"(?:全部|所有|统一|一律|都)(?:试卷)?(?:不(?:限时|计时)|取消限时)[。！! ]*$", timing):
        return "clear"
    if re.search(r"(?:第\s*[\d一二两三四五六七八九十]+\s*[套卷份]|首卷|次卷|分别|各自)"
                 r"[^，。；,;]*(?:限时|计时|时长|时限|" + duration + ")", timing):
        return "individual"
    requests = list(re.finditer(
        r"(?P<clear>不限时|不计时|不设(?:置)?时限|不限制时间|(?:无需|不需要|不要|不用|取消)(?:限时|计时))"
        r"|(?P<reuse>(?:沿用|按|和).{0,6}?上次.{0,5}?(?:时长|时间|计时|限时)|限时和上次一样)"
        r"|(?P<explicit>限时|计时|时限|时长|用时|" + duration + ")", timing, re.I))
    return requests[-1].lastgroup if requests else "clear"


def apply_time_limit(papers, task, summary):
    request = timing_request(task)
    if request not in ("clear", "reuse"):
        return
    minutes = summary["上次试卷限时（分钟）"] if request == "reuse" else None
    for paper in papers:
        if minutes is not None:
            paper["timeLimitMinutes"] = minutes
        else:
            paper.pop("timeLimitMinutes", None)


def distribution_request(task):
    subjects = "数据结构|计算机组成原理|操作系统|计算机网络"
    task = re.sub(r"\s+", "", task)
    def quotas(names, unit):
        return {key: int(n) for key, n in re.findall(rf"({names})(?:题)?[：:]?(\d+){unit}", task)}
    counts = quotas(subjects, "(?:道|题)")
    levels = quotas("简单|中等|较难|困难", "道")
    scores = quotas(subjects, "分(?!钟)")
    types = {("单选题" if "选" in kind else "综合题"): int(n)
             for n, kind in re.findall(r"(\d+)道(单项选择题|单选题|综合应用题|综合题)", task)}
    if not ((counts and levels) or (scores and types)):
        return
    return counts, levels, scores, types


def distributed_paper(task, request, data, excluded):
    """Construct an exact candidate from authoritative attributes or report the gap."""
    counts, levels, scores, types = request
    catalog, history = data["catalog"], data["history"]
    task = re.sub(r"\s+", "", task)
    title = re.search(r"(?:名为|标题为|名称为)[「《“]([^」》”]+)[」》”]", task)
    total = re.search(r"(?:总计|共|合计)(\d+)道题", task)
    minimum = re.search(r"至少(?:包含|有|选)?(\d+)道[^。，；]{0,10}(?:做错|答错|错题)", task)
    wrong = {q for q, row in history.items() if row["wrong"]}
    weak = {topic for q in wrong if q in catalog for topic in catalog[q]["topics"]}
    candidates = sorted(catalog.keys() - excluded, key=lambda q: (
        q not in wrong, -len(weak.intersection(catalog[q]["topics"])), q in history, q))
    available = len(wrong.intersection(candidates))
    if minimum and available < int(minimum[1]):
        return None, f"需要至少 {minimum[1]} 道曾答错的题，排除重复后仅有 {available} 道。"
    ids, points = [], {}
    if levels and counts and not (scores or types):
        if sum(counts.values()) != sum(levels.values()):
            return None, f"科目合计 {sum(counts.values())} 题，难度合计 {sum(levels.values())} 题。"
        # For each filled quota vector keep the selection with the most prior mistakes.
        keys = list(counts) + list(levels)
        goal = tuple([*counts.values(), *levels.values()])
        states = {(0,) * len(keys): (0, [])}
        for subject, required in counts.items():
            for level in levels:
                pool = [q for q in candidates if catalog[q]["subject"] == subject
                        and catalog[q]["level"] == ("较难" if level == "困难" else level)]
                a, b = keys.index(subject), keys.index(level)
                next_states = {}
                for vector, (hits, chosen) in states.items():
                    for n in range(min(len(pool), required-vector[a], levels[level]-vector[b]) + 1):
                        v = list(vector)
                        v[a] += n
                        v[b] += n
                        if level == list(levels)[-1] and v[a] != required:
                            continue
                        key = tuple(v)
                        value = hits + len(wrong.intersection(pool[:n]))
                        if key not in next_states or next_states[key][0] < value:
                            next_states[key] = value, chosen + pool[:n]
                        if len(next_states) > 5000:
                            return None, "组合过多，无法在预算内核实全部配额，请拆分试卷。"
                states = next_states
        if goal not in states:
            return None, f"排除重复后无法同时满足科目 {counts} 和难度 {levels}。"
        hits, ids = states[goal]
        if minimum and hits < int(minimum[1]):
            return None, f"在科目和难度配额内最多可选 {hits} 道错题，要求至少 {minimum[1]} 道。"
    elif scores and set(types) == {"单选题", "综合题"} and not (levels or counts):
        unit = re.search(r"(?:单项选择题|单选题)每题(\d+)分", task)
        if not unit or not int(unit[1]):
            return None, "缺少单选题每题分值，无法核实各科分数。"
        per = int(unit[1])
        # Allocate counts proportionally, then distribute residual points within each subject.
        for kind in ("单选题", "综合题"):
            allocation = dict.fromkeys(scores, 0)
            if types[kind] > len(candidates):
                return None, f"{kind}要求 {types[kind]} 题，候选总数只有 {len(candidates)}。"
            for _ in range(types[kind]):
                subject = max(scores, key=lambda s: scores[s] / (allocation[s] + 1))
                allocation[subject] += 1
            for subject, n in allocation.items():
                pool = [q for q in candidates if catalog[q]["subject"] == subject and catalog[q]["type"] == kind]
                if len(pool) < n:
                    return None, f"当前分配需要{subject}{kind} {n} 道，可选 {len(pool)} 道。"
                residual = scores[subject] - sum(points[q] for q in ids if catalog[q]["subject"] == subject)
                if kind == "综合题" and not n and residual:
                    return None, f"{subject}剩余 {residual} 分，当前题型分配无法覆盖。"
                for i, q in enumerate(pool[:n]):
                    points[q] = per if kind == "单选题" else residual // n + int(i < residual % n)
                    if not 1 <= points[q] <= 100:
                        return None, f"{subject}单题分值超出 1 至 100 分范围。"
                    ids.append(q)
        for label, value in re.findall(r"(总分|综合应用题共|综合题共|单项选择题每题\d+分，共|单选题每题\d+分，共)(\d+)分", task):
            actual = sum(v for q, v in points.items() if label == "总分" or catalog[q]["type"] == ("单选题" if "选" in label else "综合题"))
            if actual != int(value):
                return None, f"{label}要求 {value} 分，按各科分配实际 {actual} 分。"
    else:
        return None, "尚无法同时核实以下配额：" + str([x for x in request if x])
    if total and len(ids) != int(total[1]):
        return None, f"要求 {total[1]} 道，配额合计 {len(ids)} 道。"
    paper = {"operation": "create", "title": title[1] if title else "、".join(counts or scores) + "练习",
             "questionIds": ids}
    if points:
        paper["settings"] = {"points": points}
    return paper, None
