import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app as webapp  # noqa: E402
import rules  # noqa: E402


class Fixed:
    """固定骰序／牌序，方便測試。"""
    def __init__(self, ints=(), picks=()):
        self.i, self.c = list(ints), list(picks)

    def randint(self, a, b):
        return self.i.pop(0) if self.i else 1

    def choice(self, seq):
        return self.c.pop(0) if self.c else seq[0]


def game():
    g = rules.new_game(["A", "B", "C"], seed=1)
    g["rng"] = Fixed()
    return g


class RuleTests(unittest.TestCase):
    def test_rest_consumes_turn_and_recovers(self):
        g = game()
        g["rng"] = Fixed([1, 2])
        g["players"][1]["skip"] = 1
        rules.roll(g)
        self.assertEqual(g["turn"], 2)
        self.assertEqual(g["players"][1]["skip"], 0)
        self.assertEqual(g["phase"], "roll")

    def test_update_choice_pays_only_one_cost(self):
        for c, pos, skip in (("1", 10, 1), ("2", 6, 0)):
            g = game()
            g["phase"], g["players"][0]["position"] = "choice", 10
            rules.choose(g, c)
            self.assertEqual((g["players"][0]["position"], g["players"][0]["skip"]), (pos, skip))

    def test_last_round_everyone_acts_eight_times(self):
        old, rules.EVENT_POSITIONS = rules.EVENT_POSITIONS, []
        try:
            g = game()
            while g["phase"] != "over":
                rules.roll(g)
            moves = [e["p"] for e in g["events"] if e["t"] == "move"]
            for p in g["players"]:
                self.assertEqual(moves.count(p["name"]), 8)
            self.assertEqual(len(g["winners"]), 3)       # 同距離並列第一
        finally:
            rules.EVENT_POSITIONS = old

    def test_fullwidth_answer_is_accepted(self):
        g = game()
        g["phase"], g["pending"] = "question", {"q": "?", "a": "def"}
        rules.answer(g, "ＤＥＦ ")
        self.assertEqual(g["players"][0]["position"], 3)

    def test_wrong_phase_is_rejected(self):
        with self.assertRaises(rules.RuleError):
            rules.answer(game(), "def")


class ApiTests(unittest.TestCase):
    def test_duplicate_and_stale_actions(self):
        c = webapp.app.test_client()
        s = c.post("/api/new", json={"names": ["A", "B", "C"], "seed": 7}).get_json()
        body = {"id": s["id"], "v": 0, "aid": "x1", "type": "roll"}
        r1 = c.post("/api/action", json=body)
        r2 = c.post("/api/action", json=body)
        self.assertEqual(r1.get_json(), r2.get_json())
        self.assertEqual(r1.get_json()["version"], 1)
        stale = c.post("/api/action", json={**body, "aid": "x2"})
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.get_json()["state"]["version"], 1)


if __name__ == "__main__":
    unittest.main()
