function click(g,t,hi){const o=g.x.createOscillator();o.frequency.value=hi?1600:1100;o.connect(env(g,g.out,t,.4,.04));o.start(t);o.stop(t+.05)}
const mt=i=>{const e=el('div','mt');e.dataset.i=i;e.append(el('i'));return e};
// Per-strip live waveform (vertical): only for channels that play in the current pattern / song and are audible
function wvHas(i){const c=P.ch[i];if(!c)return false;if(c.type=='audio')return song&&P.clips.some(o=>o.t==c.id);
 if(song)return P.clips.some(o=>/^p\d+$/.test(o.t)&&((P.pats[+o.t.slice(1)]||{})[i]||[]).length>0);return((P.pats[pat]||{})[i]||[]).length>0}
const wvOn=i=>{const c=P.ch[i];return!!c&&wvHas(i)&&!c.mute&&!(P.ch.some(o=>o.solo)&&!c.solo)};
function wvCv(i){const cv=el('canvas','wvc');cv.width=56;cv.height=280;cv.dataset.i=i;const on=i=='m'?P.ch.some((c,k)=>wvOn(k)):wvOn(i);cv.dataset.on=on?1:0;
 const x=cv.getContext('2d');if(x){x.fillStyle='#0e1318';x.fillRect(0,0,56,280);if(on){x.fillStyle='#2a3542';x.fillRect(27,0,2,280)}}return cv}
const wvBuf={};
function drawWaves(){document.querySelectorAll('.wvc').forEach(cv=>{const x=cv.getContext('2d');if(!x)return;const W=cv.width,H=cv.height,i=cv.dataset.i;x.fillStyle='#0e1318';x.fillRect(0,0,W,H);if(cv.dataset.on!='1')return;
  const a=i=='m'?G.an:G.s[i]&&G.s[i].a;x.fillStyle='#2a3542';x.fillRect(W/2-1,0,2,H);if(!a)return;const n=a.fftSize,d=wvBuf[n]||(wvBuf[n]=new Uint8Array(n));a.getByteTimeDomainData(d);
  x.strokeStyle=i=='m'?'#ffb238':COL[i%8];x.lineWidth=2;x.beginPath();for(let y=0;y<H;y+=2){const v=(d[Math.floor(y/H*n)]-128)/128,px=Math.max(1,Math.min(W-1,W/2+v*W/2*2));y?x.lineTo(px,y):x.moveTo(px,y)}x.stroke()})}
const mtVert=i=>{const e=el('div','meter');e.dataset.i=i;e.append(el('i'));return e};
function parseMidi(buf){const d=new DataView(buf),u=new Uint8Array(buf);let p=0;const str=n=>{let s='';while(n--)s+=String.fromCharCode(u[p++]);return s};
 if(str(4)!='MThd')throw 0;p+=4;const nt=d.getUint16(p+2),div=d.getUint16(p+4);p+=6;if(!div||div&32768)throw 0;const notes=[],names=[];let tempo=0;
 for(let tr=0;tr<nt&&p+8<=u.length;tr++){if(str(4)!='MTrk')break;const end=Math.min(u.length,p+4+d.getUint32(p));p+=4;let tick=0,run=0;const pg=[],open={};
  const vl=()=>{let v=0,b;do{b=u[p++];v=v*128+(b&127)}while(b&128&&p<end);return v};
  while(p<end){tick+=vl();let s=u[p];
   if(s==255){const ty=u[p+1];p+=2;const n=vl();if(ty==3&&!names[tr])names[tr]=str(n);else{if(ty==81&&!tempo)tempo=u[p]<<16|u[p+1]<<8|u[p+2];p+=n}}
   else if(s==240||s==247){p++;p+=vl()}
   else{if(s&128){run=s;p++}else s=run;const hi=s>>4,ch=s&15;
    if(hi==9||hi==8){const k=u[p],v=u[p+1],key=ch*128+k;p+=2;if(hi==9&&v){open[key]=open[key]||{t:tick,v,pg:pg[ch]|0}}else if(open[key]){const o=open[key];delete open[key];notes.push({tr,ch,k,t:o.t,d:Math.max(1,tick-o.t),v:o.v,pg:o.pg})}}
    else if(hi==12){pg[ch]=u[p];p++}else if(hi==13)p++;else p+=2}}
  p=end}
 return{div,tempo,notes,names}}
