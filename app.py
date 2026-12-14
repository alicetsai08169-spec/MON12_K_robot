"""Flask API：開局、取狀態、提交動作、重開。狀態與隨機都在伺服器。"""
import os

from flask import Flask, jsonify, request, send_from_directory

import rules

app = Flask(__name__)
GAMES = {}


def err(msg, code=400, g=None):
    body = {"error": msg}
    if g:
        body["state"] = rules.public(g, events=False)
    return jsonify(body), code


def store(g):
    GAMES[g["id"]] = g
    if len(GAMES) > 200:
        GAMES.pop(next(iter(GAMES)))
    return jsonify(rules.public(g))


@app.route("/")
def index():
    return send_from_directory(app.root_path + "/templates", "index.html")


@app.post("/api/new")
def new():
    b = request.get_json(silent=True) or {}
    seed = b.get("seed", os.environ.get("ROBOT_SEED"))  # 測試用固定亂數種子
    try:
        return store(rules.new_game(b.get("names", []), seed))
    except rules.RuleError as e:
        return err(str(e))


@app.get("/api/state/<gid>")
def state(gid):
    g = GAMES.get(gid)
    return jsonify(rules.public(g, events=False)) if g else err("找不到遊戲", 404)


@app.post("/api/action")
def action():
    b = request.get_json(silent=True) or {}
    g = GAMES.get(b.get("id"))
    if not g:
        return err("找不到遊戲", 404)
    if b.get("aid") and b.get("aid") == g["last_aid"]:
        return jsonify(g["last_resp"])            # 重送：回傳同一份結果，不重複執行
    if b.get("v") != g["version"]:
        return err("畫面已過期，已同步最新狀態", 409, g)
    g["events"] = []
    try:
        t = b.get("type")
        if t == "roll":
            rules.roll(g)
        elif t == "answer":
            rules.answer(g, b.get("answer", ""))
        elif t == "choice":
            rules.choose(g, b.get("choice"))
        else:
            raise rules.RuleError("未知的操作")
    except rules.RuleError as e:
        return err(str(e), 400, g)
    g["version"] += 1
    g["last_aid"], g["last_resp"] = b.get("aid"), rules.public(g)
    return jsonify(g["last_resp"])


@app.post("/api/restart")
def restart():
    g = GAMES.get((request.get_json(silent=True) or {}).get("id"))
    if not g:
        return err("找不到遊戲", 404)
    return store(rules.new_game(g["names"]))


if __name__ == "__main__":
    app.run(debug=True, port=5000)
