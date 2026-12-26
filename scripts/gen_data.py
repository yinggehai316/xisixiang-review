# -*- coding: utf-8 -*-
"""从 data/bank.json 与 data/content.json 生成 js/data.js。

用法（在仓库根目录）：
    python scripts/gen_data.py

规则：
- 分章练习：每讲题目按「单选 → 多选 → 判断 → 填空」排序后每 30 题切一块；
- 题型专项：每题型的题池按固定种子随机抽最多 40 / 48 / 40 / 40 题；
- 综合卷：按 单选14 + 多选5 + 判断8 + 填空3 抽 3 套，限时 45 分钟；
- 验收卷：45 题（单选 25×2 分 + 多选 10×3 分 + 判断 10×2 分 = 100 分），限时 90 分钟。
"""
import json
import os
import random

BASE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(BASE)
DATA = os.path.join(REPO, "data")

content = json.load(open(os.path.join(DATA, "content.json"), encoding="utf-8"))
bank = json.load(open(os.path.join(DATA, "bank.json"), encoding="utf-8"))

for i, q in enumerate(bank):
    q["idx"] = i


def seed_rng(seed):
    return random.Random(seed)


def sample(lst, n, seed):
    r = seed_rng(seed)
    lst = list(lst)
    r.shuffle(lst)
    return lst[:n]


TYPE_ORDER = {"single": 0, "multi": 1, "judge": 2, "fill": 3}

sets = []
# 分章练习
for lec in content["lectures"]:
    qs = [q for q in bank if q["l"] == lec["no"]]
    qs.sort(key=lambda q: (TYPE_ORDER[q["t"]], q["idx"]))
    chunks = [qs[i:i + 30] for i in range(0, len(qs), 30)] or [[]]
    for ci, chunk in enumerate(chunks):
        suffix = "" if len(chunks) == 1 else f" · 专项{['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][ci]}"
        sets.append(dict(
            id=f"l{lec['no']}" + ("" if ci == 0 else f"-{ci + 1}"),
            group="chapter", lec=lec["no"],
            title=f"第{lec['no']}讲 {lec['short']}{suffix}",
            sub=f"{len(chunk)} 题 · 分章练习",
            desc=lec["line"],
            qids=[q["id"] for q in chunk],
        ))

# 题型专项
for t, name, cap in [("single", "单选专项", 40), ("multi", "多选专项", 48), ("judge", "判断专项", 40), ("fill", "填空专项", 40)]:
    qs = [q for q in bank if q["t"] == t]
    chosen = sample(qs, min(cap, len(qs)), 100 + len(qs))
    sets.append(dict(
        id=f"t-{t}", group="type",
        title=name, sub=f"{len(chosen)} 题 · 题型专练",
        desc={
            "single": "四个选项，一个正确答案。基础分主要靠它。",
            "multi": "多选少选都不得分，宁缺毋滥。",
            "judge": "判断表述对错，注意偷换概念和绝对化表述。",
            "fill": "看题回忆，点“显示答案”自评。",
        }[t],
        qids=[q["id"] for q in chosen],
    ))

# 综合卷
for mi in range(3):
    seed = 700 + mi
    picks = []
    picks += sample([q for q in bank if q["t"] == "single"], 14, seed + 1)
    picks += sample([q for q in bank if q["t"] == "multi"], 5, seed + 2)
    picks += sample([q for q in bank if q["t"] == "judge"], 8, seed + 3)
    picks += sample([q for q in bank if q["t"] == "fill"], 3, seed + 4)
    picks.sort(key=lambda q: (TYPE_ORDER[q["t"]], q["idx"]))
    sets.append(dict(
        id=f"mix{mi + 1}", group="mix",
        title=f"综合卷{['一', '二', '三'][mi]}",
        sub="30 题 · 单选14 · 多选5 · 判断8 · 填空3",
        desc="按期末卷面结构混合抽题，限时 45 分钟自测。",
        time=45,
        qids=[q["id"] for q in picks],
    ))

# 验收卷
def make_exam(eid, title, desc, allowed, seed):
    pool = [q for q in bank if q["t"] in ("single", "multi", "judge")]
    rng = seed_rng(seed)

    def pick(t, n):
        inr = [q for q in pool if q["t"] == t and q["l"] in allowed]
        out = [q for q in pool if q["t"] == t and q["l"] not in allowed]
        rng.shuffle(inr)
        rng.shuffle(out)
        return (inr + out)[:n]

    qs = pick("single", 25) + pick("multi", 10) + pick("judge", 10)
    order = {"single": 0, "multi": 1, "judge": 2}
    qs.sort(key=lambda q: (order[q["t"]], q["idx"]))
    return dict(id=eid, title=title, desc=desc, time=90, total=100,
                score={"single": 2, "multi": 3, "judge": 2},
                qids=[q["id"] for q in qs])


exams = [
    make_exam("v1", "验收卷一", "范围：第 1–8 讲｜总论、总任务、党的领导、人民立场、发展理念与改革", set(range(1, 9)), 11),
    make_exam("v2", "验收卷二", "范围：第 9–16 讲｜文化、民生、生态、国防、安全、一国两制、外交、党建", set(range(9, 17)), 22),
    make_exam("v3", "验收卷三", "范围：全 16 讲｜按期末题型重新组卷", set(range(1, 17)), 33),
    make_exam("v4", "验收卷四", "范围：全 16 讲｜第四套全新组合，查漏补缺", set(range(1, 17)), 44),
]

data = dict(
    meta=dict(
        title="习思想考前速成",
        subtitle="习近平新时代中国特色社会主义思想概论 · 期末复习",
        count=len(bank),
        lectureCount=len(content["lectures"]),
        essayCount=len(content["essays"]),
        updated="2026-12-26",
    ),
    lectures=content["lectures"],
    essays=content["essays"],
    bank=bank,
    sets=sets,
    exams=exams,
)

js = (
    "/* 自动生成：请勿手改；源数据见 data/，生成脚本 scripts/gen_data.py */\n"
    "window.XI_DATA = "
    + json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    + ";\n"
)
out = os.path.join(REPO, "js", "data.js")
os.makedirs(os.path.dirname(out), exist_ok=True)
open(out, "w", encoding="utf-8", newline="\n").write(js)

from collections import Counter  # noqa: E402

print("questions", len(bank), Counter(q["t"] for q in bank))
print("sets", len(sets), Counter(s["group"] for s in sets))
print("exams", [(e["id"], len(e["qids"])) for e in exams])
print("data.js bytes", os.path.getsize(out))