async function importMidi(f){try{const m=parseMidi(await f.arrayBuffer());if(!m.notes.length)throw 0;const c=P.ch[sel],keys={};
 m.notes.forEach(n=>{const k=n.tr+':'+n.ch;(keys[k]=keys[k]||[]).push(n)});const tr=Object.keys(keys),
 list=tr.map((k,i)=>(i+1)+') '+(m.names[+k.split(':')[0]]||'Track '+k)+(k.endsWith(':9')?' (drums)':'')+' - '+keys[k].length+' notes').join('\n');
 const ans=prompt('Import into "'+c.name+'". Which track?\n'+list+'\nBlank = all notes · 0 = all except drums','');if(ans==null)return;
 const src=ans.trim()===''?m.notes:+ans>0&&tr[+ans-1]?keys[tr[+ans-1]]:m.notes.filter(n=>n.ch!=9);if(!src.length)throw 0;
 const q=m.div/4,MAX=512,all=src.map(n=>{const s=Math.round(n.t/q);return[s,n.k,Math.max(1,Math.round((n.t+n.d)/q)-s),n.v/127]}),ns=all.filter(n=>n[0]<MAX),end=Math.max(...ns.map(n=>n[0]+n[2])),L=Math.min(MAX,Math.ceil(end/16)*16);
 snap();const rep=notes(sel).length&&confirm('Replace the notes already on "'+c.name+'" in this pattern?\nOK = replace, Cancel = add on top'),out=rep||!notes(sel).length?[]:notes(sel).slice(),seen=new Set(out.map(n=>n[0]+':'+n[1]));
 ns.forEach(n=>{const k=n[0]+':'+n[1];if(seen.has(k))return;seen.add(k);n[2]=Math.min(n[2],L-n[0]);out.push(n)});
 P.pats[pat][sel]=out;P.lens[pat]=Math.max(steps(),L);
 oct=Math.floor((Math.min(...ns.map(n=>n[1]))-(c.base||0))/12);prScroll.y=null;tab='Notes';render();
 alert('Imported '+ns.length+' notes into "'+c.name+'" ('+pname(pat)+', '+P.lens[pat]+' steps)'+(all.length>ns.length?'. '+(all.length-ns.length)+' notes past step '+MAX+' were left out.':'.'))}
 catch(e){alert('Could not read that MIDI file (standard .mid, 4/4 assumed).')}}
function render(){const v=$('view'),x=v.scrollLeft,y=v.scrollTop,vc=$('velc').scrollLeft,bc=$('botc').scrollTop;render0();dock();v.scrollLeft=x;v.scrollTop=y;$('velc').scrollLeft=vc;$('botc').scrollTop=bc;anSync();kick();audPrep()}
let eqOpen=false,eqRaf=0;const wantAn=()=>vizOn||tab=='Mix'||eqOpen;
function anSync(){if(!G)return;const w=wantAn(),c=(s,d)=>{try{w?s.connect(d):s.disconnect(d)}catch(e){}};c(G.m,G.an);G.s.forEach(s=>s&&c(s.p,s.a))}
function sl(box,t,get,min,max,st,f,fn,done){const l=el('label'),n=el('span','',t+' · '+f(get())),i=el('input');i.type='range';i.min=min;i.max=max;i.step=st;i.value=get();i.onpointerdown=snap;
  i.oninput=()=>{fn(+i.value);n.textContent=t+' · '+f(+i.value);dirty=1;if(done)done(0)};i.onchange=()=>{if(done)done(1)};l.append(n,i);box.append(l)}
const DEQ=[{f:100,g:0,q:.7},{f:400,g:0,q:1},{f:2500,g:0,q:1},{f:8000,g:0,q:.7}],BC=['#ff6b5e','#e9e05a','#4fd1c5','#b48cff'];

