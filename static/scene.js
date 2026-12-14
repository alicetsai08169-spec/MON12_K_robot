"use strict";
// 場景、模型、動畫與鏡頭
const CSS=["#ff7a3d","#31c6b8","#f2c94c","#e8566f"],COLORS=CSS.map(c=>parseInt(c.slice(1),16)),SYMS=["▲","●","■","◆"];
const GAP=1.2,Y0=.37,COLS=10;
let G=null,robots={},skipAnim=false,autoCam=true,lowMode=false,viewMode="iso",introStart=performance.now(),introDone=false;
const sleepers=new Set(),fx=[];
function sleep(ms){if(skipAnim)return Promise.resolve();return new Promise(res=>{const fin=()=>{clearTimeout(id);sleepers.delete(fin);res()};const id=setTimeout(fin,ms);sleepers.add(fin)})}
function skipNow(){skipAnim=true;introDone=true;[...sleepers].forEach(f=>f())}
function resetIntro(){introStart=performance.now();introDone=false}

const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.setPixelRatio(Math.min(devicePixelRatio,2));document.body.prepend(renderer.domElement);
const scene=new THREE.Scene();scene.background=new THREE.Color(0x0e1824);scene.fog=new THREE.Fog(0x0e1824,26,58);
const cam=new THREE.PerspectiveCamera(40,1,.1,120);
scene.add(new THREE.HemisphereLight(0x9fc4ff,0x1a2433,.8));                       // 偏冷環境光
const key=new THREE.DirectionalLight(0xfff1dd,1.0);key.position.set(-9,14,9);key.castShadow=true;  // 左前上方主光
key.shadow.mapSize.set(1024,1024);Object.assign(key.shadow.camera,{left:-10,right:10,top:8,bottom:-8,far:40});scene.add(key);
const rim=new THREE.DirectionalLight(0x6fa8ff,.55);rim.position.set(8,6,-10);scene.add(rim);      // 對側輪廓光

const M=(c,o={})=>new THREE.MeshStandardMaterial({color:c,metalness:.35,roughness:.5,...o});
function mk(geo,mat,x=0,y=0,z=0){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;return m}
function edge(m,op=.3){m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry),new THREE.LineBasicMaterial({color:0xbcd4ff,transparent:true,opacity:op})));return m}
function label(text,color,size,font="bold 76px sans-serif"){
  const c=document.createElement("canvas");c.width=c.height=128;const x=c.getContext("2d");
  x.fillStyle=color;x.font=font;x.textAlign="center";x.textBaseline="middle";x.fillText(text,64,68);
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),transparent:true,depthTest:false}));
  s.scale.set(size,size,1);s.renderOrder=10;return s;
}
function tilePos(i){const r=Math.floor(i/COLS),c=r%2?COLS-1-i%COLS:i%COLS;return new THREE.Vector3((c-4.5)*GAP,Y0,(r-2.5)*GAP)}
function slot(i,idx){return tilePos(i).add(new THREE.Vector3(idx%2?.18:-.18,0,idx<2?-.17:.17))}

// ----- 工坊 -----
const floor=mk(new THREE.PlaneGeometry(90,90),M(0x13202f,{metalness:.2,roughness:.7}));floor.rotation.x=-Math.PI/2;floor.castShadow=false;scene.add(floor);
scene.add(mk(new THREE.BoxGeometry(12.9,.25,8.7),M(0x2a3d57,{metalness:.5}),0,.125,0));            // 測試道底座（厚0.25）
function buildBoard(events,finish){
  for(let i=0;i<=finish;i++){
    const ev=events.includes(i),end=i===finish,st=i===0;
    const t=edge(mk(new THREE.BoxGeometry(1,.12,1),M(end?0xf2c94c:ev?0xe08a2e:st?0x2aa89c:(i%2?0x3a4f6c:0x44597a),{metalness:.45,roughness:.4})));
    t.position.copy(tilePos(i));t.position.y=.31;scene.add(t);
    const l=label(end?"終":st?"起":ev?"!":String(i),ev||end||st?"#fff":"#b4c4d8",ev||end||st?.85:.55);
    l.position.copy(tilePos(i)).add(new THREE.Vector3(0,.35,0));scene.add(l);
  }
}
for(const s of[-1,1])for(const z of[-2.4,0,2.4]){                                                 // 兩側維修工位
  scene.add(edge(mk(new THREE.BoxGeometry(1.5,.9,1.3),M(0x24354d),s*8.4,.45,z)));
  scene.add(mk(new THREE.BoxGeometry(1.5,.06,.1),new THREE.MeshBasicMaterial({color:0xffb347}),s*8.4,.93,z+.5));
}
const rack=mk(new THREE.BoxGeometry(14,3.2,.2),M(0x1b2a3c,{metalness:.2}),0,1.6,-7.4);scene.add(rack);   // 後景工具架
for(let i=-6;i<=6;i+=1.5)scene.add(mk(new THREE.BoxGeometry(.18,.9+(i%3?0:.4),.12),M(0x2c3e55),i,1.9,-7.2));
const N=140,dA=new Float32Array(N*3);for(let i=0;i<N;i++){dA[i*3]=(Math.random()-.5)*20;dA[i*3+1]=Math.random()*5;dA[i*3+2]=(Math.random()-.5)*14}
const dustG=new THREE.BufferGeometry();dustG.setAttribute("position",new THREE.BufferAttribute(dA,3));
const dust=new THREE.Points(dustG,new THREE.PointsMaterial({color:0xffd9a0,size:.05,transparent:true,opacity:.6}));scene.add(dust);
const ring=new THREE.Mesh(new THREE.RingGeometry(.4,.52,32),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.9,side:THREE.DoubleSide}));
ring.rotation.x=-Math.PI/2;ring.visible=false;scene.add(ring);

