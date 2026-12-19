const OSC3=[{w:'sawtooth',semi:0,det:-8,lvl:.6},{w:'sawtooth',semi:0,det:8,lvl:.6},{w:'square',semi:-12,det:0,lvl:.4}];
const FXD={on:false,type:0,mix:.5,noise:0,out:0,mono:false,speed:1},fp=f=>({on:f&&f.on?1:0,type:(f&&f.type)|0,mix:f&&f.mix||0,noise:f&&f.noise||0,out:f&&f.out||0,mono:f&&f.mono?1:0,speed:f&&f.speed||1});


function panSliders(box,c){
  const amt=c.panAmt==null?100:c.panAmt;
  const la=el('label'),na=el('span','','Pan amount · '+Math.round(amt)+'%'),ra=el('input');
  ra.type='range';ra.min=0;ra.max=100;ra.step=1;ra.value=amt;ra.onpointerdown=snap;
  ra.oninput=()=>{c.panAmt=+ra.value;na.textContent='Pan amount · '+Math.round(c.panAmt)+'%';mix();dirty=1};la.append(na,ra);box.append(la);
  const lp=el('label'),np=el('span','','Pan · '+(c.pan< -.05?'Left':c.pan>.05?'Right':'Center')+' '+(Math.round(Math.abs(c.pan)*100))+'%'),rp=el('input');
  rp.type='range';rp.min=-1;rp.max=1;rp.step=.01;rp.value=c.pan||0;rp.onpointerdown=snap;
  rp.oninput=()=>{c.pan=+rp.value;np.textContent='Pan · '+(c.pan<-.05?'Left':c.pan>.05?'Right':'Center')+' '+(Math.round(Math.abs(c.pan)*100))+'%';mix();dirty=1};lp.append(np,rp);box.append(lp);
  const tip=el('p','tiny','Amount 0–100 · Left / Right position');box.append(tip);
}
function volSliders(box,c){
  const lv=el('label'),nv=el('span','','Volume · '+Math.round((c.vol||0)*100)+'%'),rv=el('input');
  rv.type='range';rv.min=0;rv.max=4;rv.step=.01;rv.value=c.vol||0;rv.onpointerdown=snap;
  rv.oninput=()=>{c.vol=+rv.value;nv.textContent='Volume · '+Math.round(c.vol*100)+'%';mix();dirty=1};lv.append(nv,rv);box.append(lv);
  const lg=el('label'),ng=el('span','','Boost · ×'+(c.gain||1).toFixed(2)),rg=el('input');
  rg.type='range';rg.min=.5;rg.max=4;rg.step=.01;rg.value=c.gain||1;rg.onpointerdown=snap;
  rg.oninput=()=>{c.gain=+rg.value;ng.textContent='Boost · ×'+c.gain.toFixed(2);mix();dirty=1};lg.append(ng,rg);box.append(lg);
}
function bakeClap(){
  const sr=ac.sampleRate,n=Math.floor(sr*.35),b=ac.createBuffer(1,n,sr),d=b.getChannelData(0);
  [0,.012,.026].forEach(off=>{const o=Math.floor(off*sr);for(let i=0;i<sr*.14;i++){const e=Math.exp(-i/(sr*.045));d[Math.min(n-1,o+i)]+=(Math.random()*2-1)*e*.85}});
  return b;
}
async function trimSampleBuffer(c,b){
  if(!b||!window.SampleDSP||!SampleDSP.trimBuffer)return b;
  let result;try{result=await SampleDSP.trimBuffer(b,ac)}catch(e){return b}
  if(result.start>0||result.end<b.duration){
    if(c.s!=null)c.s=Math.max(0,Math.min(result.buffer.duration,c.s-result.start));
    if(c.e!=null)c.e=Math.max(0,Math.min(result.buffer.duration,c.e-result.start));
    if(c.s!=null&&c.e!=null&&c.e<=c.s){delete c.s;delete c.e;}
    dirty=1;
  }
  return result.buffer;
}
async function ensureBuf(i){
  ctx();const c=P.ch[i];
  if(bufs[c.id])return bufs[c.id];
  if(c.data){try{const raw=await(await fetch(c.data)).arrayBuffer();bufs[c.id]=await trimSampleBuffer(c,await ac.decodeAudioData(raw.slice(0)));return bufs[c.id]}catch(e){}}
  if(c.type==='sample'&&c.file){const id='kit:'+c.file;if(bufs[id]){c.id=id;return bufs[id]}try{const r=await fetch('samples/'+c.file+'.wav');bufs[id]=await trimSampleBuffer(c,await ac.decodeAudioData(await r.arrayBuffer()));c.id=id;return bufs[id]}catch(e){}}
  if(c.type==='clap'){if(!c.id||c.id.length<3)c.id='clap_'+i+'_'+Date.now().toString(36);bufs[c.id]=bakeClap();c.type='sample';c.file=c.file||'ClapBake';dirty=1;return bufs[c.id]}
  return null;
}
function volEdit(i){chEdit(i)}
const fxGear=i=>{const f=P.ch[i].fx;return el('button','gear'+(f&&f.on?' on':''),'⚙',()=>fxEdit(i))};
// Per-channel compressor (Gemmie Compressor, C/wasm). Type picks the knee: Hard / Soft / Vintage.
const CPD={on:false,thr:-18,ratio:4,att:20,rel:300,gain:0,type:1},CPT=[['Hard',0],['Soft',6],['Vintage',12]];
const cpOf=c=>c.cp||(c.cp=Object.assign({},CPD)),cpOn=c=>!!(c.cp&&c.cp.on),cpp=f=>({thr:f.thr,ratio:f.ratio,att:f.att/1000,rel:f.rel/1000,gain:f.gain,knee:CPT[f.type|0][1]});
const lg=(a,b)=>[v=>Math.log(v/a)/Math.log(b/a),n=>a*Math.pow(b/a,n)],ln=(a,b)=>[v=>(v-a)/(b-a),n=>a+n*(b-a)];
const CPK=[['THRESHOLD','thr',ln(-60,0),x=>x.toFixed(1)+' dB'],['RATIO','ratio',ln(1,20),x=>x.toFixed(1)+' : 1'],['GAIN','gain',ln(-24,24),x=>x.toFixed(1)+' dB'],
['ATTACK','att',lg(.1,200),x=>x<10?x.toFixed(1)+' ms':Math.round(x)+' ms'],['RELEASE','rel',lg(5,2000),x=>Math.round(x)+' ms']];
function knob(f,spec,done){const [t,k,[tn,fn],fmt]=spec;const NS='http://www.w3.org/2000/svg',cell=el('div','cpk'),sv=document.createElementNS(NS,'svg'),a=document.createElementNS(NS,'path'),b=document.createElementNS(NS,'path'),d=document.createElementNS(NS,'line'),txt=el('div'),h=el('b','',t),val=el('span');
sv.setAttribute('viewBox','0 0 52 52');for(const n of[a,b]){n.setAttribute('fill','none');n.setAttribute('stroke-width','5');n.setAttribute('stroke-linecap','round')}a.setAttribute('stroke','#3a4858');b.style.stroke='var(--kc,#f0a6d8)';d.setAttribute('stroke','#e8edf2');d.setAttribute('stroke-width','2.5');d.setAttribute('stroke-linecap','round');sv.append(a,b,d);
const pt=(n,r)=>{const g=(-135+270*n-90)*Math.PI/180;return[26+r*Math.cos(g),26+r*Math.sin(g)]},arc=(n0,n1)=>{const[x0,y0]=pt(n0,19),[x1,y1]=pt(n1,19);return'M'+x0+' '+y0+'A19 19 0 '+((n1-n0)*270>180?1:0)+' 1 '+x1+' '+y1};
const draw=()=>{const n=Math.max(0,Math.min(1,tn(f[k])));a.setAttribute('d',arc(0,1));b.setAttribute('d',n>.001?arc(0,n):'');const[x1,y1]=pt(n,6),[x2,y2]=pt(n,13);d.setAttribute('x1',x1);d.setAttribute('y1',y1);d.setAttribute('x2',x2);d.setAttribute('y2',y2);val.textContent=fmt(f[k])};
let y0,n0;sv.onpointerdown=e=>{snap();y0=e.clientY;n0=tn(f[k]);sv.setPointerCapture(e.pointerId)};
sv.onpointermove=e=>{if(y0==null)return;f[k]=fn(Math.max(0,Math.min(1,n0+(y0-e.clientY)/160)));draw();done()};sv.onpointerup=sv.onpointercancel=()=>{y0=null};
sv.ondblclick=()=>{snap();f[k]=spec.length>4?spec[4]:CPD[k];draw();done()};txt.append(h,val);cell.append(sv,txt);draw();return cell}
let cpMonNode=null,cpMonRaf=0;
function cpMonitorStop(){if(cpMonRaf){cancelAnimationFrame(cpMonRaf);cpMonRaf=0}if(cpMonNode){try{cpMonNode.port.postMessage({monitor:0});cpMonNode.port.onmessage=null}catch(e){}cpMonNode=null}}
function cpScopeDraw(cv,d){const c=cv.getContext('2d'),W=cv.width,H=cv.height,top=22,bottom=145,gh=39,base=H-12;
 c.clearRect(0,0,W,H);c.fillStyle=gdBg('#0e1318');c.fillRect(0,0,W,H);
 c.strokeStyle=gdLn('#263440');c.lineWidth=1;
 for(let j=0;j<=4;j++){const y=top+(bottom-top)*j/4;c.beginPath();c.moveTo(0,y+.5);c.lineTo(W,y+.5);c.stroke()}
 for(let j=0;j<=12;j++){const x=j*W/12;c.beginPath();c.moveTo(x+.5,top);c.lineTo(x+.5,H-5);c.stroke()}
 c.fillStyle='#8193a2';c.font='11px system-ui';c.fillText('0 dB',6,top-6);c.fillText('−30 dB',6,(top+bottom)/2);c.fillText('−60 dB',6,bottom+12);c.fillText('GAIN REDUCTION',6,H-3);
 c.fillStyle='#dce5eb';c.fillText('INPUT',W-166,14);c.fillStyle='#56c9c0';c.fillText('OUTPUT',W-111,14);c.fillStyle='#b48cff';c.fillText('GR',W-52,14);
 const inp=d&&d.input?d.input:null,out=d&&d.output?d.output:null,gr=Math.max(0,Math.min(24,d&&d.gr||0));
 const yy=v=>{const db=20*Math.log10(Math.max(1e-4,Math.min(1,v||0)));return bottom-(Math.max(-60,Math.min(0,db))+60)/60*(bottom-top)};
 if(out){c.beginPath();for(let i=0;i<out.length;i++){const x=i/(out.length-1)*W,y=yy(out[i]);if(!i)c.moveTo(x,y);else c.lineTo(x,y)}c.lineTo(W,bottom);c.lineTo(0,bottom);c.closePath();c.fillStyle='rgba(86,201,192,.20)';c.fill();c.beginPath();for(let i=0;i<out.length;i++){const x=i/(out.length-1)*W,y=yy(out[i]);if(!i)c.moveTo(x,y);else c.lineTo(x,y)}c.strokeStyle='#56c9c0';c.lineWidth=2;c.stroke()}
 if(inp){c.beginPath();for(let i=0;i<inp.length;i++){const x=i/(inp.length-1)*W,y=yy(inp[i]);if(!i)c.moveTo(x,y);else c.lineTo(x,y)}c.strokeStyle='#e8edf2';c.lineWidth=1.5;c.stroke()}
 c.fillStyle=gdBg('#273341');c.fillRect(0,bottom+18,W,gh-3);c.fillStyle='rgba(180,140,255,.72)';c.fillRect(0,bottom+18,W*gr/24,gh-3);
 c.strokeStyle='#6d588f';c.beginPath();c.moveTo(0,bottom+18);c.lineTo(W,bottom+18);c.stroke();
 c.fillStyle='#b7a0df';c.fillText(gr.toFixed(1)+' dB GR',W-78,H-3);
}
function cpEdit(i){ctx();const master=i===-1,c=master?null:P.ch[i];if(!master&&!c)return;const f=master?(P.masterCp||(P.masterCp={on:false,thr:-18,ratio:4,att:20,rel:300,gain:0,type:1})):(c.cp||(cpOf(c))),name=master?'Master':c.name,box=$('ed');mix();cpMonitorStop();
 const again=()=>{mix();cpEdit(i)},close=()=>{cpMonitorStop();box.hidden=true;box.className='ed';render()};
 box.className='ed fx-full';box.hidden=false;box.innerHTML='';box.append(el('h3','','Gemmie Compressor · '+name));
 if(!ac.wg)box.append(el('p','tiny','Gemmie engine is still loading, or this WebView has no AudioWorklet.'));
 const cv=el('canvas','cpviz');cv.width=960;cv.height=190;const status=el('p','tiny',f.on?'Play audio to see the live input/output envelope and gain reduction.':'Enable the compressor and play audio to see the live dynamics scope.');cpScopeDraw(cv,null);box.append(cv,status);
 const attachMeter=()=>{if(box.hidden||!f.on)return;const n=master?(G&&G.mc):(G&&G.s[i]&&G.s[i].k);if(n){cpMonNode=n;n.port.onmessage=e=>{const d=e.data;if(!d||d.type!=='meter')return;cpScopeDraw(cv,d);let pk=0;for(let j=0;j<d.input.length;j++)pk=Math.max(pk,d.input[j]);const db=20*Math.log10(Math.max(1e-4,pk));status.textContent='LIVE  ·  INPUT '+db.toFixed(1)+' dBFS  ·  GAIN REDUCTION '+Math.max(0,d.gr||0).toFixed(1)+' dB'};n.port.postMessage({monitor:1});return}if(!cpMonRaf)cpMonRaf=requestAnimationFrame(()=>{cpMonRaf=0;attachMeter()})};if(f.on)attachMeter();
 bar(box,[[f.on?'Compressor ON':'Compressor OFF',()=>{snap();f.on=!f.on;again()},f.on],...(!master?[['▶ Preview',()=>prev(i)]]:[]),['Done',close,true]]);
 const g=el('div','cpg');CPK.forEach(k=>g.append(knob(f,k,()=>{mix();dirty=1})));const ty=el('div','cpk'),tx=el('div'),sel=el('select');sel.replaceChildren(...CPT.map(([n],k)=>new Option(n,k)));sel.value=f.type|0;sel.onchange=()=>{snap();f.type=+sel.value;mix();dirty=1};tx.append(el('b','','TYPE'),sel);ty.append(tx);g.append(ty);box.append(g,el('p','tiny','Drag a knob up or down. Double-tap a knob to reset it. Type sets the knee: Hard 0 dB, Soft 6 dB, Vintage 12 dB.'));
}
function bloodEdit(i){
 ctx();const master=i===-1,c=master?null:P.ch[i],f=master?(P.masterBlood||(P.masterBlood=Object.assign({},BLOODDEF))):bloodOf(c),box=$('ed');
 const name=master?'Master':c.name,close=()=>{box.hidden=true;box.className='ed';mix();render()},again=()=>{mix();dirty=1};
 box.className='ed fx-full';box.hidden=false;box.innerHTML='';
 const head=el('div','blood-head');head.append(el('span','','GEM SERIES / SATURATION'),el('span','','GEM BLOOD OVERDRIVE'));box.append(head);
 const panel=el('div','blood-ui');panel.append(el('div','blood-head','','GEM BLOOD OVERDRIVE · '+name));
 const grid=el('div','blood-grid'),left=el('div','blood-side'),right=el('div','blood-side'),center=el('div','blood-side');
 const knob=(label,key,big)=>{
  const cell=el('div','blood-knob'+(big?' big':'')),svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 100 100');
  const base=document.createElementNS('http://www.w3.org/2000/svg','circle'),arc=document.createElementNS('http://www.w3.org/2000/svg','path'),rim=document.createElementNS('http://www.w3.org/2000/svg','path'),needle=document.createElementNS('http://www.w3.org/2000/svg','line');
  base.setAttribute('cx','50');base.setAttribute('cy','50');base.setAttribute('r',big?'39':'34');base.setAttribute('fill','#303234');base.setAttribute('stroke','#111');base.setAttribute('stroke-width','5');
  rim.setAttribute('d','M50 7 A43 43 0 1 1 49.9 7');rim.setAttribute('fill','none');rim.setAttribute('stroke','#17191a');rim.setAttribute('stroke-width','5');
  arc.setAttribute('fill','none');arc.setAttribute('stroke','#f04b38');arc.setAttribute('stroke-width',big?'5':'4');arc.setAttribute('stroke-linecap','round');
  needle.setAttribute('stroke','#f5a08e');needle.setAttribute('stroke-width','3');needle.setAttribute('stroke-linecap','round');svg.append(rim,arc,base,needle);
  const title=el('b','',label),val=el('span');let y0=null,n0=0;
  const draw=()=>{const n=Math.max(0,Math.min(1,+f[key]||0)),a=(-225+n*270)*Math.PI/180,st=-225*Math.PI/180,x0=50+43*Math.cos(st),y0a=50+43*Math.sin(st),x1=50+43*Math.cos(a),y1=50+43*Math.sin(a),ang=(-225+n*270-90)*Math.PI/180;
   arc.setAttribute('d',n>.001?`M${x0} ${y0a} A43 43 0 ${n>.666?1:0} 1 ${x1} ${y1}`:'');
   needle.setAttribute('x1','50');needle.setAttribute('y1','50');needle.setAttribute('x2',50+(big?23:19)*Math.cos(ang));needle.setAttribute('y2',50+(big?23:19)*Math.sin(ang));val.textContent=Math.round(n*100)+'%';
  };
  svg.onpointerdown=e=>{snap();y0=e.clientY;n0=f[key];svg.setPointerCapture(e.pointerId)};
  svg.onpointermove=e=>{if(y0==null)return;f[key]=Math.max(0,Math.min(1,n0+(y0-e.clientY)/180));draw();again()};
  svg.onpointerup=svg.onpointercancel=()=>{y0=null};
  svg.ondblclick=()=>{snap();f[key]=BLOODDEF[key];draw();again()};
  cell.append(svg,title,val);draw();return cell;
 };
 left.append(knob('PRE BAND','preBand'),knob('COLOR','color'));
 right.append(knob('POST FILTER','postFilter'),knob('POST GAIN','postGain'));
 center.append(knob('PRE AMP','preAmp',true));
 const xr=el('label','blood-x100'),x=el('input');x.type='checkbox';x.checked=!!f.x100;x.onchange=()=>{snap();f.x100=x.checked;again()};xr.append(x,el('span','','x100 · EXTREME DRIVE'));center.append(xr);
 grid.append(left,center,right);panel.append(grid);box.append(panel);
 bar(box,[[f.on?'OVERDRIVE ON':'OVERDRIVE OFF',()=>{snap();f.on=!f.on;again();bloodEdit(i)},f.on],['Reset',()=>{snap();Object.assign(f,BLOODDEF);again();bloodEdit(i)}],['Done',close,true]]);
}
function fxEdit(i){const c=P.ch[i],box=$('ed');if(!c.fx){snap();c.fx=Object.assign({},FXD)}const f=c.fx;box.className='ed sheet';box.hidden=false;box.innerHTML='';
const again=()=>{mix();fxEdit(i)},fmt={mix:x=>Math.round(x*100)+'%',speed:x=>x.toFixed(1)+'x',noise:x=>Math.round(x*100)+'%',out:x=>x+' dB'};
box.append(el('h3','','GEM60CHORUS · '+c.name));
volSliders(box,c);panSliders(box,c);
bar(box,[[f.on?'Chorus ON':'Chorus OFF',()=>{snap();f.on=!f.on;again()},f.on]]);
bar(box,[['I',0],['II',1],['I+II',2]].map(([n,t])=>[n,()=>{snap();f.type=t;again()},f.type==t]));
bar(box,[['Stereo',()=>{snap();f.mono=false;again()},!f.mono],['Mono',()=>{snap();f.mono=true;again()},f.mono]]);
[['Intensity','mix',0,1,.01],['Speed','speed',.5,2,.1],['Noise','noise',0,1,.01],['Output','out',-12,12,1]].forEach(([t,k,a,b,z])=>{const l=el('label'),n=el('span','',t+' '+fmt[k](f[k])),r=el('input');r.type='range';r.min=a;r.max=b;r.step=z;r.value=f[k];r.onpointerdown=snap;r.oninput=()=>{f[k]=+r.value;n.textContent=t+' '+fmt[k](f[k]);mix()};l.append(n,r);box.append(l)});
bar(box,[['▶ Preview',()=>{ctx();[0,4,7].forEach(o=>voiceVel(G,i,ac.currentTime,(c.base||60)+o,.9,.8))}],['Done',()=>{box.hidden=true;box.className='ed';render()},true]])}
function x7Edit(i){ctx();const c=P.ch[i],box=$('ed');if(!c||c.type!='x1987')return;box.className='ed sheet';box.hidden=false;box.innerHTML='';
 box.append(el('h3','','GEM-X1987 · '+c.name),el('p','tiny','Import a DX7 .syx file (single voice or 32-voice bank).'));
 const f=el('input');f.type='file';f.accept='.syx';f.onchange=async()=>{const file=f.files[0];if(!file)return;const v=GemX.parse(new Uint8Array(await file.arrayBuffer()));if(!v.length)return alert('No DX7 voices found in this file.');snap();c.voices=v;c.voice=0;dirty=1;x7Edit(i)};f.hidden=true;box.append(f);bar(box,[['Import .syx file',()=>f.click(),true]]);
 const l=el('label','','Voice'),m=el('select');m.replaceChildren(...(c.voices||[GemX.voiceOf(c)]).map((v,k)=>new Option((k+1)+'. '+v.name,k)));m.value=c.voice|0;m.onchange=()=>{snap();c.voice=+m.value;dirty=1};l.append(m);box.append(l);
 const push=o=>{const n=GemX.node(ac,strip(G,i),c);if(n)n.port.postMessage({o})};
 const q={cut:c.xcut==null?1:c.xcut,res:c.xres||0,lfo:c.xlr==null?.3:c.xlr,vib:c.xvib||0},g=el('div','cpg x7'),cl=v=>Math.max(0,Math.min(1,v));
 [['CUTOFF','cut',v=>Math.round(v*100)+'%',1],['RESO','res',v=>Math.round(v*100)+'%',0],['LFO RATE','lfo',v=>(.1*Math.pow(120,v)).toFixed(2)+' Hz',.3],['VIB','vib',v=>Math.round(v*v*100)+' ct',0]].forEach(([t,k,fmt,def])=>g.append(knob(q,[t,k,[cl,cl],fmt,def],()=>{c.xcut=q.cut;c.xres=q.res;c.xlr=q.lfo;c.xvib=q.vib;dirty=1;push({cut:q.cut,res:q.res,lfoR:q.lfo,vib:q.vib})})));
 box.append(g,el('p','tiny','LFO RATE and VIB are added after the DX7 sound is made, so the .syx values are never changed. Drag a knob; double-tap to reset.'));
 box.append(el('p','tiny','Octave (0 = normal): at +1, playing C3 sounds C4; at -1 it sounds C2.'));
 bar(box,[-2,-1,0,1,2].map(v=>[(v>0?'+':'')+v,()=>{snap();c.x7o=v;dirty=1;x7Edit(i)},(c.x7o|0)==v]));
 bar(box,[[c.xmono?'Mono':'Poly',()=>{snap();c.xmono=!c.xmono;push({mono:c.xmono?1:0});x7Edit(i)},c.xmono]]);
 bar(box,[['▶ Preview',()=>{ctx();voiceVel(G,i,ac.currentTime,c.base||60,.6,.8)}],['Done',()=>{box.hidden=true;render()},true]])}