const D2DEF={on:false,pan:0,inVol:1,mode:0,feedback:.35,cut:.92,steps:3,ofs:0,dry:1};
const delay2Of=c=>{if(!c.delay2)c.delay2=Object.assign({},D2DEF);else Object.keys(D2DEF).forEach(k=>{if(c.delay2[k]==null)c.delay2[k]=D2DEF[k]});return c.delay2};
const delay2On=c=>!!(c&&c.delay2&&c.delay2.on);
const delay2Msg=(f,bpm)=>{f=f||D2DEF;const steps=Math.max(.25,Math.min(8,+f.steps||3)),seconds=Math.max(.005,Math.min(8,steps*15/Math.max(20,Math.min(300,+bpm||120))));
 const cutoff=200*Math.pow(100,Math.max(0,Math.min(1,+f.cut||0)));
 return{set:[[0,seconds],[1,Math.max(0,Math.min(.985,+f.feedback||0))],[2,cutoff],[3,Math.max(-1,Math.min(1,+f.pan||0))],[4,Math.max(0,Math.min(2,+f.inVol||0))],[5,f.mode|0],[6,Math.max(-.08,Math.min(.08,(+f.ofs||0)*.08))],[7,Math.max(0,Math.min(2,+f.dry||0))],[8,1]],apply:1}};

const eqOf=c=>c.eq||(c.eq=DEQ.map(b=>Object.assign({},b))),rvOf=c=>c.rvb||(c.rvb={size:1.6,damp:.5,pre:0,lo:160,hi:7500}),eqOn=c=>!c.eqOff&&(c.eq||[]).some(b=>b.g);
function prev(i){ctx();const c=P.ch[i];if(drum(c))voiceVel(G,i,ac.currentTime,0,.2,.9);else[0,4,7].forEach(o=>voiceVel(G,i,ac.currentTime,(c.base||60)+o,.9,.8))}
function rvApply(i,full){mix()}
// Each channel owns its reverb: send level + decay, damping, pre-delay
function rvEdit(i){ctx();const c=P.ch[i],rb=rvOf(c),box=$('ed'),pc=x=>Math.round(x*100)+'%';box.className='ed sheet';box.hidden=false;box.innerHTML='';box.append(el('h3','','GemVerb · '+c.name));
  sl(box,'Send / wet',()=>c.rev,0,1,.01,pc,v=>c.rev=v,()=>rvApply(i,0));
  sl(box,'Decay',()=>rb.size,.2,5,.1,x=>x.toFixed(1)+' s',v=>rb.size=v,f=>rvApply(i,f));
  sl(box,'Damping',()=>rb.damp,0,1,.01,pc,v=>rb.damp=v,f=>rvApply(i,f));
  sl(box,'Pre-delay',()=>rb.pre,0,.2,.005,x=>Math.round(x*1000)+' ms',v=>rb.pre=v,f=>rvApply(i,f));
  {const hz=x=>x<1000?Math.round(x)+' Hz':(x/1000).toFixed(1)+' kHz';
  sl(box,'Low cut',()=>Math.log((rb.lo==null?160:rb.lo)/20)/Math.log(75),0,1,.005,n=>hz(20*Math.pow(75,n)),v=>rb.lo=Math.round(20*Math.pow(75,v)),f=>rvApply(i,f));
  sl(box,'High cut',()=>Math.log((rb.hi==null?7500:rb.hi)/1000)/Math.log(20),0,1,.005,n=>hz(1000*Math.pow(20,n)),v=>rb.hi=Math.round(1000*Math.pow(20,v)),f=>rvApply(i,f))}
  bar(box,[['EQ',()=>eqEdit(i)],['▶ Test',()=>prev(i)],['Done',()=>{box.hidden=true;box.className='ed';render()},true]])}

