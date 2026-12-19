// Song view, modelled on ACID Pro: tracks down the side, clips placed anywhere on a bar timeline.
// Tools: Edit (move / resize edges / move between tracks), Draw, Erase, Split, Hand (scroll).
// Snap: Bar, 1/2, Beat, 1/16. Ruler: tap = play-start cursor, with Loop on drag = loop region.
// Data: P.clips = [{t:'p0'|audioId, s:startStep, l:lengthSteps}], 16 steps per bar.
let lastClk=null,tlz=64,snapV=16,selClip=null,TLph=null,tlLast=0;let padOn=false,padInvert=false;try{padOn=localStorage.lrpad=='1';padInvert=localStorage.lrpadinvert=='1'}catch(e){}
const LH=44,RH=22,HW=86,PK={};
const tlPadOrient=()=>innerWidth>=innerHeight?'landscape':'portrait';let tlPadOrientation=tlPadOrient(),tlPadCustom=null;
function tlPadPlace(reset=false){
  const p=document.getElementById('tlpad'),v=document.getElementById('view');if(!p||!v)return;
  if(reset)tlPadCustom=null;
  const r=v.getBoundingClientRect(),maxX=Math.max(0,innerWidth-p.offsetWidth),maxY=Math.max(0,innerHeight-p.offsetHeight);
  const clamp=(n,hi)=>Math.max(0,Math.min(hi,n));
  const defLeft=r.left+10,defTop=Math.max(r.top+60,r.bottom-p.offsetHeight-10);
  const left=clamp(tlPadCustom?tlPadCustom.left:defLeft,maxX),top=clamp(tlPadCustom?tlPadCustom.top:defTop,maxY);
  p.style.left=left+'px';p.style.top=top+'px';
  if(tlPadCustom)tlPadCustom={left,top};
}
function tlPadViewportChanged(){const o=tlPadOrient(),reset=o!==tlPadOrientation;tlPadOrientation=o;tlPadPlace(reset)}
try{new ResizeObserver(()=>tlPadPlace(false)).observe(document.getElementById('view'))}catch(e){}
addEventListener('resize',tlPadViewportChanged);addEventListener('orientationchange',tlPadViewportChanged);
try{if(screen.orientation&&screen.orientation.addEventListener)screen.orientation.addEventListener('change',tlPadViewportChanged)}catch(e){}
const isPat=id=>/^p\d+$/.test(id),sc=()=>P.clips.includes(selClip)?selClip:null;
const tlLanes=()=>P.pats.map((_,p)=>({id:'p'+p,name:pname(p),col:COL[p%8]})).concat(P.ch.map((c,i)=>c.type=='audio'?{id:c.id,name:c.name,col:COL[i%8],au:1,i}:null).filter(Boolean));
// Overwrite overlaps on the same track, like ACID does
function place(c){const e=c.s+c.l,out=[];
  P.clips.forEach(o=>{if(o===c||o.t!=c.t||o.s>=e||o.s+o.l<=c.s){out.push(o);return}
    if(o.s<c.s){const r=o.s+o.l;o.l=c.s-o.s;out.push(o);if(r>e)out.push({t:o.t,s:e,l:r-e})}
    else if(o.s+o.l>e){o.l=o.s+o.l-e;o.s=e;out.push(o)}});
  P.clips=out;P.bars=Math.max(P.bars,Math.ceil(e/16));dirty=1}
function peaks(id){if(!PK[id]&&bufs[id]){const b=bufs[id].getChannelData(0),n=400,o=new Float32Array(n),st=Math.floor(b.length/n)||1;
  for(let i=0;i<n;i++){let m=0;for(let k=i*st;k<(i+1)*st&&k<b.length;k+=8)m=Math.max(m,Math.abs(b[k]));o[i]=m}PK[id]=o}return PK[id]}
