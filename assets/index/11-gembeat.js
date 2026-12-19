// Gem Beat editor (engine: native/gem_beat.c -> gembeat.wasm, worklet unit 'beat' in gem.js, routing in 01-core.js).
// A live beat-synced time and volume mapping insert. Both curves span one bar (4 beats) with 36 editable slots each.
// Envelope points are [x beats 0..4, y, curve] with curve 0 = linear, 1 = hold (step), 2 = smooth. Only edited slots are saved.
const GBTN=['Empty','2 Beat Rpt','1.5 Beat Rpt','1 Beat Rpt','3/4 Repeat','1/2 Repeat','1/3 Repeat','1/4 Repeat','1/6 Repeat','1/8 Repeat','1/12 Repeat','1/16 Repeat','1.5 Bt Juggle','1 Beat Juggle','Slw Dwn Rpt','Spd Up Rpt','1/4 Pitch On','1/4 Pitch Up','1/4 Rpt Swing','1/4 Jumps','Reverse','Backspin','Backspinstart','Vinyl Off','Vinyl On','Vinyl Push','Vinyl Stop','Bar Scratch','Scratch','Trip Scratch','1/2 Speed','X2 Speed','1/2 Grains','Slow Triplet','Underwater','Digital'];
const GBVN=['Empty','2 Beat Gate','1 Beat Gate','1/2 Bt Gate','1/3 Bt Gate','1/4 Bt Gate','1/6 Bt Gate','1/8 Bt Gate','Trance Gt 1','Trance Gt 2','Trance Gt 3','Trance Gt 4','Saw Gate 1','Saw Gate 2','1st Step','1st Stp Fade','2 Step Gate','Off Beat','1/4 Dynamic','1/4 Swing','1/4 Gate Out','1/4 Gate In','Spd Up Gate','Slw Dn Gate','End Fade','End Gate','Tremelo Slw','Tremelo Fst','Sidechain','Drum Loop','Copter','AM','Fade In','Fade Out','Fade Out In','Mute'];
// preset builders: P = holds from a list, R = repeat a slice of length L, J = juggle, V = repeats of varying length, Z = zig-zag scratch, S = saw
const gbP=(a,u)=>{const p=[];a.forEach((y,k)=>{if(k*u<4-1e-9)p.push([k*u,y,1])});p.push([4,p[p.length-1][1],1]);return p};
const gbR=L=>gbP(Array.from({length:Math.ceil(4/L-1e-9)},(_,k)=>k*L),L);
const gbJ=(a,u)=>{let b=a;while(b.length*u<4-1e-9)b=b.concat(a);return gbP(b,u)};
const gbV=l=>{let s=0;const p=l.map(n=>{const q=[s,s,1];s+=n;return q});p.push([4,p[p.length-1][1],1]);return p};
const gbZ=(u,a,t)=>{const p=[];let k=0;for(let x=0;x<4-1e-9;x+=u,k++)p.push([x,k%2?a:0,t||0]);p.push([4,k%2?a:0,0]);return p};
const gbS=(per,a,b)=>{const p=[];for(let x=0;x<4-1e-9;x+=per)p.push([x,a,0],[Math.min(4,x+per)-.004,b,0]);p.push([4,b,0]);return p};
const gbG=(per,d)=>{const p=[];for(let x=0;x<4-1e-9;x+=per)p.push([x,1,1],[x+per*d,0,1]);p.push([4,0,1]);return p};
const gbGL=l=>{let s=0;const p=[];l.forEach(n=>{p.push([s,1,1],[s+n/2,0,1]);s+=n});p.push([4,0,1]);return p};
const gbM=m=>gbP([...m].map(Number),.25);
const gbT=(per,d)=>{const p=[];let k=0;for(let x=0;x<4-1e-9;x+=per/2,k++)p.push([x,k%2?1-d:1,2]);p.push([4,k%2?1-d:1,2]);return p};
const GBT=[()=>[[0,0,0],[4,0,0]],()=>gbR(2),()=>gbR(1.5),()=>gbR(1),()=>gbR(.75),()=>gbR(.5),()=>gbR(1/3),()=>gbR(.25),()=>gbR(1/6),()=>gbR(.125),()=>gbR(1/12),()=>gbR(1/16),
 ()=>gbJ([0,1.5,.5,2,1,0,1.5,3],.5),()=>gbJ([0,1,0,2,.5,1.5,0,3,.25,1.25,0,2.5,.75,1.75,0,3.25],.25),()=>gbV([.25,.25,.5,.5,1,1.5]),()=>gbV([1.5,1,.5,.5,.25,.25]),
 ()=>gbS(1,0,.25),()=>gbS(1,.25,0),()=>gbJ([0,.25,.25,.5],.25),()=>gbJ([0,1,2,3],.25),
 ()=>[[0,0,0],[4,8,0]],()=>[[0,0,0],[1.2,3,0],[4,3,0]],()=>[[0,4,0],[2,0,0],[4,0,0]],()=>[[0,0,0],[2,1,0],[4,3,0]],()=>[[0,3,0],[2,1,0],[4,0,0]],()=>[[0,1,0],[1,0,0],[4,0,0]],()=>[[0,0,0],[.5,0,0],[1.5,.5,0],[4,3,0]],
 ()=>gbZ(.5,1),()=>gbZ(.25,.5),()=>gbZ(1/3,.5),()=>[[0,0,0],[4,2,0]],()=>[[0,2,0],[2,0,0],[2.004,2,0],[4,0,0]],()=>gbR(.125),()=>gbS(2/3,0,.3),()=>gbZ(.5,.12,2),()=>gbR(1/32)];