// Fruity Delay 2-style tempo-synced stereo delay. C++ DSP is hosted by gem-fx.
function delay2Edit(i){
 ctx();const c=P.ch[i];if(!c)return;const f=delay2Of(c),box=$('ed');
 box.className='ed sheet';box.hidden=false;box.innerHTML='';
 const panel=el('div','delay2-ui'),head=el('div','delay2-head');
 head.append(el('strong','','FRUITY DELAY 2'),el('em','','2'));panel.append(head);
 const grid=el('div','delay2-grid');
 const section=(name)=>{const d=el('div','delay2-section');d.append(el('div','delay2-label',name));grid.append(d);return d};
 const slider=(parent,label,key,min,max,step,format)=>{
  const d=el('div','delay2-control'),v=el('small','',format(f[key])),r=el('input');r.type='range';r.min=min;r.max=max;r.step=step;r.value=f[key];
  r.onpointerdown=snap;r.oninput=()=>{f[key]=+r.value;v.textContent=format(f[key]);mix();dirty=1};d.append(r,el('b','',label),v);parent.append(d)
 };
 const input=section('INPUT');const inputKnobs=el('div','delay2-knobs');input.append(inputKnobs);
 slider(inputKnobs,'PAN','pan',-1,1,.01,x=>x<-.01?'L '+Math.round(-x*100)+'%':x>.01?'R '+Math.round(x*100)+'%':'CENTER');
 slider(inputKnobs,'VOL','inVol',0,2,.01,x=>Math.round(x*100)+'%');
 const fb=section('FEEDBACK'),modes=el('div','delay2-modes');
 [['NORMAL',0],['INVERT',1],['P.PONG',2]].forEach(([name,value])=>{const l=el('label'),r=el('input');r.type='radio';r.name='d2mode';r.checked=(f.mode|0)===value;r.onchange=()=>{snap();f.mode=value;mix();dirty=1};l.append(r,document.createTextNode(name));modes.append(l)});
 const fbKnobs=el('div','delay2-knobs');slider(fbKnobs,'VOL','feedback',0,.985,.005,x=>Math.round(x*100)+'%');slider(fbKnobs,'CUT','cut',0,1,.01,x=>Math.round(200*Math.pow(100,x))+' Hz');fb.append(modes,fbKnobs);
 const time=section('TIME'),timeKnobs=el('div','delay2-knobs');
 slider(timeKnobs,'TIME','steps',.25,8,.05,x=>x.toFixed(2)+' steps');
 slider(timeKnobs,'OFS','ofs',-1,1,.01,x=>x<-.01?'L '+Math.round(-x*80)+' ms':x>.01?'R '+Math.round(x*80)+' ms':'0 ms');time.append(timeKnobs);
 const dry=section('DRY');const dryKnobs=el('div','delay2-knobs');slider(dryKnobs,'VOL','dry',0,2,.01,x=>Math.round(x*100)+'%');dry.append(dryKnobs);
 panel.append(grid);
 const footer=el('div','delay2-footer');
 const toggle=el('button',f.on?'on':'',f.on?'DELAY ON':'DELAY OFF',()=>{snap();f.on=!f.on;toggle.className=f.on?'on':'';toggle.textContent=f.on?'DELAY ON':'DELAY OFF';mix();dirty=1});
 const done=el('button','','Done',()=>{box.hidden=true;box.className='ed';render()});
 footer.append(toggle,done);panel.append(footer);box.append(panel);
 if(!ac.wg)box.append(el('p','tiny','AudioWorklet is still loading. Start playback after the audio engine is ready.'));
}

