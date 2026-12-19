const el=(tag,cls,text,fn)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;if(fn)e.onclick=fn;return e};
function row(parent,label,color,fn){const r=el('div','row');r.style.setProperty('--c',color);const shield=el('div','row-shield');shield.setAttribute('aria-hidden','true');r.append(shield);const n=el('button','name',label,fn);r.append(n);parent.append(r);return r}
function cell(r,t,on,fn){const e=el('div','c'+(t%4==0?' b':'')+(on?' f':''));e.dataset.t=t;e.onclick=e=>{e.stopPropagation();snap();fn();render()};r.append(e);return e}
function bar(v,items){const b=el('div','bar');if(items.some(([t])=>t==='+ New Drum Pattern'||t==='+ New Piano Roll Pattern'))b.dataset.patternTools='1';items.forEach(([t,fn,on])=>{if(!t)return;const x=el('button','',t,fn);if(on)x.className='on';b.append(x)});v.append(b);return b}
function syncBeatTools(){const b=$('beattools');b.replaceChildren();b.hidden=tab!='Beat';if(tab=='Beat'){[['+ New Drum Pattern',()=>addPat(0,'d')],['Clone pattern',()=>addPat(1)],['Delete pattern',delPat]].forEach(([t,fn])=>{const x=el('button','',t,fn);b.append(x)})}}

// ---- Drawers: top menu / bottom menu / velocity are separate from the middle view ----
const UI={top:1,bot:1,vel:1,velH:90};try{Object.assign(UI,JSON.parse(localStorage.getItem('lr_ui')||'{}'))}catch(e){}
const uiSave=()=>{try{localStorage.setItem('lr_ui',JSON.stringify(UI))}catch(e){}},DRN={top:'Top menu',bot:'Bottom menu',vel:'Velocity'};
function drApply(k){const d=$(k+'d'),b=$(k+'k').querySelector('.kb');d.style.height=UI[k]?(k=='vel'?UI.velH+'px':''):'0px';b.textContent=UI[k]?'CLOSE MENU':'OPEN MENU';if(k=='bot'){const p=$('tlpad');if(p)p.classList.toggle('dock-hidden',!!UI.bot)}}
// Moves each tab's buttons/text out of the scrolling view: into the bottom drawer (Notes: tools go to the top drawer, velocity gets its own drawer)
function dock(){const v=$('view'),bc=$('botc'),tx=$('topx'),nt=tab=='Notes',beat=tab=='Beat';document.querySelector('header').hidden=['Notes','Mix','Browser','File'].includes(tab);bc.replaceChildren();tx.replaceChildren();tx.className=(nt||beat)?'nt':'';
  [...v.children].forEach(k=>{const isBar=k.classList.contains('bar');if(nt){if(isBar||(k.tagName=='P'&&k.classList.contains('tiny')))tx.append(k)}else if(beat&&isBar&&k.dataset.patternTools){tx.append(k)}else if(!k.dataset.keep&&(isBar||k.tagName=='P'))bc.append(k)});
  if(beat&&tx.children.length)UI.top=1;
  $('velw').hidden=!nt;$('botw').hidden=nt||!bc.children.length;['top','bot','vel'].forEach(drApply)}
function initDrawers(){['top','bot','vel'].forEach(k=>{const s=$(k+'k'),d=$(k+'d'),l=el('span','kl',DRN[k]),p=el('span','kp'),b=el('button','kb');p.append(el('i'));s.append(l,p,b);
  b.onclick=()=>{UI[k]=UI[k]?0:1;uiSave();drApply(k)};
  let y0=null,h0=0,mv=0;
  p.onpointerdown=e=>{p.setPointerCapture(e.pointerId);y0=e.clientY;h0=d.getBoundingClientRect().height;mv=0};
  p.onpointermove=e=>{if(y0==null)return;const dy=e.clientY-y0;if(Math.abs(dy)>4)mv=1;if(!mv)return;const full=k=='vel'?Math.round(innerHeight*.6):d.scrollHeight;d.style.height=Math.max(0,Math.min(full,k=='top'?h0+dy:h0-dy))+'px'};
  p.onpointerup=p.onpointercancel=()=>{if(y0==null)return;y0=null;const h=d.getBoundingClientRect().height;
    if(!mv)UI[k]=UI[k]?0:1;else if(k=='vel'){if(h<28)UI.vel=0;else{UI.vel=1;UI.velH=Math.round(h)}}else UI[k]=h>d.scrollHeight/3?1:0;uiSave();drApply(k)}})}