function tlHead(s){if(!TLph||tab!='Song')return;TLph.style.transition=s<tlLast?'none':'left '+sd()+'s linear';tlLast=s;TLph.style.left=s*tlz/16+'px'}
function dupClip(){const c=sc();if(!c)return alert('Select a clip first (Edit tool).');snap();const n={t:c.t,s:c.s+c.l,l:c.l};P.clips.push(n);place(n);selClip=n;render()}
function delClip(){const c=sc();if(!c)return alert('Select a clip first (Edit tool).');snap();P.clips=P.clips.filter(o=>o!==c);selClip=null;render()}
function splitCur(){const c=P.clips.find(o=>cue>o.s&&cue<o.s+o.l);if(!c)return alert('Tap the ruler inside a clip first to put the cursor there.');snap();const r={t:c.t,s:cue,l:c.s+c.l-cue};c.l=cue-c.s;P.clips.push(r);selClip=r;render()}
function songView(v){
  if(!['edit','draw','erase','split','hand'].includes(tool)||(padOn&&tool=='hand'))tool='edit';
  bar(v,[['Edit','edit'],['Draw','draw'],['Erase','erase'],['Split','split'],...(padOn?[]:[['Hand','hand']])].map(([t,k])=>[t,()=>{tool=k;render()},tool==k]));
  bar(v,[...[['Bar',16],['1/2',8],['Beat',4],['1/16',1]].map(([t,s])=>['Snap '+t,()=>{snapV=s;render()},snapV==s]),['Zoom −',()=>{tlz=Math.max(16,tlz/1.4);render()}],['Zoom +',()=>{tlz=Math.min(200,tlz*1.4);render()}]]);
  bar(v,[[rec?'Stop rec':'Record',record,!!rec],['Import loop',()=>pick('*/*',importLoop)],['Duplicate',dupClip],['Delete',delClip],['Split @cursor',splitCur],['+8 bars',()=>{snap();P.bars+=8;render()}],['−4 bars',()=>{const e=Math.max(4,...P.clips.map(c=>Math.ceil((c.s+c.l)/16)));if(P.bars>e){snap();P.bars=Math.max(e,P.bars-4);render()}}],['Clear loop',()=>{snap();P.loopA=0;P.loopB=Math.min(4,P.bars);render()}]]);
  const lanes=tlLanes(),W=Math.min(30000,Math.ceil(P.bars*tlz)+40),H=lanes.length*LH,pp=tlz/16;
  const g=el('div','tl'),rul=el('canvas','tlr'),hd=el('div','tlh'),wrap=el('div','tlw'),cv=el('canvas','tlb'),ph=el('div','tlp');
  g.style.gridTemplateColumns=HW+'px '+W+'px';rul.width=W;rul.height=RH;cv.width=W;cv.height=H;TLph=ph;
  g.append(el('div','tlc','Tracks'),rul,hd,wrap);wrap.append(cv,ph);v.append(g);
  if(padOn){const o=document.getElementById('tlpad');if(o)o.remove();const pad=el('div','');pad.id='tlpad';const dot=el('i'),lb=el('b','','MOVE'),grip=el('button','tlpad-grip','✥');grip.type='button';grip.title='Move mousepad';grip.setAttribute('aria-label','Move mousepad');pad.append(dot,lb,grip);v.append(pad);let pn=null,gp=null;
   pad.onpointerdown=e=>{if(e.target===grip||grip.contains(e.target))return;pad.setPointerCapture(e.pointerId);pn={x:e.clientX,y:e.clientY,s:v.scrollLeft,t:v.scrollTop};pad.classList.add('on')};
   pad.onpointermove=e=>{if(!pn)return;const dir=padInvert?-1:1;v.scrollLeft=pn.s-(e.clientX-pn.x)*3.5*dir;v.scrollTop=pn.t-(e.clientY-pn.y)*2.5*dir;const r=pad.getBoundingClientRect();dot.style.left=Math.max(0,Math.min(100,(e.clientX-r.left)/r.width*100))+'%';dot.style.top=Math.max(0,Math.min(100,(e.clientY-r.top)/r.height*100))+'%'};
   pad.onpointerup=pad.onpointercancel=()=>{pn=null;pad.classList.remove('on');dot.style.left=dot.style.top='50%'};
   grip.onpointerdown=e=>{e.preventDefault();e.stopPropagation();const r=pad.getBoundingClientRect();gp={x:e.clientX,y:e.clientY,left:r.left,top:r.top};grip.setPointerCapture(e.pointerId);pad.classList.add('moving')};
   grip.onpointermove=e=>{if(!gp)return;e.preventDefault();const maxX=Math.max(0,innerWidth-pad.offsetWidth),maxY=Math.max(0,innerHeight-pad.offsetHeight),left=Math.max(0,Math.min(maxX,gp.left+e.clientX-gp.x)),top=Math.max(0,Math.min(maxY,gp.top+e.clientY-gp.y));pad.style.left=left+'px';pad.style.top=top+'px';tlPadCustom={left,top}};
   grip.onpointerup=grip.onpointercancel=()=>{gp=null;pad.classList.remove('moving')};tlPadPlace()}
  lanes.forEach(l=>{const b=el('button','tln',l.name,()=>{if(l.au)chEdit(l.i);else{pat=+l.id.slice(1);tab=pk(pat)=='k'?'Notes':'Beat';render()}}),lm=()=>l.au?!!P.ch[l.i].mute:!!(P.pm&&P.pm[l.id]),lq=el('span','tll'+(lm()?'':' on'));lq.title='Mute / unmute';lq.onclick=e=>{e.stopPropagation();snap();if(l.au){P.ch[l.i].mute=!P.ch[l.i].mute;mix()}else{P.pm=P.pm||{};P.pm[l.id]=!P.pm[l.id]}dirty=1;render()};b.append(lq);b.style.setProperty('--c',l.col);hd.append(b)});
  ph.style.left=(timer?tlLast:cue)*pp+'px';
  function draw(){const x=cv.getContext('2d'),r=rul.getContext('2d');x.clearRect(0,0,W,H);
    lanes.forEach((l,i)=>{x.fillStyle=i%2?'#1e2630':'#222c37';x.fillRect(0,i*LH,W,LH)});
    if(loopOn){x.fillStyle='rgba(255,178,56,.13)';x.fillRect(P.loopA*tlz,0,(P.loopB-P.loopA)*tlz,H)}
    for(let b=0;b<=P.bars;b++){x.fillStyle=b%4?'#2c3948':'#44566b';x.fillRect(b*tlz,0,1,H);if(tlz>=90&&b<P.bars)for(let k=1;k<4;k++){x.fillStyle='#27323f';x.fillRect(b*tlz+k*tlz/4,0,1,H)}}
    P.clips.forEach(c=>{const li=lanes.findIndex(l=>l.id==c.t);if(li<0)return;const l=lanes[li],X=c.s*pp,w=c.l*pp,y=li*LH+3,h=LH-6;
      const mu=l.au?!!P.ch[l.i].mute:!!(P.pm&&P.pm[l.id]);x.fillStyle=l.col;x.globalAlpha=mu?.3:.9;x.beginPath();x.roundRect(X,y,w,h,4);x.fill();x.globalAlpha=1;x.save();x.beginPath();x.rect(X,y,w,h);x.clip();x.fillStyle='rgba(18,23,28,.7)';
      if(!l.au){const p=+l.id.slice(1),L=steps(p);P.ch.forEach((ch,ci)=>(P.pats[p][ci]||[]).forEach(n=>{for(let o=n[0];o<c.l;o+=L)x.fillRect(X+o*pp,y+h-5-(drum(ch)?(ci%8)*(h-12)/8:((n[1]%24)/24)*(h-12)),Math.max(1.5,(n[2]||1)*pp),2)}))}
      else{const pk=peaks(c.t),ch=P.ch[l.i];if(pk){const per=ch.bars*16*pp;for(let px=0;px<w;px+=2){const m=pk[Math.floor(((px%per)/per)*400)]||0;x.fillRect(X+px,y+h/2-m*h/2,1,Math.max(1,m*h))}}}
      x.fillStyle='#12171c';x.font='10px sans-serif';x.fillText(l.name,X+4,y+10);x.restore();
      if(c===sc()){x.strokeStyle='#fff';x.lineWidth=2;x.beginPath();x.roundRect(X+1,y+1,w-2,h-2,4);x.stroke()}});
    r.fillStyle='#12171c';r.fillRect(0,0,W,RH);if(loopOn){r.fillStyle='rgba(255,178,56,.5)';r.fillRect(P.loopA*tlz,0,(P.loopB-P.loopA)*tlz,RH)}
    r.fillStyle='#8b9bab';r.font='10px sans-serif';const every=tlz<40?4:tlz<70?2:1;for(let b=0;b<=P.bars;b++){r.fillRect(b*tlz,b%every?14:6,1,RH);if(b%every==0)r.fillText(b+1,b*tlz+3,11)}
    r.fillStyle='#fff';r.beginPath();r.moveTo(cue*pp-5,0);r.lineTo(cue*pp+5,0);r.lineTo(cue*pp,9);r.fill()}
  draw();
  const snapTo=x=>Math.max(0,Math.round(x/snapV)*snapV),at=(ev,e)=>ev.clientX-e.getBoundingClientRect().left,hit=(px,py)=>{const l=lanes[Math.floor(py/LH)];return l&&P.clips.find(c=>c.t==l.id&&px>=c.s*pp&&px<(c.s+c.l)*pp)};
  let drag=null;cv.style.touchAction=tool=='hand'?'auto':'none';
  cv.onpointerdown=ev=>{if(tool=='hand')return;const px=at(ev,cv),py=ev.clientY-cv.getBoundingClientRect().top,li=Math.floor(py/LH),l=lanes[li];if(!l)return;const c=hit(px,py);cv.setPointerCapture(ev.pointerId);
    if(tool=='erase'){drag={er:1};if(c){snap();P.clips=P.clips.filter(o=>o!==c)}draw();return}
    if(tool=='split'){if(c){const sp=snapTo(px/pp);if(sp>c.s&&sp<c.s+c.l){snap();const n={t:c.t,s:sp,l:c.s+c.l-sp};c.l=sp-c.s;P.clips.push(n);selClip=n}}draw();return}
    if(tool=='draw'&&!c){snap();const n={t:l.id,s:snapTo(px/pp),l:snapV};P.clips.push(n);selClip=n;drag={m:'r',c:n,ox:px,s0:n.s,l0:n.l,li};draw();return}
    if(!c){selClip=null;if(tool=='move')drag={pan:1,x0:ev.clientX,s0:v.scrollLeft};draw();return}
    if(l.au&&tool=='edit'){const nt=Date.now();if(lastClk&&lastClk.c===c&&nt-lastClk.t<450){lastClk=null;drag=null;auEdit(l.i);return}lastClk={c,t:nt}}
    snap();selClip=c;drag={m:tool=='move'?'m':px-c.s*pp<8?'l':px>(c.s+c.l)*pp-8?'r':'m',c,ox:px,s0:c.s,l0:c.l,li};draw()};
  cv.onpointermove=ev=>{if(!drag)return;if(drag.pan){v.scrollLeft=drag.s0-(ev.clientX-drag.x0);return}const px=at(ev,cv),py=ev.clientY-cv.getBoundingClientRect().top,c=drag.c;
    if(drag.er){const h=hit(px,py);if(h){P.clips=P.clips.filter(o=>o!==h);draw()}return}
    const d=(px-drag.ox)/pp;
    if(drag.m=='m'){c.s=tool=='move'?Math.max(0,Math.round(drag.s0+d)):snapTo(drag.s0+d);const n=lanes[Math.max(0,Math.min(lanes.length-1,Math.floor(py/LH)))];if(n&&!n.au==!lanes[drag.li].au)c.t=n.id}
    else if(drag.m=='l'){const e=drag.s0+drag.l0,ns=Math.min(snapTo(drag.s0+d),e-1);c.s=ns;c.l=e-ns}
    else c.l=Math.max(snapV,snapTo(drag.s0+drag.l0+d)-c.s);draw()};
  cv.onpointerup=cv.onpointercancel=()=>{if(drag&&!drag.er&&!drag.pan)place(drag.c);drag=null;draw()};
  let ra=null;rul.style.touchAction=loopOn?'none':'auto';
  rul.onpointerdown=ev=>{const x=at(ev,rul);if(loopOn){ra=Math.max(0,Math.min(P.bars-1,Math.floor(x/tlz)));snap();P.loopA=ra;P.loopB=ra+1;rul.setPointerCapture(ev.pointerId);draw()}
    else{cue=Math.max(0,Math.round(x/pp/snapV)*snapV);if(timer){stop();start()}ph.style.transition='none';ph.style.left=cue*pp+'px';draw()}};
  rul.onpointermove=ev=>{if(ra==null)return;const b=Math.max(0,Math.min(P.bars-1,Math.floor(at(ev,rul)/tlz)));P.loopA=Math.min(ra,b);P.loopB=Math.max(ra,b)+1;draw()};
  rul.onpointerup=rul.onpointercancel=()=>{ra=null};
  v.append(el('p','','Edit: drag a clip to move it (also up/down between tracks), drag its edges to resize, tap to select. Draw: drag on a track to paint a clip. Split: tap a clip. Ruler: tap to set where playback starts; with Loop on, drag to set the loop. Hand: scroll with your finger.'))}