// Live per-channel EQ: draggable bands over a live spectrum + scope of this channel
function eqEdit(i){ctx();const c=P.ch[i],q=eqOf(c),box=$('ed');let bi=1,dn=-1,fc=0;eqOpen=true;anSync();box.className='ed';box.hidden=false;box.innerHTML='';const xb=el('button','xb','✕ Exit',()=>{eqOpen=false;box.hidden=true;box.className='ed';anSync();render()});box.append(xb,el('h3','','Gem Quantisizer · '+c.name));
  const W=720,H=200,FMIN=20,FMAX=20000,DB=18,cv=el('canvas','eq'),scope=el('canvas','eq'),fx=f=>Math.log(f/FMIN)/Math.log(FMAX/FMIN)*W,xf=x=>FMIN*Math.pow(FMAX/FMIN,x/W),gy=g=>H/2-g/DB*H/2,N=W/2;
  cv.width=W;cv.height=H;scope.width=W;scope.height=40;cv.style.touchAction='none';box.append(cv,scope);const pn=el('div');box.append(pn);
  const x=cv.getContext('2d'),x2=scope.getContext('2d'),fr=Float32Array.from({length:N},(_,k)=>xf(k*2)),mag=new Float32Array(N),ph=new Float32Array(N),sum=new Float32Array(N),pk=new Float32Array(N+1),fd=new Uint8Array(1024),td=new Uint8Array(512);
  const draw=()=>{eqRaf=0;if(!cv.isConnected){eqOpen=false;anSync();return}eqRaf=requestAnimationFrame(draw);if(++fc&1)return;const s=G.s[i]||strip(G,i),nyq=ac.sampleRate/2;
    x.fillStyle='#0e1318';x.fillRect(0,0,W,H);x.font='10px sans-serif';x.lineWidth=1;
    [20,50,100,200,500,1000,2000,5000,10000,20000].forEach(f=>{const X=fx(f);x.strokeStyle='#26313d';x.beginPath();x.moveTo(X,0);x.lineTo(X,H);x.stroke();x.fillStyle='#6b7b8b';x.fillText(f>=1000?f/1000+'k':f,X+2,H-3)});
    [-12,-6,0,6,12].forEach(d=>{x.strokeStyle=d?'#26313d':'#3a4858';x.beginPath();x.moveTo(0,gy(d));x.lineTo(W,gy(d));x.stroke();x.fillStyle='#6b7b8b';x.fillText(d+' dB',2,gy(d)-2)});
    if(timer){s.a.getByteFrequencyData(fd);s.a.getByteTimeDomainData(td)}else{fd.fill(0);td.fill(128)}
    x.beginPath();x.moveTo(0,H);for(let k=0;k<=N;k++){const v=fd[Math.min(1023,Math.round(xf(k*2)/nyq*1024))]/255;pk[k]=Math.max(v,pk[k]*.97);x.lineTo(k*2,H-v*H)}x.lineTo(W,H);x.fillStyle='rgba(79,209,197,.35)';x.fill();
    x.beginPath();for(let k=0;k<=N;k++)x[k?'lineTo':'moveTo'](k*2,H-pk[k]*H);x.strokeStyle='rgba(255,178,56,.7)';x.stroke();
    sum.fill(0);if(!c.eqOff)eqResp(c,fr,sum);
    x.beginPath();for(let k=0;k<N;k++)x[k?'lineTo':'moveTo'](k*2,gy(Math.max(-DB,Math.min(DB,sum[k]))));x.strokeStyle='#fff';x.lineWidth=2;x.stroke();x.lineWidth=1;
    q.forEach((b,k)=>{x.beginPath();x.arc(fx(b.f),gy(b.g),k==bi?9:6,0,7);x.fillStyle=BC[k];x.fill();if(k==bi){x.strokeStyle='#fff';x.stroke()}});
    x2.fillStyle='#0e1318';x2.fillRect(0,0,W,40);x2.beginPath();for(let X=0;X<W;X++)x2[X?'lineTo':'moveTo'](X,20+(td[Math.floor(X/W*512)]-128)/128*19);x2.strokeStyle='#7ad97a';x2.stroke()};
  const pt=ev=>{const r=cv.getBoundingClientRect();return[(ev.clientX-r.left)*W/r.width,(ev.clientY-r.top)*H/r.height]};
  cv.onpointerdown=ev=>{const[px,py]=pt(ev);let best=1e9;q.forEach((b,k)=>{const d=Math.hypot(fx(b.f)-px,gy(b.g)-py);if(d<best){best=d;dn=k}});if(best>45){dn=-1;return}bi=dn;snap();cv.setPointerCapture(ev.pointerId);panel()};
  cv.onpointermove=ev=>{if(dn<0)return;const[px,py]=pt(ev),b=q[dn];b.f=Math.round(Math.max(FMIN,Math.min(FMAX,xf(px))));b.g=Math.round(Math.max(-DB,Math.min(DB,(H/2-py)/(H/2)*DB))*10)/10;mix();dirty=1;panel()};
  cv.onpointerup=cv.onpointercancel=()=>{dn=-1};
  function panel(){pn.innerHTML='';const b=q[bi];bar(pn,['Low','Mid 1','Mid 2','High'].map((n,k)=>[n,()=>{bi=k;panel()},k==bi]));
    sl(pn,'Frequency',()=>Math.round(1000*Math.log(b.f/FMIN)/Math.log(FMAX/FMIN)),0,1000,1,p=>{const f=FMIN*Math.pow(FMAX/FMIN,p/1000);return f>=1000?(f/1000).toFixed(2)+' kHz':Math.round(f)+' Hz'},p=>b.f=Math.round(FMIN*Math.pow(FMAX/FMIN,p/1000)),()=>mix());
    sl(pn,'Gain',()=>b.g,-DB,DB,.1,v=>v.toFixed(1)+' dB',v=>b.g=v,()=>mix());
    sl(pn,'Q / width'+(bi%3==0?' (shelf: n/a)':''),()=>b.q,.2,10,.05,v=>v.toFixed(2),v=>b.q=v,()=>mix());
    bar(pn,[[c.eqOff?'EQ OFF':'EQ ON',()=>{snap();c.eqOff=!c.eqOff;mix();panel()},!c.eqOff],['Reset',()=>{snap();q.forEach((x,k)=>Object.assign(x,DEQ[k]));mix();panel()}],['▶ Test',()=>prev(i)],['Reverb',()=>rvEdit(i)],['Done',()=>{eqOpen=false;box.hidden=true;box.className='ed';anSync();render()},true]])}
  panel();draw()}