// 3x-Gem: three oscillators with phase, invert, stereo detune and pan.
const WAVES=[['sine','Sine'],['triangle','Triangle'],['square','Square'],['sawtooth','Saw'],['noise','Noise']],pwc=new WeakMap;
function gemWave(x,q){let m=pwc.get(x);if(!m)pwc.set(x,m=new Map);const key=q.w+'|'+(q.ph||0)+'|'+(q.inv?1:0);let w=m.get(key);if(w)return w;
  const N=64,re=new Float32Array(N),im=new Float32Array(N),sg=q.inv?-1:1,ph=(q.ph||0)*2*Math.PI;
  for(let n=1;n<N;n++){const b=sg*(q.w=='sine'?(n==1?1:0):q.w=='square'?(n%2?4/(Math.PI*n):0):q.w=='sawtooth'?(n%2?2:-2)/(Math.PI*n):(n%2?(n%4==1?8:-8)/(Math.PI*Math.PI*n*n):0));re[n]=b*Math.sin(n*ph);im[n]=b*Math.cos(n*ph)}
  w=x.createPeriodicWave(re,im,{disableNormalization:true});m.set(key,w);return w}
function gemOsc(x,g,q,m,t,dest){const hz=440*2**((m-69+(q.semi|0))/12),sp=q.sd||0;
  return(sp?[-1,1]:[0]).map(side=>{let o;if(q.w=='noise'){o=x.createBufferSource();o.buffer=g.n;o.loop=true}else{o=x.createOscillator();o.setPeriodicWave(gemWave(x,q));o.frequency.setValueAtTime(hz,t);o.detune.value=(q.det||0)+side*sp}
    const pn=x.createStereoPanner(),lv=x.createGain();pn.pan.value=Math.max(-1,Math.min(1,(q.pan||0)+side*.7));lv.gain.value=sp?.7:1;o.connect(lv);lv.connect(pn);pn.connect(dest);o.start(t);return o})}