const GBV=[()=>[[0,1,0],[4,1,0]],()=>gbG(2,.5),()=>gbG(1,.5),()=>gbG(.5,.5),()=>gbG(1/3,.5),()=>gbG(.25,.5),()=>gbG(1/6,.5),()=>gbG(.125,.5),
 ()=>gbM('1011101110111011'),()=>gbM('1101011011010110'),()=>gbM('1110110111101101'),()=>gbM('1010101110101011'),
 ()=>{const p=[];for(let k=0;k<4;k++)p.push([k,1,0],[k+.996,0,0]);p.push([4,0,0]);return p},()=>{const p=[];for(let k=0;k<8;k++)p.push([k/2,1,0],[k/2+.496,0,0]);p.push([4,0,0]);return p},
 ()=>gbM('1000000000000000'),()=>[[0,1,0],[.5,0,0],[4,0,0]],()=>gbM('1000100000000000'),()=>gbM('0010001000100010'),()=>gbP([1,.4,.7,.4],1),()=>gbP([1,.3,.85,.3,1,.3,.85,.3],.5),
 ()=>[[0,1,1],[.5,0,1],[1,1,1],[1.35,0,1],[2,1,1],[2.2,0,1],[3,1,1],[3.1,0,1],[4,0,1]],()=>[[0,1,1],[.1,0,1],[1,1,1],[1.2,0,1],[2,1,1],[2.35,0,1],[3,1,1],[3.5,0,1],[4,0,1]],
 ()=>gbGL([1,1,.5,.5,.25,.25,.25,.25]),()=>gbGL([.25,.25,.25,.25,.5,.5,1,1]),()=>[[0,1,0],[3,1,0],[4,0,0]],()=>[[0,1,1],[3.5,0,1],[4,0,1]],()=>gbT(1,.7),()=>gbT(.25,.7),
 ()=>{const p=[];for(let k=0;k<4;k++)p.push([k,0,2],[k+.55,1,1]);p.push([4,1,1]);return p},()=>gbP([1,.2,.6,.2,.9,.2,.6,.4],.5),()=>gbG(.0625,.5),()=>gbT(.0625,.8),
 ()=>[[0,0,0],[4,1,0]],()=>[[0,1,0],[4,0,0]],()=>[[0,1,0],[2,0,0],[4,1,0]],()=>[[0,0,0],[4,0,0]]];
