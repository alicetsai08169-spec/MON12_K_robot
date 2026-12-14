# 機器人大亂鬥（Flask + Three.js）

## 資料夾
```
robot-brawl/
├─ app.py            Flask API（開局／取狀態／提交動作／重開）
├─ rules.py          純規則模組（可單獨測試）
├─ requirements.txt  render.yaml  .gitignore
├─ templates/index.html
├─ static/  style.css（HUD）  scene.js（場景、模型、動畫、鏡頭）  ui.js（HUD、API、事件演出）
└─ tests/test_rules.py
```

## Windows 啟動
```
pip install -r requirements.txt
py app.py
```
瀏覽器開 http://localhost:5000 。測試：`py -m unittest discover -s tests`

## 操作
空白鍵或按鈕擲骰；問題事件輸入英文答案（可按「清除」）；右側按鈕切換全景／俯視、自動運鏡、低效能、跳過動畫、查看規則。可拖曳旋轉、滾輪縮放。

## 規則來源與差異
目前只有原始 Python 程式，沒有報告，因此以下皆為「依程式行為」，待組員確認：
| 項目 | 目前做法（來源：原程式） | 待確認 |
|---|---|---|
| 休息疊加 | 新的休息回合直接覆蓋（不疊加） | 內鬥3回合與病毒是否疊加 |
| 8回合結束 | 每位玩家都行動滿8次；依距離排名 | 同距離目前並列第一 |
| 更新事件 | 休息1回合或退4格，只付一種代價 | — |
| 超過終點 | 位置上限50 | — |

## 版本與重送保護
每個動作帶 `v`（狀態版本）與 `aid`（動作識別碼）：過期的 `v` 回 409 並附最新狀態；相同 `aid` 回傳同一份結果、不重複執行。
本遊戲唯一的隱藏資訊是題目答案，只存在伺服器，因此不需要交棒遮罩。

## 尚未完成／未驗證
- 尚未用 Playwright／Chrome 實際操作與截圖（1280×720、390×844 可讀性、三個事件畫面、結算畫面）。
- 尚未做快速連點、跳過動畫與切視角的手動壓力測試。
- 外部素材：未使用，模型與材質皆為程序化產生；Three.js 由 cdnjs 載入（MIT）。
