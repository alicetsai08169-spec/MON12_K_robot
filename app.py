import random
import uuid

from flask import Flask, jsonify, request, send_from_directory

app = Flask(__name__)

FINISH_LINE = 50
MAX_ROUNDS = 8
EVENT_POSITIONS = [5, 10, 15, 20, 25]
QUESTIONS = [
    ("Python使用什麼關鍵字定義函式？", "def"),
    ("Python中，不等於的符號是什麼？", "!="),
    ("產生隨機數字需要使用哪個模組？", "random"),
]
GAMES = {}  # game_id -> 遊戲狀態（記憶體，需搭配單一 worker）


def log(g, msg):
    g["log"].append(msg)


def decide_order(names):
    rolls = {n: random.randint(1, 6) for n in names}
    while len(set(rolls.values())) < len(names):
        for n in names:
            if list(rolls.values()).count(rolls[n]) > 1:
                rolls[n] = random.randint(1, 6)
    return sorted(names, key=lambda n: -rolls[n]), rolls


def public(g):
    return {
        "id": g["id"], "players": g["players"], "round": g["round"],
        "turn": g["turn"], "phase": g["phase"], "last": g["last"],
        "question": g["pending"].get("q") if g["phase"] == "question" else None,
        "winner": g["winner"], "log": g["log"][-40:],
        "finish": FINISH_LINE, "events": EVENT_POSITIONS,
        "max_rounds": MAX_ROUNDS,
    }


def current(g):
    return g["players"][g["turn"]]


def advance(g):
    """結束當前玩家回合：判斷勝負、換人、處理暫停與回合數。"""
    winner = next((p for p in g["players"] if p["position"] >= FINISH_LINE), None)
    if winner:
        g["phase"], g["winner"] = "over", winner["name"]
        log(g, f"🏆 恭喜 {winner['name']} 獲勝！")
        return
    while True:
        g["turn"] += 1
        if g["turn"] >= len(g["players"]):
            g["turn"] = 0
            g["round"] += 1
            if g["round"] > MAX_ROUNDS:
                g["phase"] = "over"
                best = max(g["players"], key=lambda p: p["position"])
                g["winner"] = best["name"]
                log(g, f"8回合結束，{best['name']} 距離終點最近，排名第一！")
                return
            log(g, f"—— 第{g['round']}回合 ——")
        p = current(g)
        if p["skip"] > 0:
            p["skip"] -= 1
            log(g, f"{p['name']} 暫停一回合（還剩{p['skip']}回合）")
            continue
        g["phase"] = "roll"
        return


def back(p, n):
    p["position"] = max(0, p["position"] - n)


def draw_event(g, p):
    event = random.choice(["question", "conflict", "virus", "update"])
    if event == "question":
        q, a = random.choice(QUESTIONS)
        g["pending"] = {"q": q, "a": a}
        g["phase"] = "question"
        log(g, "【問題事件】答對前進3格，答錯後退2格")
        return
    if event == "conflict":
        p["skip"] = 3
        log(g, f"【機器人內鬥】{p['name']} 暫停3回合！")
    elif event == "virus":
        pt = random.randint(1, 6)
        if pt <= 3:
            p["skip"] = 1
            log(g, f"【網路病毒】檢測骰子{pt}點，感染病毒，暫停1回合！")
        else:
            log(g, f"【網路病毒】檢測骰子{pt}點，成功抵抗！")
    else:
        g["phase"] = "choice"
        log(g, "【更新機器人】請選擇：暫停1回合，或後退4格")
        return
    advance(g)


def get_game():
    g = GAMES.get((request.get_json(silent=True) or {}).get("id"))
    return g


@app.route("/")
def index():
    return send_from_directory(app.root_path + "/templates", "index.html")


@app.post("/api/new")
def new_game():
    names = (request.get_json(silent=True) or {}).get("names", [])
    if not 3 <= len(names) <= 4:
        return jsonify(error="請輸入3或4位玩家"), 400
    clean, seen = [], set()
    for i, n in enumerate(names):
        n = str(n).strip()[:12] or f"玩家{i+1}"
        while n in seen:
            n += "'"
        seen.add(n)
        clean.append(n)
    ordered, rolls = decide_order(clean)
    g = {
        "id": uuid.uuid4().hex[:10], "round": 1, "turn": 0, "phase": "roll",
        "last": None, "winner": None, "pending": {}, "log": [],
        "players": [{"name": n, "position": 0, "skip": 0} for n in ordered],
    }
    log(g, "擲骰決定順序：" + "、".join(f"{n}({rolls[n]})" for n in ordered))
    log(g, "—— 第1回合 ——")
    GAMES[g["id"]] = g
    if len(GAMES) > 200:  # 避免記憶體無限增長
        GAMES.pop(next(iter(GAMES)))
    return jsonify(public(g))


@app.post("/api/roll")
def roll():
    g = get_game()
    if not g or g["phase"] != "roll":
        return jsonify(error="現在不能擲骰"), 400
    p = current(g)
    d1, d2 = random.randint(1, 6), random.randint(1, 6)
    p["position"] = min(FINISH_LINE, p["position"] + d1 + d2)
    g["last"] = {"player": p["name"], "dice": [d1, d2]}
    log(g, f"{p['name']} 擲出 {d1}+{d2}={d1+d2}，移動到第{p['position']}格")
    if p["position"] in EVENT_POSITIONS:
        draw_event(g, p)
    else:
        advance(g)
    return jsonify(public(g))


@app.post("/api/answer")
def answer():
    g = get_game()
    if not g or g["phase"] != "question":
        return jsonify(error="現在沒有問題"), 400
    p = current(g)
    given = str((request.get_json() or {}).get("answer", ""))
    correct = g["pending"]["a"]
    if given.strip().lower() == correct.lower():
        p["position"] = min(FINISH_LINE, p["position"] + 3)
        log(g, "答對了！前進3格！")
    else:
        back(p, 2)
        log(g, f"答錯了！正確答案是 {correct}，後退2格！")
    g["pending"] = {}
    advance(g)
    return jsonify(public(g))


@app.post("/api/choice")
def choice():
    g = get_game()
    if not g or g["phase"] != "choice":
        return jsonify(error="現在不能選擇"), 400
    p = current(g)
    if str((request.get_json() or {}).get("choice")) == "1":
        p["skip"] = 1
        log(g, f"{p['name']} 選擇暫停1回合")
    else:
        back(p, 4)
        log(g, f"{p['name']} 選擇後退4格")
    advance(g)
    return jsonify(public(g))


if __name__ == "__main__":
    app.run(debug=True, port=5000)