initDrawers();
function led(i){const c=P.ch[i],e=el('button','led'+(c.mute?'':' on'),'',()=>{snap();c.mute=!c.mute;mix();render()});e.append(el('i'));e.title=c.mute?'Muted':'Armed';return e}
function notes(i){return P.pats[pat][i]||(P.pats[pat][i]=[])}
function velLane(v,chIdx){const g=el('div','graph');g.style.setProperty('--c',COL[chIdx%8]);g.style.setProperty('--lab',(tab=='Beat'?113:65)+'px');g.append(el('div','lab','Vel'));
const ns=notes(chIdx),L=steps(),byT=new Map();ns.forEach(n=>{const k=byT.get(n[0]);k?k.push(n):byT.set(n[0],[n])});
const cellAt=t=>{const hits=byT.get(t)||[];const cell=el('div','vbar');cell.dataset.t=t;const h=hits.length?Math.max(...hits.map(n=>n[3]!=null?n[3]:.9)):0;const i=el('i');i.style.height=(h*100)+'%';cell.append(i);
  const paint=ev=>{const rect=cell.getBoundingClientRect();const y=Math.max(0,Math.min(1,1-(ev.clientY-rect.top)/rect.height));snap();
    if(!hits.length){ns.push([t,P.ch[chIdx].base||0,1,y]);}else hits.forEach(n=>n[3]=y);render()};
  cell.onpointerdown=ev=>{cell.setPointerCapture(ev.pointerId);paint(ev);cell.onpointermove=paint;cell.onpointerup=()=>{cell.onpointermove=null}};
  return cell};
const CHUNK=256,first=L>1024?CHUNK:L;let built=0;const more=n=>{const e=Math.min(L,built+n);for(;built<e;built++)g.append(cellAt(built))};more(first);
v.append(g);
if(L>first){let sc=v;while(sc&&sc!==document.body&&!/(auto|scroll)/.test(getComputedStyle(sc).overflowX))sc=sc.parentElement;if(!sc||sc===document.body)sc=v;
  const cw=()=>{const k=g.children[2];return k?k.offsetWidth+2:24},fill=()=>{while(built<L&&built*cw()<sc.scrollLeft+Math.max(sc.clientWidth,300)*3)more(CHUNK)};
  sc._vl=fill;if(!sc._vlh){sc._vlh=1;sc.addEventListener('scroll',()=>sc._vl&&sc._vl(),{passive:true})}fill()}}

function fillSel(every){snap();const a=notes(sel),c=P.ch[sel],base=c.base||0;const map={};a.forEach(n=>map[n[0]]=n);for(let t=0;t<steps();t+=every){if(!map[t])a.push([t,base,1,.9])}P.pats[pat][sel]=a;render()}
function shiftSel(dir){snap();const L=steps();P.pats[pat][sel]=(notes(sel).map(n=>{const t=((n[0]+dir)%L+L)%L;return[t,n[1],n[2],n[3]]}));render()}
function humanizeSel(){snap();notes(sel).forEach(n=>{const v=n[3]!=null?n[3]:.9;n[3]=Math.max(.2,Math.min(1,v+(Math.random()-.5)*.25))});render()}
function quantizeNotes(){snap();notes(sel).forEach(n=>{n[0]=Math.round(n[0])});render()}
function doublePat(){const L=steps();if(L>=256)return alert('Max 256');snap();const nl=Math.min(256,L*2);P.pats[pat]=copy(P.pats[pat]);Object.keys(P.pats[pat]).forEach(k=>{const a=P.pats[pat][k]||[];const extra=a.filter(n=>n[0]<L).map(n=>[n[0]+L,n[1],n[2],n[3]]);P.pats[pat][k]=a.concat(extra)});P.lens[pat]=nl;render()}
function stampVel(v){snap();notes(sel).forEach(n=>n[3]=v);render()}
const SCALES={Off:null,Major:[0,2,4,5,7,9,11],Minor:[0,2,3,5,7,8,10],Dorian:[0,2,3,5,7,9,10],Mixolydian:[0,2,4,5,7,9,10],'Harm minor':[0,2,3,5,7,8,11],'Pent major':[0,2,4,7,9],'Pent minor':[0,3,5,7,10],Blues:[0,3,5,6,7,10]};
const scR=()=>P.sr|0,scT=()=>SCALES[P.st]?P.st:'Off',inScale=m=>{const S=SCALES[scT()];return!S||S.includes(((m-scR())%12+12)%12)};
function snapScale(m){if(inScale(m))return m;for(let d=1;d<7;d++){if(inScale(m-d))return m-d;if(inScale(m+d))return m+d}return m}
let chordT=0;const CHN=['off','triad','7th'];
function chordOf(m){if(!chordT)return[m];if(!SCALES[scT()])return chordT==1?[m,m+4,m+7]:[m,m+4,m+7,m+11];const st=[];for(let o=-12;o<=48;o++)if(inScale(m+o))st.push(m+o);const i=st.indexOf(m);if(i<0)return[m];return(chordT==1?[0,2,4]:[0,2,4,6]).map(k=>st[i+k]).filter(x=>x!=null)}
function transp(d){snap();notes(sel).forEach(n=>n[1]=Math.max(0,Math.min(127,n[1]+d)));render()}
let SEL=new Set(),PCLIP=[],PCBASE=0,selKey='';
function shiftPitch(d){const a=notes(sel);if(!a.length||a.some(n=>n[1]+d<0||n[1]+d>127))return;snap();a.forEach(n=>n[1]+=d);render()}
// clipboard = notes relative to the first one (PCLIP) + where that first note sat (PCBASE); it survives pattern / track changes
function clipOf(arr){const t0=arr.reduce((m,n)=>Math.min(m,n[0]),1e9);PCBASE=t0;PCLIP=arr.map(n=>({dt:n[0]-t0,m:n[1],l:n[2],v:n[3]!=null?n[3]:.9}))}
// Copy: the selected notes, or (nothing selected) the whole selected track of this pattern
function selCopy(){const a=SEL.size?[...SEL]:notes(sel).slice();if(!a.length)return alert('Nothing to copy: this track has no notes in this pattern.');clipOf(a);render()}
function selCut(){if(!SEL.size)return;clipOf([...SEL]);snap();const a=notes(sel);[...SEL].forEach(n=>{const k=a.indexOf(n);if(k>=0)a.splice(k,1)});SEL.clear();dirty=1;render()}
// Paste: right after the selected notes, or (nothing selected) at the spot the notes were copied from; works in any piano roll pattern / track.
// Notes that already exist at the same step + pitch are skipped; the pasted notes become the selection, so Paste again chains forward.
function selPaste(){if(!PCLIP.length)return;const a=notes(sel),L=steps(),at=SEL.size?[...SEL].reduce((m,n)=>Math.max(m,n[0]+n[2]),0):PCBASE,add=[],seen=new Set(a.map(n=>n[0]+':'+n[1]));
 for(const p of PCLIP){const t=at+p.dt;if(seen.has(t+':'+p.m))continue;let l=p.l;if(!P.free){if(t>=L)continue;l=Math.min(l,L-t)}add.push([t,p.m,l,p.v])}
 if(!add.length)return alert('Nothing was pasted: those notes are already there, or there is no room. Turn on Freeplay or make the pattern longer.');
 snap();add.forEach(n=>{a.push(n);grow(n[0]+n[2]-1)});SEL.clear();add.forEach(n=>SEL.add(n));dirty=1;render()}