const GBTR=[0,.25,.5,1,2,4],GBTRN=['Immediate','1/4 beat','1/2 beat','1 beat','2 beats','4 beats'],GBHN=['Off','Last bar','Next bar'],GBPN=['Off','Restart'],GBSN=[0,1/16,1/8,1/4,1/2,1],GBSNN=['Off','1/16','1/8','1/4','1/2','1 beat'];
const GBDEF={on:1,ts:0,vs:0,link:0,tm:1,vm:1,att:.01,rel:.06,tns:0,hold:0,trig:0,pos:0,hq:0,ui:'t',snap:3};
const gbOf=c=>{if(!c.gb)c.gb=Object.assign({ed:{t:{},v:{}}},GBDEF);const f=c.gb;Object.keys(GBDEF).forEach(k=>{if(f[k]==null)f[k]=GBDEF[k]});if(!f.ed)f.ed={t:{},v:{}};return f};
const gbOn=c=>!!(c&&c.gb&&c.gb.on);
const gbGen=(k,s)=>(k=='t'?GBT:GBV)[s]();
const gbEditable=(f,k,s)=>f.ed[k][s]||(f.ed[k][s]=gbGen(k,s));
// envelope -> 1025-entry table over one bar; hold steps jump, linear/smooth interpolate
function gbTbl(p,hi){const N=1025,o=new Float32Array(N);let s=0;for(let i=0;i<N;i++){const x=i*4/1024;while(s<p.length-2&&x>=p[s+1][0])s++;const a=p[s],b=p[Math.min(s+1,p.length-1)];let y;
  if(x>=b[0])y=b[1];else if(a[2]===1)y=a[1];else{const u=(x-a[0])/Math.max(1e-6,b[0]-a[0]),w=a[2]===2?u*u*(3-2*u):u;y=a[1]+(b[1]-a[1])*w}o[i]=Math.max(0,Math.min(hi,y))}return o}
// message for the worklet; tables are only attached when the selected slots or their points changed
function gbMsg(c,s){const f=gbOf(c),sg=JSON.stringify([f.ts,f.vs,f.ed.t[f.ts],f.ed.v[f.vs]]);
  const m={set:[[0,f.tm],[1,f.vm],[2,f.att*500],[3,f.rel*1000],[4,f.tns],[5,GBTR[f.trig]|0||0],[6,f.pos],[7,f.hold],[8,f.hq],[9,1],[10,Math.max(20,P.bpm||120)]],apply:1};
  m.set[5][1]=GBTR[f.trig]||0;
  if(!s||s.gbSig!==sg){m.tt=gbTbl(f.ed.t[f.ts]||GBT[f.ts](),8);m.tv=gbTbl(f.ed.v[f.vs]||GBV[f.vs](),1);m.q=[1,1];if(s)s.gbSig=sg}return m}
// host beat position: anchored to the audio clock when playback starts (and at 0 for exports)
function gbAnchor(g){if(g.x!==ac)return{t:0,beat:0,bpm:P.bpm||120};if(!timer)return null;return{t:next,beat:step/4,bpm:P.bpm||120}}
function gbNew(g,s,c){const m=gbMsg(c,s),a=gbAnchor(g);if(a)m.sync=a;return gemNode(g.x,'beat',m)}
function gbSyncAll(){if(!G)return;G.s.forEach(s=>s&&s.gb&&gemSend(s.gb,{sync:{t:next,beat:step/4,bpm:P.bpm||120}}))}

function gbKnob(lab,get,put,fmt,def,again){const w=el('div','gbk'),d=el('div','gbd'),t=el('i'),v=el('span','gbv');d.append(t);w.append(d,el('span','gbl2',lab),v);
  const draw=()=>{t.style.transform='rotate('+(-135+270*get())+'deg)';v.textContent=fmt(get())};draw();let y0=null,n0=0;
  d.onpointerdown=e=>{snap();y0=e.clientY;n0=get();d.setPointerCapture(e.pointerId);e.preventDefault()};
  d.onpointermove=e=>{if(y0==null)return;put(Math.max(0,Math.min(1,n0+(y0-e.clientY)/150)));draw();again()};
  d.onpointerup=d.onpointercancel=()=>{y0=null};d.ondblclick=()=>{snap();put(def);draw();again()};return w}

