"""機器人大亂鬥：純規則模組（不依賴 Flask，可單獨測試）。
規則來源：原始 Python 程式（目前沒有報告可對照，差異見 README）。"""
import random
import unicodedata
import uuid

RULES_VERSION = "程式原始行為 v1（尚無報告可對照）"
FINISH_LINE = 50
MAX_ROUNDS = 8
EVENT_POSITIONS = [5, 10, 15, 20, 25]
QUESTIONS = [
    ("Python使用什麼關鍵字定義函式？", "def"),
    ("Python中，不等於的符號是什麼？", "!="),
    ("產生隨機數字需要使用哪個模組？", "random"),
]
CARD_NAMES = {"question": "問題事件", "conflict": "機器人內鬥",
              "virus": "網路病毒", "update": "更新機器人"}
LEGAL = {"roll": ["roll"], "question": ["answer"],
         "choice": ["choice1", "choice2"], "over": ["restart"]}


class RuleError(Exception):
    pass


def _ev(g, text, **kw):
    g["log"].append(text)
    g["events"].append({"text": text, **kw})


def _clean_names(names):
    out, seen = [], set()
    for i, n in enumerate(names):
        n = str(n).strip()[:12] or f"玩家{i + 1}"
        while n in seen:
            n += "'"
        seen.add(n)
        out.append(n)
    return out


def _order(rng, names):
    rolls = {n: rng.randint(1, 6) for n in names}
    while len(set(rolls.values())) < len(names):
        for n in names:
            if list(rolls.values()).count(rolls[n]) > 1:
                rolls[n] = rng.randint(1, 6)
    return sorted(names, key=lambda n: -rolls[n]), rolls


def new_game(names, seed=None):
    if not 3 <= len(names) <= 4:
        raise RuleError("請輸入3或4位玩家")
    rng = random.Random(seed)
    clean = _clean_names(names)
    ordered, rolls = _order(rng, clean)
    g = {"id": uuid.uuid4().hex[:10], "names": clean, "rng": rng, "version": 0,
         "round": 1, "turn": 0, "phase": "roll", "last": None, "winners": [],
         "pending": {}, "log": [], "events": [], "ranking": [],
         "last_aid": None, "last_resp": None,
         "players": [{"name": n, "position": 0, "skip": 0, "rest_why": None}
                     for n in ordered]}
    _ev(g, "擲骰決定順序：" + "、".join(f"{n}({rolls[n]})" for n in ordered), t="order")
    _ev(g, "—— 第1回合 ——", t="round", n=1)
    return g


def _cur(g):
    return g["players"][g["turn"]]


def _need(g, phase):
    if g["phase"] != phase:
        raise RuleError("現在不能執行這個操作")


def _rest(g, p, n, why):
    # 保留原程式行為：直接覆蓋剩餘休息回合，不疊加（待組員確認）
    p["skip"], p["rest_why"] = n, why
    _ev(g, f"{p['name']} 休息{n}回合", t="rest", p=p["name"], n=n, why=why)


def _shift(g, p, delta, why):
    a = p["position"]
    b = max(0, min(FINISH_LINE, a + delta))
    p["position"] = b
    sign = f"+{b - a}" if b >= a else str(b - a)
    _ev(g, f"{p['name']} {why}：第{a}格 → 第{b}格（{sign}）",
        t="forward" if delta > 0 else "back", p=p["name"], a=a, b=b)


def roll(g):
    _need(g, "roll")
    p = _cur(g)
    d1, d2 = g["rng"].randint(1, 6), g["rng"].randint(1, 6)
    a = p["position"]
    b = min(FINISH_LINE, a + d1 + d2)
    p["position"] = b
    g["last"] = {"player": p["name"], "dice": [d1, d2]}
    _ev(g, f"{p['name']} 擲出 {d1}+{d2}={d1 + d2}，第{a}格 → 第{b}格（+{b - a}）",
        t="move", p=p["name"], a=a, b=b, dice=[d1, d2])
    if b in EVENT_POSITIONS:
        _draw(g, p)
    else:
        _advance(g)