let prTool='draw',prZ=1,kbOn=true,kbRec=false,prScroll={x:0,y:null},curLocal=-1,lastTap=0,lastN=null;
const NN2='C C# D D# E F F# G G# A A# B'.split(' '),PLO=12,PHI=108,PKW=56,BLK=[1,3,6,8,10],prPX=()=>Math.round(28*prZ),prRH=()=>Math.round(14*(.75+.25*prZ));
function zoomRoll(f){const op=prPX(),or=prRH();prZ=Math.max(.4,Math.min(3,prZ*f));prScroll.x=(prScroll.x||0)*prPX()/op;prScroll.y=prScroll.y==null?null:prScroll.y*prRH()/or;render()}
// nTrack-style roll: free-length notes (drag right edge), draw/drag/erase tools, zoom, big left scrollbar
function pianoRoll(v,c){
 let hold=null;const stopHold=()=>{if(hold){hold();hold=null}},hear=m=>{stopHold();ctx();hold=holdVoice(G,sel,m,.9)};
 const PX=prPX(),RH=prRH(),L=steps(),W=L*PX,H=(PHI-PLO+1)*RH,col=COL[sel%8],ns=notes(sel);
 const wrap=el('div','pr'),sb=el('div','prsb'),th=el('div','prth');sb.append(th);
 const g=el('div','prg'),inn=el('div','pri'),kc=el('div','prkc'),pra=el('div','pra'),hs=el('input','prhs');hs.type='range';hs.min=0;hs.step=1;hs.value=0;hs.oninput=()=>{g.scrollLeft=+hs.value};
 inn.style.width=(PKW+W)+'px';inn.style.height=H+'px';kc.style.width=PKW+'px';kc.style.height=H+'px';pra.style.left=PKW+'px';pra.style.width=W+'px';pra.style.height=H+'px';
 pra.style.touchAction=prTool=='drag'?'pan-x pan-y':'none';
 for(let m=PHI;m>=PLO;m--){const bk=BLK.includes(m%12);
  const k=el('div','pk'+(bk?' bk':''),m%12==0?'C'+(Math.floor(m/12)-1):'');k.dataset.m=m;k.style.height=RH+'px';k.style.lineHeight=RH+'px';
  k.onpointerdown=ev=>{ev.preventDefault();k.setPointerCapture(ev.pointerId);hear(m);k.classList.add('dn')};k.onpointerup=k.onpointercancel=()=>{stopHold();k.classList.remove('dn')};kc.append(k);
  const rw=el('div','prr'+(scT()!='Off'?(inScale(m)?(((m-scR())%12+12)%12==0?' rt':' sc'):' out'):(bk?' bk':''))+(m%12==0?' cc':''));rw.style.top=(PHI-m)*RH+'px';rw.style.height=RH+'px';pra.append(rw)}
 [[1,'#ffffff0d'],[4,'#ffffff22'],[16,'#ffffff44']].forEach(([n,cl])=>{const o=el('div','pgl');o.style.backgroundImage='repeating-linear-gradient(90deg,'+cl+' 0 1px,transparent 1px '+(n*PX)+'px)';pra.append(o)});
 const place=(d,n)=>{d.style.left=n[0]*PX+'px';d.style.top=(PHI-n[1])*RH+'px';d.style.width=Math.max(4,n[2]*PX-1)+'px';d.style.height=(RH-1)+'px';d.style.background=SEL.has(n)?'#ff3b30':col;d.classList.toggle('sel',SEL.has(n));d.style.opacity=.5+.5*(n[3]!=null?n[3]:.9)};
 const addNote=n=>{const d=el('div','pn');d._n=n;d.append(el('i'));place(d,n);pra.append(d);return d};
 P.ch.forEach((o,i)=>{if(i==sel||drum(o)||o.type=='audio')return;(P.pats[pat][i]||[]).forEach(n=>{if(n[1]<PLO||n[1]>PHI)return;const d=el('div','pn gh');d.style.cssText='left:'+n[0]*PX+'px;top:'+(PHI-n[1])*RH+'px;width:'+Math.max(4,n[2]*PX-1)+'px;height:'+(RH-1)+'px;background:'+COL[i%8];pra.append(d)})});
 ns.forEach(n=>{if(n[1]>=PLO&&n[1]<=PHI)addNote(n)});
 const ph=el('div','prp');pra.append(ph);window.prHead=l=>{if(!ph.isConnected)return;ph.style.display=l<0?'none':'block';ph.style.left=l*PX+'px'};
 let drag=null;
 const pos=ev=>{const rc=pra.getBoundingClientRect();return[Math.floor((ev.clientX-rc.left)/PX),PHI-Math.floor((ev.clientY-rc.top)/RH)]};
 
 const eraseAt=(t,m)=>{const hit=ns.filter(n=>n[1]==m&&t>=n[0]&&t<n[0]+n[2]);if(!hit.length)return;if(!drag.sn){snap();drag.sn=1}hit.forEach(n=>{ns.splice(ns.indexOf(n),1);[...pra.querySelectorAll('.pn')].filter(d=>d._n==n).forEach(d=>d.remove())});drag.ch=1};
 const hits=(x0,y0,x1,y1)=>{const l=Math.min(x0,x1),rr=Math.max(x0,x1),tp=Math.min(y0,y1),bt=Math.max(y0,y1);return ns.filter(n=>{const nx=n[0]*PX,ny=(PHI-n[1])*RH;return nx<rr&&nx+n[2]*PX>l&&ny<bt&&ny+RH>tp})};
 pra.onpointerdown=ev=>{if(ev.button>0)return;const[t0,m]=pos(ev),t=Math.max(0,Math.min(L-1,t0)),nd=ev.target.closest&&ev.target.closest('.pn');
  if(prTool=='erase'){drag={mode:'erase'};pra.setPointerCapture(ev.pointerId);eraseAt(t,m);return}
  if(prTool=='select'){if(nd){const n=nd._n;SEL.has(n)?SEL.delete(n):SEL.add(n);render();return}
   const rc=pra.getBoundingClientRect(),x=ev.clientX-rc.left,y=ev.clientY-rc.top,bx=el('div','prm');pra.append(bx);drag={mode:'sel',x0:x,y0:y,x,y,box:bx};pra.setPointerCapture(ev.pointerId);ev.preventDefault();return}
  if(nd){const n=nd._n,now=Date.now();if(lastN===n&&now-lastTap<350){snap();ns.splice(ns.indexOf(n),1);lastN=null;render();return}lastN=n;lastTap=now;
   snap();drag={mode:ev.target.tagName=='I'?'size':'move',n,d:nd,dt:t-n[0]};if(SEL.has(n)&&SEL.size>1){const grp=[...SEL],dm=new Map();pra.querySelectorAll('.pn:not(.gh)').forEach(e=>dm.set(e._n,e));Object.assign(drag,{grp,dm,orig:new Map(grp.map(x=>[x,[x[0],x[1],x[2]]])),o0:[n[0],n[1],n[2]]})}hear(n[1]);pra.setPointerCapture(ev.pointerId);ev.preventDefault();return}
  if(prTool=='draw'&&m>=PLO&&m<=PHI){snap();const n=[t,P.sl?snapScale(m):m,Math.min(len,L-t)||1,.9];ns.push(n);drag={mode:'size',n,d:addNote(n),nw:1,t0:t};hear(n[1]);pra.setPointerCapture(ev.pointerId);ev.preventDefault()}};
 pra.onpointermove=ev=>{if(!drag)return;
  if(drag.mode=='sel'){const rc=pra.getBoundingClientRect(),d=drag,x=ev.clientX-rc.left,y=ev.clientY-rc.top;d.x=x;d.y=y;const b=d.box.style;b.left=Math.min(d.x0,x)+'px';b.top=Math.min(d.y0,y)+'px';b.width=Math.abs(x-d.x0)+'px';b.height=Math.abs(y-d.y0)+'px';
   const hh=new Set(hits(d.x0,d.y0,x,y));pra.querySelectorAll('.pn:not(.gh)').forEach(e=>{e.style.background=hh.has(e._n)?'#ff3b30':col});return}
  const[t0,m0]=pos(ev),n=drag.n;
  if(drag.grp&&drag.mode=='size'){const dl=(t0-drag.o0[0]+1)-drag.o0[2];drag.grp.forEach(x=>{const o=drag.orig.get(x);let nl=Math.max(1,o[2]+dl);if(!P.free)nl=Math.min(nl,Math.max(1,L-x[0]));if(nl!=x[2]){x[2]=nl;place(drag.dm.get(x),x);drag.ch=1}});return}
  if(drag.grp){const O=drag.grp.map(x=>drag.orig.get(x)),lt=-Math.min(...O.map(o=>o[0])),ht=Math.min(...O.map(o=>(P.free?KMAX-1:L-o[2])-o[0])),lm=PLO-Math.min(...O.map(o=>o[1])),hm=PHI-Math.max(...O.map(o=>o[1])),
    dn=Math.max(lt,Math.min(ht,(t0-drag.dt)-drag.o0[0])),dp=Math.max(lm,Math.min(hm,m0-drag.o0[1])),was=n[1];
   drag.grp.forEach(x=>{const o=drag.orig.get(x);if(x[0]!=o[0]+dn||x[1]!=o[1]+dp){x[0]=o[0]+dn;x[1]=o[1]+dp;place(drag.dm.get(x),x);drag.ch=1}});if(n[1]!=was)hear(n[1]);return}
  if(drag.mode=='erase'){eraseAt(t0,m0);return}
  if(drag.mode=='size'){let nl=drag.nw&&t0<=drag.t0?(Math.min(len,L-n[0])||1):t0-n[0]+1;nl=Math.max(1,nl);if(!P.free)nl=Math.min(nl,L-n[0]);if(nl!=n[2]){n[2]=nl;place(drag.d,n);drag.ch=1}return}
  const nt=Math.max(0,Math.min(P.free?KMAX-1:L-n[2],t0-drag.dt)),nm=Math.max(PLO,Math.min(PHI,P.sl?snapScale(m0):m0));
  if(nt!=n[0]||nm!=n[1]){if(nm!=n[1])hear(nm);n[0]=nt;n[1]=nm;place(drag.d,n);drag.ch=1}};
 pra.onpointerup=pra.onpointercancel=()=>{stopHold();if(!drag)return;const d=drag;drag=null;if(d.mode=='sel'){d.box.remove();SEL.clear();if(Math.abs(d.x-d.x0)+Math.abs(d.y-d.y0)>=6)hits(d.x0,d.y0,d.x,d.y).forEach(n=>SEL.add(n));render();return}if(d.mode=='size'&&d.ch)len=d.n[2];if(d.mode!='erase')(d.grp||[d.n]).forEach(x=>grow(x[0]+x[2]-1));dirty=1;render()};
 const sync=()=>{const ch=g.clientHeight,sh=g.scrollHeight,tr=sb.clientHeight||ch,thh=Math.max(56,Math.min(1,ch/sh)*tr),mx=Math.max(1,sh-ch);th.style.height=thh+'px';th.style.top=(g.scrollTop/mx*(tr-thh))+'px';hs.max=Math.max(1,g.scrollWidth-g.clientWidth);hs.value=g.scrollLeft};
 g.onscroll=()=>{prScroll.x=g.scrollLeft;prScroll.y=g.scrollTop;if(RH>0){const q=g.scrollTop/RH;if(P.rollY!==q){P.rollY=q;dirty=1}}sync()};
 const sbMove=ev=>{const rc=sb.getBoundingClientRect(),thh=th.offsetHeight,f=Math.max(0,Math.min(1,(ev.clientY-rc.top-thh/2)/Math.max(1,rc.height-thh)));g.scrollTop=f*(g.scrollHeight-g.clientHeight)};
 sb.onpointerdown=ev=>{sb.setPointerCapture(ev.pointerId);sb._d=1;sbMove(ev)};sb.onpointermove=ev=>{if(sb._d)sbMove(ev)};sb.onpointerup=sb.onpointercancel=()=>{sb._d=0};
 inn.append(kc,pra);g.append(inn);wrap.append(sb,g);v.append(wrap,hs);
 g.scrollLeft=prScroll.x||0;g.scrollTop=prScroll.y==null?(P.rollY!=null?Math.max(0,P.rollY*RH):Math.max(0,(PHI-((c.base||60)+12*oct+12))*RH-g.clientHeight/2)):prScroll.y;prScroll.x=g.scrollLeft;prScroll.y=g.scrollTop;sync()}