function gbEdit(i){
  ctx();const c=P.ch[i],f=gbOf(c),box=$('ed'),k=f.ui,slot=k=='t'?f.ts:f.vs,hi=k=='t'?8:1;
  const close=()=>{box.hidden=true;box.className='ed';mix();render()},again=()=>{mix();dirty=1},redo=()=>gbEdit(i);
  box.className='ed gbw';box.hidden=false;box.innerHTML='';
  const top=el('div','gbh');top.append(el('span','gbi','▸'),el('b','','Gem Beat'),el('span','gbn','('+c.name+')'),el('span','gbsp'),el('button','gbx','✕',close));box.append(top);
  if(!ac.wg)box.append(el('p','tiny','The audio engine is still loading, or this WebView has no AudioWorklet.'));
  const body=el('div','gbm'),L=el('div','gbl'),Rt=el('div','gbr'),pc=n=>Math.round(n*100)+'%';
  const pill=(txt,key)=>{const p=el('div','gbp'+(k==key?' act':''));p.append(el('b','',txt));p.onclick=()=>{f.ui=key;redo()};return p};
  const tp=pill('time','t');tp.append(gbKnob('MIX',()=>f.tm,n=>f.tm=n,pc,1,again),el('button','gbhold'+(f.hold?' on':''),'HOLD',()=>{snap();f.hold=f.hold?0:1;again();redo()}));
  const grid=(names,sel,cls,fn)=>{const g=el('div','gbs '+cls);names.forEach((n,s)=>g.append(el('button',s==sel?'on':'',n,()=>fn(s))));return g};
  const vp=pill('volume','v');vp.append(gbKnob('MIX',()=>f.vm,n=>f.vm=n,pc,1,again));
  const knobs=el('div','gbkr');knobs.append(gbKnob('ATT',()=>f.att,n=>f.att=n,n=>Math.round(n*500)+' ms',.01,again),gbKnob('REL',()=>f.rel,n=>f.rel=n,n=>Math.round(n*1000)+' ms',.06,again),gbKnob('TNS',()=>(f.tns+1)/2,n=>f.tns=n*2-1,()=>Math.round(f.tns*100)+'%',.5,again));
  L.append(tp,grid(GBTN,f.ts,'t',s=>{snap();f.ts=s;f.ui='t';if(f.link)f.vs=s;again();redo()}),grid(GBVN,f.vs,'v',s=>{snap();f.vs=s;f.ui='v';if(f.link)f.ts=s;again();redo()}),knobs,vp);
  // envelope editor
  const cv=el('canvas','gbc'),W=640,H=400;cv.width=W;cv.height=H;
  const mx=34,my=14,gw=W-mx-8,gh=H-2*my,px=x=>mx+x/4*gw,py=y=>k=='t'?my+y/8*gh:my+(1-y)*gh,ux=X=>(X-mx)/gw*4,uy=Y=>k=='t'?(Y-my)/gh*8:1-(Y-my)/gh,cl=(v,a,b)=>Math.max(a,Math.min(b,v));
  const su=GBSN[f.snap]||0,sx=x=>su?Math.round(x/su)*su:x,sy=y=>su?(k=='t'?Math.round(y/su)*su:Math.round(y/Math.max(.05,su/2))*Math.max(.05,su/2)):y;
  const cur=()=>f.ed[k][slot]||gbGen(k,slot);let sp=-1,dn=-1,pend=0;
  const draw=()=>{const g=cv.getContext('2d'),p=cur();g.fillStyle='#233b44';g.fillRect(0,0,W,H);g.lineWidth=1;
    for(let q=0;q<=16;q++){g.strokeStyle=q%4?'#2f4b55':'#456a76';g.beginPath();g.moveTo(px(q/4),my);g.lineTo(px(q/4),my+gh);g.stroke()}
    const rows=k=='t'?8:4;g.font='11px sans-serif';for(let q=0;q<=rows;q++){const y=my+q/rows*gh;g.strokeStyle=q?'#2f4b55':'#456a76';g.beginPath();g.moveTo(mx,y);g.lineTo(mx+gw,y);g.stroke();g.fillStyle='#8fb4bf';g.fillText(k=='t'?(q?'-'+q:'0'):(1-q/rows).toFixed(2),3,y+4)}
    if(k=='t'){g.setLineDash([4,4]);g.strokeStyle='#5f8793';g.beginPath();g.moveTo(px(0),py(0));g.lineTo(px(4),py(4));g.stroke();g.setLineDash([])}
    g.strokeStyle=k=='t'?'#9be23a':'#f0b04a';g.lineWidth=2;g.beginPath();g.moveTo(px(p[0][0]),py(p[0][1]));
    for(let s=0;s<p.length-1;s++){const a=p[s],b=p[s+1];if(a[2]==1){g.lineTo(px(b[0]),py(a[1]));g.lineTo(px(b[0]),py(b[1]))}else if(a[2]==2){for(let u=1;u<=16;u++){const t=u/16,w=t*t*(3-2*t);g.lineTo(px(a[0]+(b[0]-a[0])*t),py(a[1]+(b[1]-a[1])*w))}}else g.lineTo(px(b[0]),py(b[1]))}
    g.stroke();p.forEach((a,s)=>{g.beginPath();g.arc(px(a[0]),py(a[1]),s==sp?7:4,0,7);g.fillStyle=s==sp?'#fff':(k=='t'?'#9be23a':'#f0b04a');g.fill();g.strokeStyle='#14262d';g.lineWidth=1.5;g.stroke()})};
  const push=()=>{if(!pend){pend=1;requestAnimationFrame(()=>{pend=0;again()})}};
  const pos=e=>{const r=cv.getBoundingClientRect();return[(e.clientX-r.left)*W/r.width,(e.clientY-r.top)*H/r.height]};
  cv.onpointerdown=e=>{const[X,Y]=pos(e);snap();const p=gbEditable(f,k,slot);let best=-1,bd=20;p.forEach((a,s)=>{const d=Math.hypot(px(a[0])-X,py(a[1])-Y);if(d<bd){bd=d;best=s}});
    if(best<0){const x=cl(sx(ux(X)),0,4),y=cl(sy(uy(Y)),0,hi);if(!p.some(a=>Math.abs(a[0]-x)<.008)){let s=0;while(s<p.length&&p[s][0]<x)s++;p.splice(s,0,[x,y,0]);best=s}}
    sp=dn=best;cv.setPointerCapture(e.pointerId);draw();push()};
  cv.onpointermove=e=>{if(dn<0)return;const[X,Y]=pos(e),p=f.ed[k][slot],a=p[dn];if(dn>0&&dn<p.length-1)a[0]=cl(sx(ux(X)),p[dn-1][0]+.008,p[dn+1][0]-.008);a[1]=cl(sy(uy(Y)),0,hi);draw();push()};
  cv.onpointerup=cv.onpointercancel=()=>{dn=-1};
  const delPt=()=>{const p=f.ed[k][slot];if(p&&sp>0&&sp<p.length-1){snap();p.splice(sp,1);sp=-1;draw();again()}};cv.ondblclick=delPt;
  const seg=t=>()=>{const p=f.ed[k][slot];if(p&&sp>=0&&sp<p.length-1){snap();p[sp][2]=t;draw();again()}};
  const sel=(lab,opts,get,put)=>{const w=el('label','gbsel',lab),s=el('select');opts.forEach((o,n)=>s.append(new Option(o,n)));s.value=get();s.onchange=()=>{snap();put(+s.value);again();if(lab=='SNAP')redo()};w.append(s);return w};
  const info=el('div','gbinfo');info.append(el('i','',(k=='t'?'Time: ':'Volume: ')+(k=='t'?GBTN:GBVN)[slot]),el('span','gbsp'),sel('HOLD',GBHN,()=>f.hold,v=>{f.hold=v}),sel('TRIG SYNC',GBTRN,()=>f.trig,v=>{f.trig=v}),sel('POS SYNC',GBPN,()=>f.pos,v=>{f.pos=v}),sel('SNAP',GBSNN,()=>f.snap,v=>{f.snap=v}));
  Rt.append(cv,info);body.append(L,Rt);box.append(body);draw();
  bar(box,[[f.on?'Gem Beat ON':'Gem Beat OFF',()=>{snap();f.on=f.on?0:1;again();redo()},!!f.on],['Link slots',()=>{snap();f.link=f.link?0:1;if(f.link)f.vs=f.ts;again();redo()},!!f.link],['HQ',()=>{snap();f.hq=f.hq?0:1;again();redo()},!!f.hq],
    ['Linear',seg(0)],['Hold',seg(1)],['Smooth',seg(2)],['Delete point',delPt],['Flip',()=>{snap();const p=gbEditable(f,k,slot);p.forEach(a=>a[1]=hi-a[1]);again();redo()}],['Reset slot',()=>{snap();delete f.ed[k][slot];again();redo()}],['▶ Test',()=>prev(i)],['Done',close,true]]);
  box.append(el('p','tiny','Tap the graph to add a point, drag to move it, double-tap a point to delete it. TIME: flat = normal speed, rising = slower or reverse, falling = faster; the top is live input. Gem Beat is an insert: EQ, chorus, overdrive and GemDelay come before it, reverb and the compressor after it.'));
}