def _draw(g, p):
    kind = g["rng"].choice(["question", "conflict", "virus", "update"])
    _ev(g, f"{p['name']} 抽到事件卡：{CARD_NAMES[kind]}", t="card", p=p["name"], kind=kind)
    if kind == "question":
        q, a = g["rng"].choice(QUESTIONS)
        g["pending"], g["phase"] = {"q": q, "a": a}, "question"
        return
    if kind == "conflict":
        _rest(g, p, 3, "conflict")
    elif kind == "virus":
        pt = g["rng"].randint(1, 6)
        hit = pt <= 3
        _ev(g, f"病毒檢測骰子{pt}點，" + ("感染病毒！" if hit else "成功抵抗！"),
            t="virus", p=p["name"], die=pt, hit=hit)
        if hit:
            _rest(g, p, 1, "virus")
    else:
        g["phase"] = "choice"
        return
    _advance(g)


def answer(g, text):
    _need(g, "question")
    p = _cur(g)
    norm = lambda t: unicodedata.normalize("NFKC", str(t)).strip().lower()
    correct = g["pending"]["a"]
    if norm(text) == norm(correct):
        _shift(g, p, 3, "答對了")
    else:
        _shift(g, p, -2, f"答錯了（正確答案：{correct}）")
    g["pending"] = {}
    _advance(g)


def choose(g, c):
    _need(g, "choice")
    p = _cur(g)
    if str(c) not in ("1", "2"):
        raise RuleError("請選擇休息一回合或退四格")
    _ev(g, f"{p['name']} 的更新模組插合完成", t="module", p=p["name"])
    if str(c) == "1":
        _rest(g, p, 1, "update")
    else:
        _shift(g, p, -4, "更新後退")
    _advance(g)


def _ranking(g):
    out, prev, rank = [], None, 0
    for i, p in enumerate(sorted(g["players"], key=lambda p: -p["position"])):
        if p["position"] != prev:
            rank = i + 1
        out.append({"name": p["name"], "position": p["position"], "rank": rank})
        prev = p["position"]
    return out


def _end(g, winners, text):
    g["phase"], g["winners"], g["ranking"] = "over", winners, _ranking(g)
    _ev(g, text, t="end", winners=winners)


def _advance(g):
    w = next((p for p in g["players"] if p["position"] >= FINISH_LINE), None)
    if w:
        return _end(g, [w["name"]], f"🏆 {w['name']} 抵達終點，獲勝！")
    while True:
        g["turn"] += 1
        if g["turn"] >= len(g["players"]):
            g["turn"] = 0
            g["round"] += 1
            if g["round"] > MAX_ROUNDS:
                ws = [r["name"] for r in _ranking(g) if r["rank"] == 1]
                return _end(g, ws, "8回合結束，最接近終點：" + "、".join(ws)
                            + ("（並列）" if len(ws) > 1 else ""))
            _ev(g, f"—— 第{g['round']}回合 ——", t="round", n=g["round"])
        p = _cur(g)
        if p["skip"] > 0:
            p["skip"] -= 1
            if p["skip"] == 0:
                p["rest_why"] = None
            _ev(g, f"{p['name']} 休息一回合（還剩{p['skip']}回合）", t="skipturn", p=p["name"])
            continue
        g["phase"] = "roll"
        return


def public(g, events=True):
    return {"id": g["id"], "version": g["version"], "players": [dict(p) for p in g["players"]],
            "round": g["round"], "turn": g["turn"], "phase": g["phase"],
            "legal": LEGAL[g["phase"]], "last": g["last"],
            "question": g["pending"].get("q") if g["phase"] == "question" else None,
            "winners": g["winners"], "ranking": g["ranking"], "log": g["log"][-40:],
            "events": g["events"] if events else [], "finish": FINISH_LINE,
            "event_positions": EVENT_POSITIONS, "max_rounds": MAX_ROUNDS,
            "rules_version": RULES_VERSION}