function xgEdit(i){ctx();const c=P.ch[i],box=$('ed');if(!c||c.type!='3x')return;c.osc=c.osc||copy(OSC3);box.className='ed sheet';box.hidden=false;box.innerHTML='';
  box.append(el('h3','','3x-Gem · '+c.name));
  c.osc.forEach((q,k)=>{box.append(el('h3','','Oscillator '+(k+1)));
    bar(box,[...WAVES.map(([w,n])=>[n,()=>{snap();q.w=w;dirty=1;xgEdit(i)},q.w==w]),['Invert',()=>{snap();q.inv=!q.inv;dirty=1;xgEdit(i)},!!q.inv]]);
    const grid=el('div');grid.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:6px 12px';
    [['Coarse','semi',-24,24,1],['Fine','det',-100,100,1],['Phase offset','ph',0,1,.01],['Stereo detune','sd',0,50,1],['Pan','pan',-1,1,.01],['Level','lvl',0,1,.01]].forEach(([lab,f,lo,hi,st])=>{
      const l=el('label'),n=el('span','',lab+' · '+(q[f]||0)),r=el('input');r.type='range';r.min=lo;r.max=hi;r.step=st;r.value=q[f]||0;r.style.width='100%';r.onpointerdown=snap;r.oninput=()=>{q[f]=+r.value;n.textContent=lab+' · '+q[f];dirty=1};l.append(n,r);grid.append(l)});
    box.append(grid)});
  bar(box,[['▶ Preview',()=>{ctx();voiceVel(G,i,ac.currentTime,c.base||48,.6,.8)}],['Done',()=>{box.hidden=true;render()},true]])}
