"use strict";
// HUD、API 與事件演出順序
const $=id=>document.getElementById(id);
const esc=t=>String(t).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const FACE="⚀⚁⚂⚃⚄⚅",WHY={virus:"病毒",conflict:"內鬥",update:"更新"},PHASE={roll:"擲骰",question:"答題",choice:"選擇更新",over:"結算"};
let boardBuilt=false,busy=false,nameCount=3,lastDice=null,lastResult="",rollTimer=null,toastTimer=null;
const uid=()=>Math.random().toString(36).slice(2)+Date.now().toString(36);

async function api(path,body){
  const r=await fetch(path,{method:body?"POST":"GET",headers:{"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
  const d=await r.json();
  if(!r.ok){const e=new Error(d.error||"發生錯誤");e.state=d.state;throw e}
  return d;
}
function toast(t){const el=$("toast");el.textContent=t;el.classList.add("on");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("on"),1800)}
function logLine(t){const d=document.createElement("div");d.textContent=t;$("logbox").appendChild(d);$("logbox").scrollTop=1e6}

// ----- 設定畫面 -----
function drawNames(){
  const old=[...document.querySelectorAll("#names input")].map(i=>i.value);$("names").innerHTML="";
  for(let i=0;i<nameCount;i++){const row=document.createElement("div");row.className="row";
    row.innerHTML=`<span class="sym" style="color:${CSS[i]}">${SYMS[i]}</span><input maxlength="12" placeholder="第${i+1}位玩家名稱">`;
    row.querySelector("input").value=old[i]||"";$("names").appendChild(row)}
  $("addp").hidden=nameCount>=4;
}
$("addp").onclick=()=>{nameCount=4;drawNames()};
$("start").onclick=async()=>{
  const names=[...document.querySelectorAll("#names input")].map((i,k)=>i.value.trim()||`玩家${k+1}`);
  try{startGame(await api("/api/new",{names}))}catch(e){toast(e.message)}
};
drawNames();

function startGame(s){
  if(!boardBuilt){buildBoard(s.event_positions,s.finish);boardBuilt=true}   // 只建立一次棋盤格
  G=s;buildRobots(s.players);snapAll(s);resetIntro();lastDice=null;lastResult=s.log[s.log.length-1]||"";
  $("setup").hidden=true;$("hud").hidden=false;$("modal").hidden=true;$("logbox").innerHTML="";s.log.forEach(logLine);renderHUD();
}

// ----- HUD -----
function statusOf(p){return p.skip>0?`休息 ${p.skip} 回合（${WHY[p.rest_why]||""}）`:"運作正常"}
function renderHUD(){
  if(!G)return;const s=G,cur=s.players[s.turn],ci=robots[cur.name].idx;
  $("top").innerHTML=`<b>第 ${Math.min(s.round,s.max_rounds)} / ${s.max_rounds} 回合</b>　流程：${PHASE[s.phase]}<div class="bar"><i style="width:${Math.min(s.round,s.max_rounds)/s.max_rounds*100}%"></i></div>`;
  $("players").innerHTML=s.players.map(p=>{const i=robots[p.name].idx,on=s.phase!=="over"&&p===cur,lamp=p.skip>0?(p.rest_why==="virus"?"virus":"rest"):"";
    return `<div class="pc" style="border-color:${on?CSS[i]:""}"><div class="r1"><span class="sym" style="color:${CSS[i]}">${SYMS[i]}</span>${esc(p.name)}<span class="lamp ${lamp}"></span><small>${p.position} / ${s.finish}</small></div><div class="bar"><i style="width:${p.position/s.finish*100}%;background:${CSS[i]}"></i></div><div class="st">${statusOf(p)}</div></div>`}).join("");
  const [d1,d2]=lastDice||[0,0],f=n=>n?FACE[n-1]:"⚀";
  const legal={roll:"可用操作：擲兩顆骰子（空白鍵）",question:"可用操作：輸入答案後送出",choice:"可用操作：休息一回合／退四格",over:"可用操作：再玩一次"}[s.phase];
  $("action").innerHTML=`<div class="phase">輪到 <b style="color:${CSS[ci]}">${SYMS[ci]} ${esc(cur.name)}</b>　流程：${PHASE[s.phase]}</div>
    <div class="dice"><i id="d1">${f(d1)}</i><i id="d2">${f(d2)}</i></div>
    <div class="result" aria-live="polite">${esc(lastResult)}</div>
    <div class="legal">${busy?"演出進行中，操作已鎖定（可按「跳過動畫」）":legal}</div>
    ${s.phase==="roll"?`<button id="roll" ${busy?"disabled":""}>🎲 擲兩顆骰子</button>`:""}`;
  if($("roll"))$("roll").onclick=()=>act("roll");
  renderModal();
}
function renderModal(){
  const m=$("modal"),s=G,cur=s.players[s.turn];
  if(busy||!["question","choice","over"].includes(s.phase)){if(!m.dataset.rules)m.hidden=true;return}
  if(m.dataset.rules)return;
  m.hidden=false;
  if(s.phase==="question"){
    m.innerHTML=`<div class="card"><span class="tag">問題事件</span><h2>${esc(cur.name)}</h2><div class="q">${esc(s.question)}</div>
      <input id="ans" lang="en" inputmode="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="輸入答案（英文）">
      <div style="margin-top:8px"><button class="ghost" id="clr">清除</button><button id="send">送出答案</button></div>
      <div class="legal">答對前進3格，答錯後退2格</div></div>`;
    const inp=$("ans"),go=()=>act("answer",{answer:inp.value.normalize("NFKC").trim()});
    $("clr").onclick=()=>{inp.value="";inp.focus()};$("send").onclick=go;
    inp.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)go();if(e.key==="Escape")inp.value=""};setTimeout(()=>inp.focus(),50);
  }else if(s.phase==="choice"){
    m.innerHTML=`<div class="card"><span class="tag">更新機器人</span><h2>${esc(cur.name)}，請選擇</h2><div class="legal">只會執行其中一種代價</div>
      <button class="big" id="c1">⏸ 休息一回合</button><button class="big alt" id="c2">⏪ 退四格</button></div>`;
    $("c1").onclick=()=>act("choice",{choice:"1"});$("c2").onclick=()=>act("choice",{choice:"2"});
  }else{
    const w=s.winners,medal=r=>r===1?"🥇":r===2?"🥈":r===3?"🥉":r;
    m.innerHTML=`<div class="card"><h1>${w.length===1?`🏆 ${esc(w[0])} 獲勝！`:`🤝 並列第一：${w.map(esc).join("、")}`}</h1>`+
      s.ranking.map(r=>`<div class="rk"><span>${medal(r.rank)}</span><b style="color:${CSS[robots[r.name].idx]}">${esc(r.name)}</b><small>第${r.position}格・距離終點${s.finish-r.position}格</small></div>`).join("")+
      `<button class="big" id="again">再玩一次</button><button class="big ghost" id="seeboard">先看最終棋面</button></div>`;
    $("again").onclick=async()=>{try{startGame(await api("/api/restart",{id:G.id}))}catch(e){toast(e.message)}};
    $("seeboard").onclick=()=>{m.hidden=true};
  }
}