// ----- 機器人（履帶／雙足）-----
function makeRobot(idx){
  const g=new THREE.Group(),col=M(COLORS[idx],{metalness:.5,roughness:.35}),dark=M(0x1c2634),light=M(0xcfd9e6,{metalness:.6}),lamp=new THREE.MeshBasicMaterial({color:0xffb347});
  const kind=idx%2?"biped":"tread",legs=[];
  if(kind==="tread"){
    for(const s of[-1,1])g.add(edge(mk(new THREE.BoxGeometry(.14,.2,.58),dark,s*.26,.1,0),.2));
    g.add(edge(mk(new THREE.BoxGeometry(.44,.26,.46),col,0,.33,0)));
    g.add(edge(mk(new THREE.BoxGeometry(.3,.2,.3),light,0,.56,0)));g.add(mk(new THREE.BoxGeometry(.2,.05,.02),lamp,0,.58,.16));
    g.add(mk(new THREE.CylinderGeometry(.015,.015,.25),dark,0,.78,0));
  }else{
    for(const s of[-1,1]){const piv=new THREE.Group();piv.position.set(s*.12,.36,0);
      piv.add(mk(new THREE.BoxGeometry(.12,.34,.14),dark,0,-.17,0),mk(new THREE.BoxGeometry(.16,.05,.22),col,0,-.34,.03));g.add(piv);legs.push(piv)}
    g.add(edge(mk(new THREE.BoxGeometry(.4,.32,.28),col,0,.54,0)));
    g.add(edge(mk(new THREE.BoxGeometry(.28,.2,.26),light,0,.82,0)));g.add(mk(new THREE.BoxGeometry(.18,.05,.02),lamp,0,.84,.14));
    g.add(mk(new THREE.CylinderGeometry(.015,.015,.22),dark,0,1.02,0));
  }
  return {g,kind,legs};
}
function buildRobots(players){
  Object.values(robots).forEach(r=>scene.remove(r.g));robots={};
  players.forEach((p,i)=>{
    const r=makeRobot(i);r.idx=i;r.tile=0;r.anim=null;r.glitch=0;r.virusOn=false;r.pulse=0;
    r.sym=label(SYMS[i],CSS[i],.5);r.sym.position.y=1.3;
    r.rest=label("⏸","#ffb347",.5);r.rest.position.y=1.65;r.rest.visible=false;
    r.virus=label("☣","#b36bff",.55);r.virus.position.y=1.65;r.virus.visible=false;
    r.g.add(r.sym,r.rest,r.virus);scene.add(r.g);r.g.position.copy(slot(0,i));robots[p.name]=r;
  });
}
function snapAll(s){
  s.players.forEach(p=>{const r=robots[p.name];if(!r)return;
    r.anim=null;r.tile=p.position;r.g.position.copy(slot(p.position,r.idx));
    r.virusOn=p.skip>0&&p.rest_why==="virus";r.rest.visible=p.skip>0&&!r.virusOn;r.virus.visible=r.virusOn});
}
async function stepTo(r,tile,dur){
  const to=slot(tile,r.idx);
  if(skipAnim){r.g.position.copy(to);r.tile=tile;r.anim=null;return}
  r.anim={from:r.g.position.clone(),to,t0:performance.now(),dur};
  await sleep(dur);r.g.position.copy(to);r.anim=null;r.tile=tile;
}
async function walk(name,a,b){                                          // 逐格前進／逐格後退
  const r=robots[name];if(!r||a===b)return;const d=b>a?1:-1,n=Math.abs(b-a),base=r.kind==="tread"?210:250,dur=base*Math.min(1,6/n)+60;
  for(let i=a+d;d>0?i<=b:i>=b;i+=d)await stepTo(r,i,dur);
}
function pulse(name){const r=robots[name];if(r)r.pulse=performance.now()+700}
async function virusFx(name){const r=robots[name];if(!r)return;r.glitch=performance.now()+1000;pulse(name);await sleep(1000);r.virusOn=true}
async function moduleFx(name){
  const r=robots[name];if(!r||skipAnim)return;pulse(name);
  const m=mk(new THREE.BoxGeometry(.22,.14,.22),M(0xffb347,{emissive:0xff8a00,emissiveIntensity:.9})),b=r.g.position.clone();scene.add(m);
  fx.push({t0:performance.now(),dur:700,update:u=>m.position.set(b.x,b.y+2.2-1.45*u*u,b.z),end:()=>scene.remove(m)});
  await sleep(780);
}