function dxEdit(i){ctx();const c=P.ch[i],box=$('ed');if(!c||c.type!='dx10')return;const p=dxOf(c);box.className='ed sheet';box.hidden=false;box.innerHTML='';
box.append(el('h3','','GEMMIE DX10 · '+c.name));
if(!ac.wg)box.append(el('p','tiny','GEMMIE DX10 is still loading, or this WebView has no AudioWorklet.'));
bar(box,[['▶ Preview',()=>prev(i)],['Done',()=>{box.hidden=true;box.className='ed';render()},true]]);
const g=el('div','cpg'),rows=[
 ['WAV',0,v=>Math.round(v*100)+'%',DXDEF[0]],
 ['COARSE',1,v=>{const s=Math.round(v*4)-2;return (s>0?'+':'')+s+' oct'},.5],
 ['LFO RATE',2,v=>(.1*Math.pow(120,v)).toFixed(2)+' Hz',DXDEF[2]],
 ['VIB',3,v=>Math.round(v*v*100)+' ct',0],
 ['ATT',4,v=>dxMs(.002*Math.pow(1000,v)),0],
 ['DEC',5,v=>v>=.98?'hold':dxMs(.03*Math.pow(200,v/.98)),DXDEF[5]],
 ['REL',6,v=>dxMs(.004*Math.pow(750,v)),DXDEF[6]],
 ['M.COARSE',7,v=>'×'+DXR[Math.max(0,Math.min(15,Math.round(v*15)))],DXDEF[7]],
 ['FINE',8,v=>{const x=2*v-1,s=7*x*x*x;return (s>=0?'+':'')+s.toFixed(2)+' st'},.5],
 ['VEL.SEN',9,v=>Math.round(v*100)+'%',.5],
 ['THRU',10,v=>Math.round(v*100)+'%',0],
 ['INIT',11,v=>Math.round(v*100)+'%',DXDEF[11]],
 ['TIME',12,v=>dxMs(.01*Math.pow(600,v)),DXDEF[12]],
 ['SUS',13,v=>Math.round(v*100)+'%',DXDEF[13]],
 ['M.REL',14,v=>dxMs(.01*Math.pow(300,v)),DXDEF[14]]];
rows.forEach(([t,k,fmt,def])=>{const snapN=k==1?n=>Math.round(n*4)/4:k==7?n=>Math.round(n*15)/15:n=>n;g.append(knob(p,[t,k,[v=>Math.max(0,Math.min(1,v)),n=>snapN(Math.max(0,Math.min(1,n)))],fmt,def],()=>{mix();dirty=1}))});
box.append(g,el('p','tiny','Eight-voice two-operator FM. WAV is brightness, COARSE is the carrier octave, M.COARSE / FINE set the modulator ratio. DEC at the top holds the note. Drag a knob. Double-tap a knob to reset it.'));}