function patternRangeBar(v){
  if(!loopOn)return;
  const key=String(pat),len=steps(),bars=Math.max(1,Math.ceil(len/16)),bw=76,w=bars*bw,h=34;
  if(patRangeKey!==key){patRangeKey=key;patCue=0;patRangeA=0;patRangeB=0}
  patCue=Math.max(0,Math.min(len-1,patCue|0));
  const wrap=el('div','prw'),cv=el('canvas','pruler'),info=el('span','prinfo');
  cv.width=w;cv.height=h;cv.style.width=w+'px';cv.style.height=h+'px';
  wrap.append(cv,info);v.append(wrap);
  const active=()=>patRangeActive();
  const draw=()=>{
    const x=cv.getContext('2d');x.clearRect(0,0,w,h);x.fillStyle=gdBg('#12171c');x.fillRect(0,0,w,h);
    if(active()){x.fillStyle='rgba(255,178,56,.28)';x.fillRect(patRangeA/16*bw,0,(patRangeB-patRangeA)/16*bw,h)}
    for(let b=0;b<=bars;b++){const xx=b*bw;x.fillStyle=b%4?gdLn('#344252'):'#63778d';x.fillRect(xx,0,1,h);if(b<bars){x.fillStyle='#9aabba';x.font='10px sans-serif';x.fillText('Bar '+(b+1),xx+4,12);for(let q=1;q<4;q++){x.fillStyle='#26323e';x.fillRect(xx+q*bw/4,16,1,10)}}}
    const cx=(patCue/16)*bw;x.fillStyle='#fff';x.fillRect(cx,0,2,h);
    x.fillStyle='#fff';x.beginPath();x.moveTo(cx-4,0);x.lineTo(cx+6,0);x.lineTo(cx+1,6);x.fill();
    info.textContent=active()?'Loop range: bars '+(patRangeA/16+1)+'–'+Math.ceil(patRangeB/16)+' · '+(loopOn?'Loop enabled':'Loop disabled'):'Start: bar '+(Math.floor(patCue/16)+1)+' · '+(loopOn?'Drag to set loop range':'Tap ruler to set start; enable Loop to drag a range');
  };
  const at=e=>Math.max(0,Math.min(bars-1,Math.floor((e.clientX-cv.getBoundingClientRect().left)/bw)));
  let anchor=null;
  cv.style.touchAction='none';
  cv.onpointerdown=e=>{
    cv.setPointerCapture(e.pointerId);const b=at(e);
    if(loopOn){anchor=b;patRangeA=b*16;patRangeB=Math.min(len,(b+1)*16);patCue=patRangeA}
    else patCue=Math.min(len-1,b*16);
    draw();
  };
  cv.onpointermove=e=>{if(anchor==null)return;const b=at(e),lo=Math.min(anchor,b),hi=Math.max(anchor,b);patRangeA=lo*16;patRangeB=Math.min(len,(hi+1)*16);patCue=patRangeA;draw()};
  cv.onpointerup=cv.onpointercancel=()=>{if(anchor!=null&&loopOn){step=0;if(G)G.cp=null}anchor=null;draw()};
  draw();
}
function render0(){
  const v=$('view');$('velc').replaceChildren();v.innerHTML='';v.onclick=v.onpointerdown=v.onpointermove=v.onpointerup=v.onpointercancel=null;v.className='';if(tab=='Song')v.style.setProperty('--bw',bw+'px');else v.style.removeProperty('--bw');$('bpm').value=P.bpm;$('swing').value=P.swing;$('mode').textContent=song?'Song mode':'Pattern mode';
  const want=tab=='Beat'?'d':tab=='Notes'?'k':null;if(want){if(pk(pat)==want)lastPat[want]=pat;else{const lp=lastPat[want],f=(lp!=null&&P.pats[lp]&&pk(lp)==want)?lp:P.pats.findIndex((_,i)=>pk(i)==want);if(f>=0)pat=f}}
  $('pat').replaceChildren(...P.pats.map((_,i)=>want&&pk(i)!=want?null:new Option((want?'':(pk(i)=='k'?'\u{1F3B9} ':'\u{1F941} '))+pname(i),i)).filter(Boolean));$('pat').value=pat;$('plen').value=+(steps()/4).toFixed(2);$('plen').max=pk(pat)=='k'?16384:128;
  $('loop').className=loopOn?'on':'';$('met').className=met?'on':'';$('count').className=countIn?'on':'';
  [...$('tabs').children].forEach(b=>{if(b.dataset.rc73){b.classList.remove('on');return}b.className=b.textContent==tab?'on':''});syncBeatTools();
  if(tab=='Beat'){
    if(pk(pat)!='d'){v.append(el('p','','Beat is for Drum Patterns only. Press + New Drum Pattern to make one.'));return}
    patternRangeBar(v);
    if(!P.ch[sel]||!drum(P.ch[sel]))sel=P.ch.findIndex(drum);
    P.ch.forEach((c,i)=>{if(c.type=='audio'||!drum(c))return;
      const r=row(v,c.name,COL[i%8],()=>{ctx();if(drum(c))voiceVel(G,i,ac.currentTime,0,.2,.9);else{sel=i;tab='Notes';render()}});
      r.append(led(i));
      r.append(el('button','gear'+(c.fx&&c.fx.on?' on':''),'⚙',()=>chEdit(i)));
      for(let t=0;t<steps();t++){const has=notes(i).some(n=>n[0]==t);cell(r,t,has,()=>{sel=i;if(!has)grow(t);const a=notes(i);P.pats[pat][i]=has?a.filter(n=>n[0]!=t):a.concat([[t,c.base||0,1,.9]])})}});
    if(P.ch[sel]&&P.ch[sel].type!='audio'){{const vp=el('p','tiny','Velocity for '+P.ch[sel].name);vp.dataset.keep=1;v.append(vp)}velLane(v,sel)}
    bar(v,[['+ Drum from audio file',addDrums],['Fill 1/4',()=>fillSel(4)],['Fill 1/8',()=>fillSel(2)],['Fill 1/16',()=>fillSel(1)],['Shift ←',()=>shiftSel(-1)],['Shift →',()=>shiftSel(1)],['Humanize',humanizeSel],['Clear ch',()=>{snap();delete P.pats[pat][sel];render()}]]);
    v.append(el('p','','LED mutes a channel. Gear opens sample/chorus. Bottom graph is velocity for the selected instrument.'))}
  if(tab=='Notes'){v.classList.add('nt');patBar(v);
    if(pk(pat)!='k'){v.append(el('p','','Notes is for Piano Roll Patterns only. Press + New Piano Roll Pattern to make one.'));return}
    patternRangeBar(v);
    if(!P.ch[sel]||drum(P.ch[sel])||P.ch[sel].type=='audio'){const k=P.ch[P.nsel];sel=(k&&!drum(k)&&k.type!='audio')?P.nsel:P.ch.findIndex(c=>!drum(c)&&c.type!='audio')}if(sel<0){v.append(el('p','','Add a synth from Browser first.'));return}P.nsel=sel;const c=P.ch[sel];
    {const sk=pat+':'+sel;if(sk!=selKey){SEL.clear();selKey=sk}const nx=notes(sel);[...SEL].forEach(n=>{if(!nx.includes(n))SEL.delete(n)})}
    {const b0=v.querySelector('.bar'),ts=el('select');ts.title='Track';P.ch.forEach((o,i)=>{if(!drum(o)&&o.type!='audio')ts.add(new Option(o.name,i))});ts.value=sel;ts.onchange=()=>{sel=+ts.value;render()};b0.prepend(el('button','nplay'+(timer?' on':''),timer?'Stop':'Play',()=>$('play').click()),el('span','tiny','Track'),ts)}
    bar(v,[['Octave −',()=>{oct=Math.max(-4,oct-1);prScroll.y=null;render()}],['Octave +',()=>{oct=Math.min(5,oct+1);prScroll.y=null;render()}],['⚙ Settings',()=>chEdit(sel),!!(c.fx&&c.fx.on)],['Shift ←',()=>shiftSel(-1)],['Shift →',()=>shiftSel(1)],['Shift ↑',()=>shiftPitch(1)],['Shift ↓',()=>shiftPitch(-1)],['Double len',doublePat],['Freeplay',()=>{P.free=!P.free;render()},!!P.free],['Import MIDI',()=>pick('*/*',importMidi)]]);
    bar(v,[['✎ Draw',()=>{prTool='draw';render()},prTool=='draw'],['✥ Drag',()=>{prTool='drag';render()},prTool=='drag'],['⌫ Erase',()=>{prTool='erase';render()},prTool=='erase'],['▭ Select',()=>{prTool='select';render()},prTool=='select'],['Copy',selCopy],['Cut',selCut],['Paste',selPaste],['Zoom +',()=>zoomRoll(1.25)],['Zoom −',()=>zoomRoll(.8)],['⌨ Typing '+(kbOn?'on':'off'),()=>{kbOn=!kbOn;render()},kbOn],['● Rec keys',()=>{kbRec=!kbRec;render()},kbRec],...(c.type=='sf2'?[['GEM SF PLAYER',()=>sfEdit(sel)]]:[]),...(c.type=='dx10'?[['GEMMIE DX10',()=>dxEdit(sel)]]:[]),...(c.type=='gembass'?[['GemBass',()=>bassEdit(sel)]]:[]),...(c.type=='x1987'?[['GEM-X1987',()=>x7Edit(sel)]]:[]),...(c.type=='3x'?[['3x-Gem',()=>xgEdit(sel)]]:[])]);
    {const tb=v.lastChild,kp=el('select'),ss=el('select');kp.title='Keyboard pitch: raises every key you play by 0 to +1100 cents';
     NN2.forEach((n,k)=>kp.add(new Option('Key '+n+(k?' +'+k*100+'c':' 0'),k)));kp.value=P.kt|0;kp.onchange=()=>{P.kt=+kp.value;dirty=1;kp.blur()};
     Object.keys(SCALES).forEach(k=>ss.add(new Option(k==='Off'?'Scale: off':k,k)));ss.value=scT();ss.onchange=()=>{P.st=ss.value;dirty=1;render()};tb.append(kp,ss);if(P.sl)P.sl=false}
    {const tb=v.lastChild;[...tb.children].forEach(b=>{const t=b.textContent;if(t=='Copy'||t=='Cut'||t=='Paste'){const off=t=='Copy'?false:t=='Cut'?!SEL.size:!PCLIP.length;b.disabled=off;b.classList.toggle('dis',off)}})}
    {const hp=el('p','tiny','Keys: Z–M low octave · Q–P high octave · ↑/↓ octave · root '+NN2[(c.base||0)%12]+(Math.floor(((c.base||0)+12*oct)/12)-1)+' · last: '),hb=el('b','','-');hb.id='kbi';hp.append(hb);v.append(hp)}
    pianoRoll(v,c);
    velLane($('velc'),sel)}
  if(tab=='Song')songView(v);
  if(tab=='Mix'){
    const row=el('div','mixrow');v.append(row);
    // master
    {const s=el('div','strip');s.style.setProperty('--c','#ffb238');s.append(el('b','','Master'),mt('m'));
      s.append(el('button',P.masterBlood&&P.masterBlood.on?'on':'','BO',()=>bloodEdit(-1)));s.append(el('button',masterCpOn()?'on':'','Cp',()=>cpEdit(-1)));
      const f=el('div','fader'),inp=el('input');inp.type='range';inp.min=0;inp.max=2;inp.step=.01;inp.value=P.master??1;
      inp.onpointerdown=snap;inp.oninput=()=>{P.master=+inp.value;mix();dirty=1};f.append(wvCv('m'),inp,mtVert('m'));s.append(f);row.append(s)}
    P.ch.forEach((c,i)=>{const s=el('div','strip');s.style.setProperty('--c',COL[i%8]);s.append(el('b','',c.name));
      const ms=el('div','bar');
      ms.append(el('button',c.mute?'on':'','M',()=>{snap();c.mute=!c.mute;mix();render()}));
      ms.append(el('button',c.solo?'on':'','S',()=>{snap();c.solo=!c.solo;mix();render()}));
      ms.append(el('button','','✎',()=>{const n=prompt('Channel name',c.name);if(n){snap();c.name=n;render()}}));
      ms.append(el('button',c.fx&&c.fx.on?'on':'','⚙',()=>chEdit(i)));if(c.type=='dx10')ms.append(el('button','on','DX',()=>dxEdit(i)));if(c.type=='gembass')ms.append(el('button','on','Bass',()=>bassEdit(i)));if(c.type=='3x')ms.append(el('button','on','3x',()=>xgEdit(i)));if(c.type=='x1987')ms.append(el('button','on','X7 Menu',()=>x7Edit(i)));ms.append(el('button',eqOn(c)?'on':'','EQ',()=>eqEdit(i)));ms.append(el('button',c.rev>0?'on':'','Rv',()=>rvEdit(i)));ms.append(el('button',bloodOn(c)?'on':'','BO',()=>bloodEdit(i)));ms.append(el('button',dlyOn(c)?'on':'','Dl',()=>dlyEdit(i)));ms.append(el('button',gbOn(c)?'on':'','GB',()=>gbEdit(i)));ms.append(el('button',cpOn(c)?'on':'','Cp',()=>cpEdit(i)));
      s.append(ms);
      const f=el('div','fader'),inp=el('input');inp.type='range';inp.min=0;inp.max=4;inp.step=.01;inp.value=c.vol;
      inp.onpointerdown=snap;inp.oninput=()=>{c.vol=+inp.value;mix();dirty=1};f.append(wvCv(i),inp,mtVert(i));s.append(f);
      const pa=el('label','','Pan %');const par=el('input');par.type='range';par.min=0;par.max=100;par.step=1;par.value=c.panAmt==null?100:c.panAmt;par.onpointerdown=snap;par.oninput=()=>{c.panAmt=+par.value;mix();dirty=1};pa.append(par);s.append(pa);
      const pan=el('label','','L / R');const pr=el('input');pr.type='range';pr.min=-1;pr.max=1;pr.step=.01;pr.value=c.pan;pr.onpointerdown=snap;pr.oninput=()=>{c.pan=+pr.value;mix();dirty=1};pan.append(pr);s.append(pan);
      const cut=el('label','','Cut');const cr=el('input');cr.type='range';cr.min=0;cr.max=1;cr.step=.01;cr.value=c.cut;cr.onpointerdown=snap;cr.oninput=()=>{c.cut=+cr.value;mix();dirty=1};cut.append(cr);s.append(cut);
      const rev=el('label','','Rev');const rr=el('input');rr.type='range';rr.min=0;rr.max=1;rr.step=.01;rr.value=c.rev;rr.onpointerdown=snap;rr.oninput=()=>{c.rev=+rr.value;mix();dirty=1};rev.append(rr);s.append(rev);
      row.append(s)})}
  if(tab=='Browser'){
    v.append(el('p','','Kit samples — preview or add to the rack.'));
    Object.keys(KALL).forEach(k=>{KALL[k].forEach(f=>{const line=el('div','line');line.className='line';
      const b=el('b','',k+' · '+f);line.append(b);
      line.append(el('button','','Preview',()=>{ctx();const id='kit:'+f;if(bufs[id]){const s=ac.createBufferSource();s.buffer=bufs[id];s.connect(G.out);s.start()}}));
      line.append(el('button','','Add',()=>{if(P.ch.some(c=>c.id==='kit:'+f))return alert('Already on the rack');snap();P.ch.push(mk(k+(KALL[k][0]==f?'':' '+f),'sample',kitSound(k,f)));render()}));
      const wrap=el('div','brow');wrap.append(line);v.append(wrap)})});
    bar(v,[['+ 3x-Gem',()=>{snap();P.ch.push(mk('3x-Gem','3x',{base:48,vol:.4,rev:.2,osc:copy(OSC3)}));sel=P.ch.length-1;render();xgEdit(sel)}],['+ GEM-X1987',()=>{snap();P.ch.push(mk('GEM-X1987','x1987',{base:60}));sel=P.ch.length-1;render();x7Edit(sel)}],['Open GEM-X1987 menu',()=>{const i=P.ch.findIndex((c,k)=>k==sel&&c.type=='x1987'),j=i<0?P.ch.findIndex(c=>c.type=='x1987'):i;if(j<0)return alert('Tap + GEM-X1987 first.');x7Edit(j)}],['+ Gemmie Slap M1',()=>{snap();P.ch.push(mk('Slap M1','m1',{base:34}));sel=P.ch.length-1;render()}],['+ GEMMIE DX10',()=>{snap();P.ch.push(mk('GEM DX10','dx10',{base:60,vol:.55,rev:.22}));sel=P.ch.length-1;render()}],['+ GemBass',()=>{snap();P.ch.push(mk('GemBass','gembass',{base:36,vol:.8,bass:BASSDEF.slice()}));sel=P.ch.length-1;render();bassEdit(sel)}],['+ Import samples',addDrums],['+ Import SF2',()=>sfImport(null)],['+ Synth sine',()=>{snap();P.ch.push(mk('Sine','sine',{base:60,vol:.45}));render()}],['+ Synth saw',()=>{snap();P.ch.push(mk('Saw','sawtooth',{base:36,cut:.5}));render()}],['+ Synth square',()=>{snap();P.ch.push(mk('Square','square',{base:60,vol:.4}));render()}],['+ Pad + chorus',()=>{snap();P.ch.push(mk('Pad','sine',{base:48,vol:.35,rev:.4,fx:{on:true,type:2,mix:.55,noise:.05,out:0,mono:false,speed:1}}));render()}]]);
    v.append(el('p','','All samples ship in the app. Nothing is downloaded. Synths open on Notes; samples on Beat.'))}
  if(tab=='File'){
    bar(v,[['Save project',()=>save('song.GemDAW',new Blob([JSON.stringify(P)]))],['Open project',()=>pick('*/*',async f=>{try{const q=JSON.parse(await f.text());if(!q.ch||!q.pats)throw 0;stop();snap();P=upgrade(q);prScroll.y=null;await decode();render()}catch(e){alert('That file is not a GemDAW project.')}})],['Export…',exportDlg],['New project',()=>{if(confirm('Wipe the current project?')){stop();snap();P=fresh();prScroll.y=null;render()}}]]);
    v.append(el('p','','GemDAW 1.0.0.0-rc73. Offline only. Autosaves on this device (IndexedDB). No cloud, no AI, no network. Export renders the Song arrangement to WAV, FLAC, MP3, M4A or OGG.'));v.append(el('p','','Audio engine: '+LATN[lat]+(ac?' · output latency about '+Math.round(((ac.baseLatency||0)+(ac.outputLatency||0))*1000)+' ms':'')+' · render cache: '+CA.size+' entries (memory only, never saved).'));[...v.children].forEach(k=>k.dataset.keep=1)}
}