// ----- 動作與演出 -----
function startDiceRoll(){const f=()=>FACE[Math.floor(Math.random()*6)];document.querySelector(".dice")?.classList.add("rolling");
  rollTimer=setInterval(()=>{if($("d1")){$("d1").textContent=f();$("d2").textContent=f()}},90)}
function stopDiceRoll(){clearInterval(rollTimer);document.querySelector(".dice")?.classList.remove("rolling")}

async function act(type,extra={}){
  if(busy||!G||G.phase==="over")return;
  busy=true;skipAnim=false;renderHUD();
  try{
    let res;
    const call=()=>api("/api/action",{id:G.id,v:G.version,aid:uid(),type,...extra});
    if(type==="roll"){startDiceRoll();[res]=await Promise.all([call(),sleep(1100)]);stopDiceRoll()}else res=await call();
    await play(res);
  }catch(e){stopDiceRoll();if(e.state){G=e.state;snapAll(G)}toast(e.message)}      // 失敗：以伺服器權威狀態恢復
  finally{busy=false;skipAnim=false;renderHUD()}
}
async function play(res){
  for(const e of res.events){
    logLine(e.text);lastResult=e.text;if(e.dice){lastDice=e.dice}
    if(["move","forward","back","virus","module","card"].includes(e.t)){
      const rn=$("action").querySelector(".result");if(rn)rn.textContent=e.text;
      if(e.dice&&$("d1")){$("d1").textContent=FACE[e.dice[0]-1];$("d2").textContent=FACE[e.dice[1]-1]}}
    switch(e.t){
      case"move":await sleep(350);await walk(e.p,e.a,e.b);break;
      case"forward":case"back":await walk(e.p,e.a,e.b);break;
      case"card":pulse(e.p);toast(e.text);await sleep(750);break;
      case"virus":e.hit?await virusFx(e.p):await sleep(500);break;
      case"module":await moduleFx(e.p);break;
      case"skipturn":pulse(e.p);await sleep(450);break;
    }
  }
  G=res;snapAll(res);if(res.last)lastDice=res.last.dice;
}

// ----- 控制列 -----
const pressed=(id,v)=>$(id).setAttribute("aria-pressed",v);
$("vIso").onclick=()=>{setView("iso");pressed("vIso",true);pressed("vTop",false)};
$("vTop").onclick=()=>{setView("top");pressed("vTop",true);pressed("vIso",false)};
$("bAuto").onclick=()=>{autoCam=!autoCam;$("bAuto").textContent="自動運鏡："+(autoCam?"開":"關");pressed("bAuto",autoCam)};
$("bLow").onclick=()=>{setLow(!lowMode);$("bLow").textContent="低效能："+(lowMode?"開":"關");pressed("bLow",lowMode)};
$("bSkip").onclick=skipNow;
$("bRules").onclick=()=>{const m=$("modal");m.dataset.rules="1";m.hidden=false;
  m.innerHTML=`<div class="card"><h2>規則與版本</h2><div class="rules"><b>版本：</b>${esc(G.rules_version)}<br>
  3～4人輪流擲兩顆骰子，先到第${G.finish}格獲勝；${G.max_rounds}回合內無人到達則比距離，同距離並列。<br>
  事件格：${G.event_positions.join("、")}。問題（+3／−2）、機器人內鬥（休息3回合）、網路病毒（擲1～3感染，休息1回合）、更新（休息1回合或退4格，二選一）。<br>
  <b>待組員確認：</b>休息是否可疊加（目前後來的覆蓋前面）、8回合同距離的判定（目前並列第一）。</div>
  <button class="big" id="rclose">關閉</button></div>`;
  $("rclose").onclick=()=>{delete m.dataset.rules;m.hidden=true;renderHUD()}};
addEventListener("keydown",e=>{
  if(e.code==="Space"&&!["BUTTON","INPUT"].includes(document.activeElement.tagName)&&G&&G.phase==="roll"&&!busy){e.preventDefault();act("roll")}});
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&G&&!busy)snapAll(G)});   // 分頁恢復：直接對齊