function osc3(box,c){c.osc=c.osc||copy(OSC3);box.append(el('h3','','3x Osc'));
  c.osc.forEach((q,k)=>{const s=el('select');s.replaceChildren(...['sine','triangle','sawtooth','square'].map(w=>new Option('Osc '+(k+1)+' · '+w,w)));s.value=q.w;s.onchange=()=>{snap();q.w=s.value;dirty=1};box.append(s);
    sl(box,'Semitone',()=>q.semi|0,-24,24,1,x=>(x>0?'+':'')+x,v=>q.semi=v);sl(box,'Detune',()=>q.det||0,-50,50,1,x=>x+' ct',v=>q.det=v);sl(box,'Level',()=>q.lvl,0,1,.01,x=>Math.round(x*100)+'%',v=>q.lvl=v)})}
const vc=$('vc'),vx=vc.getContext('2d'),fb=new Uint8Array(512),tb=new Uint8Array(256);
function vclr(){vx.clearRect(0,0,vc.width,vc.height)}
function drawViz(){const W=vc.width,H=vc.height,N=40,cw=W/N,top=H-10;G.an.getByteFrequencyData(fb);vx.clearRect(0,0,W,H);
  for(let i=0;i<N;i++){const lo=Math.floor(Math.pow(380,i/N)),hi=Math.max(lo+1,Math.floor(Math.pow(380,(i+1)/N)));let m=0;for(let k=lo;k<=hi&&k<512;k++)m=Math.max(m,fb[k]);const h=m/255*top;vx.fillStyle='hsl('+(30+i*4)+',80%,58%)';vx.fillRect(i*cw+1,top-h,cw-2,h)}
  const n=P.ch.length,w=W/n;for(let i=0;i<n;i++){const s=G.s[i];let p=0;if(s&&s.a){s.a.getByteTimeDomainData(tb);for(let k=0;k<256;k+=4)p=Math.max(p,Math.abs(tb[k]-128))}vx.globalAlpha=.15+Math.min(.85,p/90);vx.fillStyle=COL[i%8];vx.fillRect(i*w+1,H-8,w-2,8)}vx.globalAlpha=1}
function kick(){if(!raf&&timer&&(vizOn||tab=='Mix'))raf=requestAnimationFrame(frame)}
function frame(){raf=0;if(!timer||!G)return;
  if(tab=='Mix')document.querySelectorAll('.meter').forEach(e=>{const a=e.dataset.i=='m'?G.an:G.s[e.dataset.i]&&G.s[e.dataset.i].a;if(!a){e.firstChild.style.height='0';return}const dd=new Uint8Array(256);a.getByteTimeDomainData(dd);let m=0;for(let k=0;k<256;k++)m=Math.max(m,Math.abs(dd[k]-128));e.firstChild.style.height=Math.min(100,m/128*120)+'%'});
  if(tab=='Mix')drawWaves();
  if(vizOn&&(vizN=(vizN+1)&1)==0)drawViz();kick()}
let vizN=0;
function vizInit(){const p=$('viz'),h=$('vh'),sv=()=>{try{localStorage.vz=JSON.stringify({x:p.offsetLeft,y:p.offsetTop,on:vizOn})}catch(e){}};
  try{const s=JSON.parse(localStorage.vz||'{}');if(s.x!=null){p.style.left=s.x+'px';p.style.top=s.y+'px'}if(s.on===false)vizOn=false}catch(e){}
  const show=()=>{p.hidden=!vizOn;$('vz').className=vizOn?'on':''};show();
  $('vz').onclick=()=>{vizOn=!vizOn;show();anSync();if(!vizOn)vclr();kick();sv()};
  let dx,dy;h.onpointerdown=ev=>{dx=ev.clientX-p.offsetLeft;dy=ev.clientY-p.offsetTop;h.setPointerCapture(ev.pointerId)};
  h.onpointermove=ev=>{if(dx==null)return;p.style.left=Math.max(0,Math.min(innerWidth-p.offsetWidth,ev.clientX-dx))+'px';p.style.top=Math.max(0,Math.min(innerHeight-p.offsetHeight,ev.clientY-dy))+'px'};
  h.onpointerup=()=>{dx=null;sv()}}