// ----- 鏡頭 -----
let theta=0,phi=.785,thetaT=0,phiT=.785,radius=22,userZoom=1,drag=null,zoomK=1;const camT=new THREE.Vector3(),focus=new THREE.Vector3();
function applyView(){phiT=viewMode==="top"?.06:.785;thetaT=innerWidth<innerHeight?Math.PI/2:0}
function setView(m){viewMode=m;applyView()}
function fitRadius(){const asp=innerWidth/innerHeight,port=asp<1,w=(port?8.8:13)/2,d=(port?13:8.8)/2,t=Math.tan(THREE.MathUtils.degToRad(20));
  return 1.2*Math.max(w/(t*asp),(d*(viewMode==="top"?1:.8)+.8)/t)*userZoom}
function setLow(v){lowMode=v;key.castShadow=!v;dust.visible=!v;renderer.setPixelRatio(v?1:Math.min(devicePixelRatio,2))}
renderer.domElement.addEventListener("pointerdown",e=>drag=[e.clientX,e.clientY]);
addEventListener("pointerup",()=>drag=null);
addEventListener("pointermove",e=>{if(!drag)return;thetaT-=(e.clientX-drag[0])*.005;phiT=Math.min(1.35,Math.max(.06,phiT+(e.clientY-drag[1])*.005));drag=[e.clientX,e.clientY]});
renderer.domElement.addEventListener("wheel",e=>{userZoom=Math.min(1.5,Math.max(.5,userZoom+e.deltaY*.001))});
function resize(){renderer.setSize(innerWidth,innerHeight);cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix();applyView()}
addEventListener("resize",resize);resize();

let last=performance.now();
function loop(now){
  requestAnimationFrame(loop);
  const dt=Math.min(.1,(now-last)/1000);last=now;const k=1-Math.exp(-dt*8);      // 約 0.4 秒緩入緩出
  for(const r of Object.values(robots)){
    if(r.anim){const a=r.anim,u=Math.min(1,(now-a.t0)/a.dur),e=u*u*(3-2*u);
      r.g.position.lerpVectors(a.from,a.to,e);
      const dx=a.to.x-a.from.x,dz=a.to.z-a.from.z;if(dx||dz)r.g.rotation.y=Math.atan2(dx,dz);
      if(r.kind==="biped"){r.g.position.y+=Math.sin(u*Math.PI)*.16;const s=Math.sin(u*Math.PI*2)*.8;r.legs[0].rotation.x=s;r.legs[1].rotation.x=-s}
      else r.g.position.y+=Math.sin(u*Math.PI)*.025;
    }else for(const l of r.legs)l.rotation.x*=.8;
    r.sym.position.y=1.3+Math.sin(now/500+r.idx)*.03;
    const gl=r.glitch>now;r.virus.visible=r.virusOn||gl;
    r.virus.position.set(gl?(Math.random()-.5)*.12:0,1.65+(gl?(Math.random()-.5)*.08:0),0);r.virus.material.opacity=gl?.4+Math.random()*.6:1;
  }
  for(let i=fx.length-1;i>=0;i--){const f=fx[i],u=Math.min(1,(now-f.t0)/f.dur);f.update(u);if(u>=1){f.end&&f.end();fx.splice(i,1)}}
  if(dust.visible){const p=dustG.attributes.position;for(let i=0;i<N;i++){dA[i*3+1]+=dt*.06;if(dA[i*3+1]>5)dA[i*3+1]=0}p.needsUpdate=true}
  focus.set(0,0,0);zoomK=1;ring.visible=false;
  if(G&&G.phase!=="over"){const r=robots[G.players[G.turn].name];
    if(r){ring.visible=true;ring.position.set(r.g.position.x,.4,r.g.position.z);ring.material.color.set(CSS[r.idx]);ring.scale.setScalar((r.pulse>now?1.7:1)+.1*Math.sin(now/200));
      if(autoCam){focus.set(r.g.position.x*.45,0,r.g.position.z*.45);if(G.phase==="question"||G.phase==="choice")zoomK=.7}}}
  phi+=(phiT-phi)*k;theta+=(thetaT-theta)*k;camT.lerp(focus,k);
  let rT=fitRadius()*zoomK;
  if(!introDone){const u=Math.min(1,(now-introStart)/3000),e=u<.5?2*u*u:1-Math.pow(-2*u+2,2)/2;radius=THREE.MathUtils.lerp(fitRadius()*1.8,rT,e);if(u>=1)introDone=true}
  else radius+=(rT-radius)*k;
  cam.position.set(camT.x+radius*Math.sin(phi)*Math.sin(theta),radius*Math.cos(phi),camT.z+radius*Math.sin(phi)*Math.cos(theta));
  cam.lookAt(camT);renderer.render(scene,cam);
}
requestAnimationFrame(loop);
