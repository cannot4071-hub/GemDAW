// OLED mode helpers for canvas drawing (CSS handles the rest, see index.html): dark fills become #000, dim grid lines get lighter
const gdOn=()=>document.documentElement.classList.contains('oled'),gdBg=c=>gdOn()?'#000000':c,gdLn=c=>gdOn()?'#4a4a4a':c;

const $=i=>document.getElementById(i),COL=['#ff6b5e','#ffb238','#e9e05a','#7ad97a','#4fd1c5','#62a8ff','#b48cff','#ff7ec0'];
const mk=(name,type,o)=>Object.assign({name,type,vol:.8,gain:1,pan:0,panAmt:100,cut:1,rev:0,mute:false,solo:false},o);
const KIT={Kick:['Kick','HardingsNGGYUKick','EminemKick','GritKick','LeavingKick','VillKick','ExaggerateKick','SwagKick','DirtyKick','ChopBassKick','DJPaulKick'],Snare:['NGGYUSnare','707Snare'],Clap:['DanceClap','PluckClap','LowClap','TrapClap','KhaledClap','ClubClap','SynthesizedClap','SnapClap'],'Closed hat':['HiHatClosed','VerbClosedHat'],'Open hat':['HiHatOpen','VerbOpenHat'],Rimshot:['Rimmshot'],Sidestick:['Sidestick'],Tambourine:['Tambourine'],Cowbell:['Cowbell','VintageCowbell'],Cabasa:['Cabasa'],Snap:['Snap','SmallSnap','MaticSnap']};
const KITX={Misc:['K1','K2','K3','K4']},KALL=Object.assign({},KIT,KITX);
const kitSound=(k,f=KIT[k][0])=>({type:'sample',kit:k,file:f,id:'kit:'+f}),kitCh=k=>mk(k,'sample',kitSound(k));
function upgrade(q){delete q.mixerScenes;delete q.effectPresets;delete q.takeGroups;(q.ch||[]).forEach(c=>{if(c.type=='3x'&&c.name=='3x Osc')c.name='3x-Gem'});
  if(!q.kit){q.kit=1;const old={kick:'Kick',snare:'Snare',hat:'Closed hat'};
  q.ch.forEach(c=>{const k=old[c.type];if(k){if(c.name=='Hat')c.name=k;Object.assign(c,kitSound(k))}});
  Object.keys(KIT).forEach(k=>q.ch.some(c=>c.kit==k)||q.ch.push(kitCh(k)))}
  if(q.loopA==null)q.loopA=0;if(q.loopB==null)q.loopB=Math.min(4,q.bars||16);
  if(q.master==null)q.master=1;if(!q.masterCp)q.masterCp={on:false,thr:-18,ratio:4,att:20,rel:300,gain:0,type:1};
  if(!q.clips){q.clips=[];const by={};Object.keys(q.song||{}).forEach(k=>{const d=k.lastIndexOf('.');(by[k.slice(0,d)]=by[k.slice(0,d)]||[]).push(+k.slice(d+1))});
  Object.keys(by).forEach(t=>{const b=by[t].sort((x,y)=>x-y);let s=b[0],z=s;for(let i=1;i<=b.length;i++){if(b[i]==z+1){z=b[i];continue}q.clips.push({t,s:s*16,l:(z-s+1)*16});s=b[i];z=s}});q.song={}}
  if(!Array.isArray(q.lens))q.lens=[];q.pats.forEach((_,i)=>{const l=q.lens[i];q.lens[i]=Number.isInteger(l)&&l>0&&l<=((q.pk||[])[i]=='k'?65536:512)?l:([4,8,16,32,64].includes(q.steps)?q.steps:16)});
  if(!Array.isArray(q.pk))q.pk=[];
  for(let p=0,n=q.pats.length;p<n;p++){if(q.pk[p])continue;const pt=q.pats[p],kk=[],dd=[];Object.keys(pt).forEach(i=>{const c=q.ch[i];if(!c||!(pt[i]||[]).length)return;(['clap','sample'].includes(c.type)?dd:kk).push(i)});
   if(kk.length&&dd.length){const np={};kk.forEach(i=>{np[i]=pt[i];delete pt[i]});const j=q.pats.length;q.pats.push(np);q.lens[j]=q.lens[p];q.pk[p]='d';q.pk[j]='k';(q.names=q.names||[])[j]=((q.names||[])[p]||'Pattern '+(p+1))+' keys';q.clips.filter(c=>c.t=='p'+p).forEach(c=>q.clips.push(Object.assign({},c,{t:'p'+j})))}
   else q.pk[p]=kk.length?'k':'d'}
  q.ch.forEach(c=>{if(c.type!='x1987'){delete c.voices;delete c.voice}if(c.mute==null)c.mute=false;if(c.solo==null)c.solo=false;if(c.gain==null)c.gain=1;if(c.panAmt==null)c.panAmt=100;if(c.vol>4)c.vol=4});if(!q.rv)q.rv={size:1.6,damp:.5,pre:0,wet:1};
  return q}
const fresh=()=>upgrade({kit:1,bpm:120,swing:0,bars:16,steps:16,master:1,loopA:0,loopB:4,ch:[...Object.keys(KIT).map(kitCh),mk('Bass','sawtooth',{cut:.45,base:36}),mk('Lead','square',{vol:.4,base:60}),mk('Keys','triangle',{rev:.3,base:60}),mk('Pad','sine',{vol:.35,rev:.45,base:48,fx:{on:true,type:2,mix:.55,noise:.05,out:0,mono:false,speed:1}}),mk('GEM DX10','dx10',{base:60,vol:.55,rev:.22})],pats:[{},{},{},{}],pk:['d','d','k','k'],song:{}});
const lastPat={};let P=fresh(),tab='Beat',pat=0,song=false,sel=4,oct=0,len=2,hist=[],fut=[],met=0,loopOn=0,countIn=0,bufs={},ac,G,timer,step=0,next=0,rec,dirty,loopAnchor=null,tool='tap',bw=22,cue=0,mv=null,vizOn=true,raf=0;
const drum=c=>['clap','sample'].includes(c.type);
const pk=i=>(P.pk||[])[i]||'d',pname=i=>(P.names||[])[i]||((pk(i)=='k'?'Piano Pattern ':'Pattern ')+P.pats.slice(0,i+1).filter((_,j)=>pk(j)==pk(i)).length),renamePat=()=>{const n=prompt('Pattern name',pname(pat));if(n){snap();(P.names=P.names||[])[pat]=n;render()}},copy=o=>JSON.parse(JSON.stringify(o));
const span=(c,b)=>{const s=Math.min(c.s||0,b.duration-.005);return[s,Math.max(s+.005,Math.min(c.e??b.duration,b.duration))]},revs=new WeakMap;
function rev(b){if(!revs.has(b)){const r=ac.createBuffer(b.numberOfChannels,b.length,b.sampleRate);for(let k=0;k<b.numberOfChannels;k++)r.copyToChannel(b.getChannelData(k).slice().reverse(),k);revs.set(b,r)}return revs.get(b)}
function clip(g,i,t,rate,dur){const c=P.ch[i],b=bufs[c.id],[s,e]=span(c,b),x=g.x,src=x.createBufferSource(),a=x.createGain(),d=dur||(e-s)/rate,f=Math.min(.003,d/4);
src.buffer=c.rv?rev(b):b;src.playbackRate.value=rate;a.gain.setValueAtTime(0,t);a.gain.linearRampToValueAtTime(1,t+f);a.gain.setValueAtTime(1,t+d-f);a.gain.linearRampToValueAtTime(0,t+d);src.connect(a);a.connect(strip(g,i).f);
src.start(t,c.rv?b.duration-e:s);src.stop(t+d);return src}
function graph(x){const out=x.createGain(),lim=x.createDynamicsCompressor(),m=x.createGain(),an=x.createAnalyser();an.fftSize=1024;an.smoothingTimeConstant=.7;m.gain.value=P.master??1;out.connect(lim);lim.connect(m);m.connect(x.destination);if(wantAn())m.connect(an);

const n=x.createBuffer(1,x.sampleRate,x.sampleRate),d=n.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
return{x,out,lim,n,s:[],m,an}}
function strip(g,i){if(g.s[i])return g.s[i];const x=g.x,f=x.createBiquadFilter(),v=x.createGain(),p=x.createStereoPanner(),r=x.createGain(),ri=x.createGain(),a=x.createAnalyser();a.fftSize=2048;a.smoothingTimeConstant=.8;
f.connect(ri);ri.connect(v);ri.connect(r);
v.connect(p);p.connect(g.out);if(wantAn())p.connect(a);return set(g,i,g.s[i]={f,v,p,r,a,ri,nx:v})}
// C plugins include the shared effects, instruments, GemDelay and Gem Beat.
const GEMF={chorus:'gem60chorus.wasm',comp:'gemmie.wasm',eq:'gemq.wasm',verb:'gemverb.wasm',dx10:'gemdx10.wasm',bass:'gembass.wasm',blood:'gemblood.wasm',delay:'gemdelay.wasm',beat:'gembeat.wasm'},GEMW={};let GQ=null;
async function gemLoad(x){await x.audioWorklet.addModule('gem.js');for(const k in GEMF)if(!GEMW[k]){const r=await fetch(GEMF[k]);GEMW[k]=await r.arrayBuffer();try{GEMM[k]=await WebAssembly.compile(GEMW[k])}catch(e){}}x.wg=1}
const GEMM={};let gemBad=0;
const gemNode=(x,u,m,notes)=>{const base={unit:u,wasm:GEMW[u],msg:Object.assign({jump:1},m||{})};if(notes&&notes.length)base.notes=notes;const opt={outputChannelCount:[2],processorOptions:base};if(u==='dx10'||u==='bass')opt.numberOfInputs=0;const mk=o=>new AudioWorkletNode(x,'gem-fx',Object.assign({},opt,{processorOptions:Object.assign({},base,o)}));if(GEMM[u]&&!gemBad){try{return mk({mod:GEMM[u]})}catch(e){gemBad=1}}return mk({})},gemSend=(n,m)=>n.port.postMessage(m);
const eqMsg=c=>{const q=eqOf(c),s=[];q.forEach((b,k)=>s.push([3*k,b.f],[3*k+1,b.g],[3*k+2,b.q]));s.push([12,c.eqOff?1:0]);return{set:s,apply:1}};
const cpMsg=f=>({set:[[0,f.thr],[1,f.ratio],[2,f.att/1000],[3,f.rel/1000],[4,f.gain],[5,CPT[f.type|0][1]]],apply:1});
const BLOODDEF={on:false,preBand:.18,color:.5,preAmp:.22,x100:false,postFilter:.72,postGain:.72};
const bloodOf=c=>{if(!c.blood)c.blood=Object.assign({},BLOODDEF);else Object.keys(BLOODDEF).forEach(k=>{if(c.blood[k]==null)c.blood[k]=BLOODDEF[k]});return c.blood};
const bloodOn=c=>!!(c&&c.blood&&c.blood.on);
// GemDelay (insert, not on Master): tempo-synced stereo delay. time = quarter-beat steps 1..12, ofs = -1..1 (+-1/4 beat), knobs are 0..1
const DLYDEF={on:false,pan:0,vol:.8,mode:0,fb:.5,cut:.9,time:3,ofs:0,dry:.8};
const dlyOf=c=>{if(!c.dly)c.dly=Object.assign({},DLYDEF);else Object.keys(DLYDEF).forEach(k=>{if(c.dly[k]==null)c.dly[k]=DLYDEF[k]});return c.dly};
const dlyOn=c=>!!(c&&c.dly&&c.dly.on);
const dlyBeats=f=>(Math.max(1,Math.min(12,Math.round(f.time)))/4)+(Math.max(-1,Math.min(1,+f.ofs||0))*.25);
const dlySec=f=>Math.max(.002,Math.min(4.9,dlyBeats(f)*60/Math.max(20,P.bpm||120)));
const dlyHz=n=>200*Math.pow(100,Math.max(0,Math.min(1,n)));
const dlyMsg=c=>{const f=dlyOf(c);return{set:[[0,f.pan],[1,f.vol*1.25],[2,f.mode|0],[3,f.fb],[4,f.cut>=.98?30000:dlyHz(f.cut)],[5,dlySec(f)],[6,f.dry*1.25]],apply:1}};
const bloodMsg=f=>({set:[[0,f.preBand],[1,f.color],[2,f.preAmp],[3,f.x100?1:0],[4,f.postFilter],[5,f.postGain]],apply:1});
function routeMaster(g){if(!g||!g.out||!g.m)return;
 const cp=P.masterCp||(P.masterCp={on:false,thr:-18,ratio:4,att:20,rel:300,gain:0,type:1}),bf=P.masterBlood||(P.masterBlood=Object.assign({},BLOODDEF));
 const bo=!!(g.x.wg&&bf.on),co=!!(g.x.wg&&cp.on);
 if(bo&&!g.mb)g.mb=gemNode(g.x,'blood',bloodMsg(bf));if(g.mb)gemSend(g.mb,bloodMsg(bf));
 if(co&&!g.mc)g.mc=gemNode(g.x,'comp',cpMsg(cp));if(g.mc)gemSend(g.mc,cpMsg(cp));
 const key=(bo?1:0)+(co?2:0);if(g.masterFxKey===key)return;g.masterFxKey=key;
 try{g.out.disconnect()}catch(e){};let n=g.out;if(bo){n.connect(g.mb);n=g.mb}if(co){n.connect(g.mc);n=g.mc}n.connect(g.lim);
}
const masterCpOn=()=>!!(P.masterCp&&P.masterCp.on);
const fxMsg=f=>{f=f||FXD;return{set:[[0,f.on?1:0],[1,f.type|0],[2,f.mix==null?.5:f.mix],[3,f.noise||0],[4,f.out||0],[5,f.mono?1:0],[6,f.speed||1]],apply:1}};
const rvMsg=r=>({set:[[0,r.size],[1,r.damp],[2,r.pre],[3,r.lo==null?160:r.lo],[4,r.hi==null?7500:r.hi]],apply:1});
const DXDEF=[.35,.5,.3,0,0,.78,.35,.2,.5,.5,0,.65,.45,.3,.35],DXR=[.25,.5,1,2,3,4,5,6,7,8,9,10,11,12,14,16];
const dxOf=c=>{if(!Array.isArray(c.dx)||c.dx.length<15){const d=DXDEF.slice();if(Array.isArray(c.dx))for(let i=0;i<c.dx.length&&i<15;i++)d[i]=+c.dx[i];c.dx=d}return c.dx};
const dxMsg=c=>{const p=dxOf(c);return{set:p.map((v,i)=>[i,+v]),apply:1}};
const dxMs=s=>s<1?Math.round(s*1000)+' ms':s.toFixed(2)+' s';
const BASSDEF=[1,1,1,.5,.5,.5,.48,.18,.50,.34,.08,.55,.66,.32,.10,.66,.85];
const bassOf=c=>{if(!Array.isArray(c.bass)||c.bass.length<17){const d=BASSDEF.slice();if(Array.isArray(c.bass))for(let i=0;i<c.bass.length&&i<17;i++)d[i]=+c.bass[i];c.bass=d}return c.bass};
const bassMsg=c=>({set:bassOf(c).map((v,i)=>[i,+v]),apply:1});
async function gqInit(){try{const b=await(await fetch(GEMF.eq)).arrayBuffer(),e=(await WebAssembly.instantiate(b,{})).instance.exports;GQ={e,L:new Float32Array(e.memory.buffer,e.l(),512),R:new Float32Array(e.memory.buffer,e.r(),512)}}catch(x){}}
// Gem Quantisizer curve for the editor: the same C filters, asked for their response (dB) at the given frequencies
function eqResp(c,fr,out){if(!GQ){out.fill(0);return}const e=GQ.e;e.init(ac?ac.sampleRate:48000);eqMsg(c).set.forEach(([i,v])=>e.set(i,v));e.apply();
 for(let s=0;s<fr.length;s+=512){const n=Math.min(512,fr.length-s);GQ.L.set(fr.subarray(s,s+n));e.resp(n);out.set(GQ.R.subarray(0,n),s)}}
// Per-channel insert order: EQ -> chorus -> overdrive -> GemDelay -> Gem Beat -> reverb send -> compressor -> fader.
function route(g,s,c){const w=g.x.wg,qo=w&&eqOn(c),ko=w&&cpOn(c),bo=w&&bloodOn(c),dl=w&&dlyOn(c),gb=w&&gbOn(c);
if(qo&&!s.q)s.q=gemNode(g.x,'eq',eqMsg(c));if(ko&&!s.k)s.k=gemNode(g.x,'comp',cpMsg(c.cp));if(bo&&!s.b)s.b=gemNode(g.x,'blood',bloodMsg(bloodOf(c)));if(dl&&!s.d)s.d=gemNode(g.x,'delay',dlyMsg(c));if(gb&&!s.gb)s.gb=gbNew(g,s,c);
if(qo)gemSend(s.q,eqMsg(c));if(ko)gemSend(s.k,cpMsg(c.cp));if(bo)gemSend(s.b,bloodMsg(bloodOf(c)));if(dl)gemSend(s.d,dlyMsg(c));if(gb)gemSend(s.gb,gbMsg(c,s));
const key=(qo?1:0)+(s.c?2:0)+(bo?4:0)+(ko?8:0)+(dl?16:0)+(gb?32:0);if(s.rk===key||(s.rk==null&&!key))return s.rk=key;s.rk=key;
const ch=[s.f,qo&&s.q,s.c,bo&&s.b,dl&&s.d,gb&&s.gb,s.ri,ko&&s.k].filter(Boolean);[s.f,s.q,s.c,s.b,s.d,s.gb,s.ri,s.k].forEach(n=>n&&n.disconnect());for(let k=0;k<ch.length;k++)ch[k].connect(k+1<ch.length?ch[k+1]:s.v);
// The reverb send taps the signal after Gem Beat and returns before the compressor/fader.
s.nx=ch[ch.indexOf(s.ri)+1]||s.v;s.ri.connect(s.r);if(s.rv){try{s.rv.disconnect()}catch(e){}s.rv.connect(s.nx)}}
function set(g,i,s){const c=P.ch[i],any=P.ch.some(c=>c.solo);
if(g.x.wg&&((c.fx&&c.fx.on)||s.c)){if(!s.c)s.c=gemNode(g.x,'chorus',fxMsg(c.fx));else gemSend(s.c,fxMsg(c.fx))}
route(g,s,c);
s.f.frequency.value=80*Math.pow(c.type=='sf2'?600:225,c.cut);s.v.gain.value=c.mute||(any&&!c.solo)?0:(c.vol*(c.gain||1));s.p.pan.value=(c.pan||0)*((c.panAmt==null?100:c.panAmt)/100);s.r.gain.value=c.rev;
if(c.rev>0&&g.x.wg){if(!s.rv){s.rv=gemNode(g.x,'verb',rvMsg(rvOf(c)));s.r.connect(s.rv);s.rv.connect(s.nx||s.v)}else gemSend(s.rv,rvMsg(rvOf(c)))}
if(c.type=='dx10'&&g.x.wg&&GEMW.dx10){if(!s.dx){s.dx=gemNode(g.x,'dx10',dxMsg(c),g.dxPre&&g.dxPre[i]);try{s.dx.connect(s.f)}catch(e){}}else gemSend(s.dx,dxMsg(c))}
else if(s.dx){try{s.dx.port.postMessage({kill:1})}catch(e){}try{s.dx.disconnect()}catch(e){}s.dx=null}
if(c.type=='gembass'&&g.x.wg&&GEMW.bass){if(!s.bass){s.bass=gemNode(g.x,'bass',bassMsg(c));try{s.bass.connect(s.f)}catch(e){}}else gemSend(s.bass,bassMsg(c))}
else if(s.bass){try{s.bass.port.postMessage({kill:1})}catch(e){}try{s.bass.disconnect()}catch(e){}s.bass=null}
return s}
const mix=()=>{if(!G)return;G.m.gain.value=P.master??1;routeMaster(G);G.s.forEach((s,i)=>s&&P.ch[i]&&set(G,i,s))};
function sus(g,to,t,a,dur){const e=g.x.createGain(),at=Math.min(.008,dur/4);e.gain.setValueAtTime(0,t);e.gain.linearRampToValueAtTime(a,t+at);e.gain.setValueAtTime(a,t+dur);e.gain.linearRampToValueAtTime(0,t+dur+.07);e.connect(to);return e}
function env(g,to,t,a,dur){const e=g.x.createGain();e.gain.setValueAtTime(a,t);e.gain.exponentialRampToValueAtTime(.001,t+dur);e.connect(to);return e}
function voice(g,i,t,m,dur){const x=g.x,c=P.ch[i],to=strip(g,i).f;
if(c.type=='sample'){if(!bufs[c.id])return;g.last=g.last||{};if(c.self&&g.last[i])try{g.last[i].stop(t)}catch(e){}g.last[i]=clip(g,i,t,2**((c.pitch||0)/12));return}
const noise=(type,hz,d,a,at)=>{const s=x.createBufferSource(),f=x.createBiquadFilter();s.buffer=g.n;f.type=type;f.frequency.value=hz;s.connect(f);f.connect(env(g,to,at,a,d));s.start(at);s.stop(at+d)};
const osc=(type,hz,d,a)=>{const o=x.createOscillator();o.type=type;o.frequency.setValueAtTime(hz,t);o.connect(sus(g,to,t,a,d-.08));o.start(t);o.stop(t+d)};
if(c.type=='clap')[0,.012,.026].forEach(o=>noise('bandpass',1300,.12,.8,t+o));else osc(c.type,440*Math.pow(2,(m-69)/12),dur+.08,.35)}
const sd=()=>15/P.bpm;
const KMAX=65536,steps=(p=pat)=>{const l=(P.lens||[])[p];return Number.isInteger(l)&&l>0&&l<=(pk(p)=='k'?KMAX:512)?l:16};
function grow(t){if(!P.free)return;const cap=pk(pat)=='k'?KMAX:512;let L=steps();while(t>=L-4&&L+16<=cap)L+=16;P.lens[pat]=L}
// note vel: n[3] optional 0-1 — applied in voice via gain if sample; synth uses env amp
function voiceVel(g,i,t,m,dur,vel){const x=g.x,c=P.ch[i],to=strip(g,i).f,a=vel!=null?vel:.9;
if(c.type=='x1987'){const n=GemX.node(x,strip(g,i),c,g.dxPre&&g.dxPre[i]);if(n&&!g.dxPre)GemX.send(n,c,[{t:t,k:'on',n:m|0,v:a},{t:t+Math.max(.03,dur),k:'off',n:m|0}]);return}
if(c.type=='m1'){SlapM1.voice(x,to,t,m|0,a).stop(t+Math.max(.03,dur));return}
if(c.type=='dx10'){const s=g.s[i];if(s&&s.dx&&!g.dxPre)s.dx.port.postMessage({notes:[{t:t,k:'on',n:m|0,v:a},{t:t+Math.max(.03,dur),k:'off',n:m|0}]});return}if(c.type=='gembass'){const s=g.s[i];if(s&&s.bass)s.bass.port.postMessage({notes:[{t:t,k:'on',n:m|0,v:a},{t:t+Math.max(.03,dur),k:'off',n:m|0}]});return}if(c.type=='sf2'){const v=sfStart(g,i,t,m,a);if(v)v.stop(t+Math.max(.03,dur));return}
if(c.type=='sample'){if(!bufs[c.id])return;g.last=g.last||{};if(c.self&&g.last[i])try{g.last[i].stop(t)}catch(e){}
  const rate=2**((c.pitch||0)/12),b=bufs[c.id],[s,e]=span(c,b),src=x.createBufferSource(),gn=x.createGain(),d=(e-s)/rate,f=Math.min(.003,d/4);
  src.buffer=c.rv?rev(b):b;src.playbackRate.value=rate;gn.gain.setValueAtTime(0,t);gn.gain.linearRampToValueAtTime(a,t+f);gn.gain.setValueAtTime(a,t+d-f);gn.gain.linearRampToValueAtTime(0,t+d);
  src.connect(gn);gn.connect(to);src.start(t,c.rv?b.duration-e:s);src.stop(t+d);g.last[i]=src;return}
if(c.type=='3x'){(c.osc||OSC3).forEach(q=>{if(!q.lvl)return;const out=sus(g,to,t,.2*a*q.lvl,dur);gemOsc(x,g,q,m,t,out).forEach(o=>o.stop(t+dur+.08))});return}
const noise=(type,hz,d,amp,at)=>{const s=x.createBufferSource(),f=x.createBiquadFilter();s.buffer=g.n;f.type=type;f.frequency.value=hz;s.connect(f);f.connect(env(g,to,at,amp,d));s.start(at);s.stop(at+d)};
const osc=(type,hz,d,amp)=>{const o=x.createOscillator();o.type=type;o.frequency.setValueAtTime(hz,t);o.connect(sus(g,to,t,amp,d-.08));o.start(t);o.stop(t+d)};
if(c.type=='clap')[0,.012,.026].forEach(o=>noise('bandpass',1300,.12,.8*a,t+o));else osc(c.type,440*Math.pow(2,(m-69)/12),dur+.08,.35*a)}
function holdVoice(g,i,m,vel){const c=P.ch[i];
if(c&&c.type=='dx10'){const s=strip(g,i);if(!s.dx)return()=>{};const note=m|0,v=vel!=null?vel:.9,n=s.dx;n.port.postMessage({notes:[{t:g.x.currentTime,k:'on',n:note,v:v}]});let done=0;return()=>{if(done)return;done=1;n.port.postMessage({notes:[{t:g.x.currentTime,k:'off',n:note}]})}}
if(c&&c.type=='gembass'){const s=strip(g,i);if(!s.bass)return()=>{};const note=m|0,v=vel!=null?vel:.9,n=s.bass;n.port.postMessage({notes:[{t:g.x.currentTime,k:'on',n:note,v:v}]});let done=0;return()=>{if(done)return;done=1;n.port.postMessage({notes:[{t:g.x.currentTime,k:'off',n:note}]})}}
if(c&&c.type=='x1987'){const n=GemX.node(g.x,strip(g,i),c);if(!n)return()=>{};const note=m|0;GemX.send(n,c,[{t:g.x.currentTime,k:'on',n:note,v:vel!=null?vel:.9}]);return()=>GemX.send(n,c,[{t:g.x.currentTime,k:'off',n:note}])}
if(c&&c.type=='m1'){const v=SlapM1.voice(g.x,strip(g,i).f,g.x.currentTime,m|0,vel!=null?vel:.9);return()=>v.stop(g.x.currentTime)}
if(c&&c.type=='sf2'){const v=sfStart(g,i,g.x.currentTime,m,vel!=null?vel:.9);return()=>{if(v)v.stop(g.x.currentTime)}}if(!c||c.type=='sample'||c.type=='clap'||c.type=='audio'){voiceVel(g,i,g.x.currentTime,m,.3,vel);return()=>{}}
 const x=g.x,to=strip(g,i).f,t=x.currentTime,a=vel!=null?vel:.9,out=x.createGain(),os=[];out.gain.setValueAtTime(0,t);out.gain.linearRampToValueAtTime(.35*a,t+.01);out.connect(to);
 if(c.type=='3x')(c.osc||OSC3).forEach(q=>{if(!q.lvl)return;const gq=x.createGain();gq.gain.value=q.lvl*.57;gq.connect(out);os.push(...gemOsc(x,g,q,m,t,gq))});
 else{const o=x.createOscillator();o.type=c.type;o.frequency.value=440*2**((m-69)/12);o.connect(out);o.start(t);os.push(o)}
 let done=0;return()=>{if(done)return;done=1;const n=x.currentTime;out.gain.cancelScheduledValues(n);out.gain.setValueAtTime(out.gain.value,n);out.gain.linearRampToValueAtTime(0,n+.08);os.forEach(o=>{try{o.stop(n+.1)}catch(e){}})}}
// override voice used by sched to support velocity
function sched2(g,s,t,isSong){const d=sd();let tt=t;if(s%2)tt+=d*P.swing/100;
const play=(p,off,rem)=>{const L=steps(p),o=off%L,uc=g.x===ac;
if(o==0)P.ch.forEach((c,i)=>{if(g.cp)delete g.cp[p+':'+i];const ns=P.pats[p][i];if(!uc||!ns||!ns.length||!cacheable(c))return;const b=cacheGet(p,i);if(!b)return;
  const len=Math.min(L,rem),src=g.x.createBufferSource(),f=strip(g,i).f;src.buffer=b;
  if(rem<L){const gn=g.x.createGain(),te=tt+rem*d;gn.gain.setValueAtTime(1,te);gn.gain.linearRampToValueAtTime(0,te+.01);src.connect(gn);gn.connect(f);src.stop(te+.012)}else src.connect(f);
  src.start(tt);(g.cp=g.cp||{})[p+':'+i]=s+len});
P.ch.forEach((c,i)=>{if(g.cp&&g.cp[p+':'+i]>s)return;(P.pats[p][i]||[]).forEach(n=>{if(n[0]==o)voiceVel(g,i,tt,n[1],(n[2]||1)*d,n[3])})})};
if(!isSong)return play(pat,s,1e9);
P.clips.forEach(c=>{if(s<c.s||s>=c.s+c.l)return;
  if(isPat(c.t)){if(P.pm&&P.pm[c.t])return;if(P.pats[+c.t.slice(1)])play(+c.t.slice(1),s-c.s,c.s+c.l-s);return}
  const ch=P.ch.find(q=>q.id==c.t),b=ch&&bufs[ch.id];if(!b||(s-c.s)%16)return;
  const got=abuf(ch,b);if(!got)return;const[b2,u,v]=got,part=(v-u)/ch.bars,n=Math.min(16,c.s+c.l-s),k=((s-c.s)/16)%ch.bars,src=g.x.createBufferSource();
  src.buffer=ch.rv?rev(b2):b2;src.playbackRate.value=part/(d*16);src.connect(strip(g,P.ch.indexOf(ch)).f);src.start(t,(ch.rv?b2.duration-v:u)+part*k,part*n/16)})}
let patCue=0,patRangeA=0,patRangeB=0,patRangeKey='';
let playGen=0,starting=0;
async function warmSF(){let n=0;for(let i=0;i<P.ch.length;i++){const c=P.ch[i];if(c.type!='sf2'||!c.sf)continue;const sf=SFS[c.sf.id];if(!sf)continue;
  const keys=new Set();P.pats.forEach(p=>(p[i]||[]).forEach(x=>keys.add(x[1])));if(!keys.size)continue;
  for(const z of sfZones(sf,c.sf.bank|0,c.sf.patch|0))if([...keys].some(m=>m>=z.kr[0]&&m<=z.kr[1])){sfBuf(sf,z);if(++n%8==0)await nap()}}}
let lat=0;try{lat=+localStorage.gdlat||0}catch(e){}const LATH=['interactive','balanced','playback'],LATN=['Low latency','Balanced','Safe'];
function latCycle(){lat=(lat+1)%3;try{localStorage.gdlat=lat}catch(e){}alert('Audio mode: '+LATN[lat]+'. It applies the next time the app starts.');render()}
function ctx(){if(!ac){ac=new AudioContext({latencyHint:LATH[lat]||'interactive'});GemX.load(ac).catch(e=>{});G=graph(ac);const x=ac;gemLoad(x).then(()=>{mix();warm()}).catch(()=>{})}ac.resume()}
const patRangeActive=()=>patRangeKey===String(pat)&&patRangeB>patRangeA&&patRangeA>=0&&patRangeB<=steps();
const total=()=>{if(!song){if(loopOn&&patRangeActive())return patRangeB-patRangeA;return Math.max(1,steps()-Math.min(patCue,steps()-1))}if(loopOn){const a=Math.max(0,P.loopA|0),b=Math.max(a+1,P.loopB|0);return(b-a)*16}return P.bars*16};
const absStep=()=>{if(!song){if(loopOn&&patRangeActive())return patRangeA+step%total();return Math.min(patCue,steps()-1)+step%total()}if(loopOn)return Math.max(0,P.loopA|0)*16+step%total();return step%total()};
function tick(){const now=ac.currentTime;if(next<now-.08)next=now+.03; // main thread stalled: resync instead of firing every missed step at once
 while(next<now+.3){const abs=absStep();if(met&&abs%4==0)click(G,next,abs%16==0);sched2(G,abs,next,song);const s=abs,delay=Math.max(0,(next-ac.currentTime)*1000),markAt=performance.now()+delay;setTimeout(()=>mark(s,markAt),delay);next+=sd();step=(step+1)%total();if(!step)G.cp=null;if(rec&&step==0){stop();break}}}
function mark(s,markAt){if(!timer)return;const bar=Math.floor(s/16);$('pos').textContent=String(bar+1).padStart(3,'0')+':'+(((s%16)>>2)+1)+':'+(s%4+1);document.querySelectorAll('.now').forEach(e=>e.classList.remove('now'));
let local=s;if(song){const c=P.clips.find(o=>o.t=='p'+pat&&s>=o.s&&s<o.s+o.l);local=c?(s-c.s)%steps():-1;tlHead(s)}
curLocal=local;if(window.kbRecordMark)window.kbRecordMark(local,markAt||performance.now());window.prHead&&prHead(local);document.querySelectorAll('[data-t="'+local+'"]').forEach(e=>e.classList.add('now'));if(tab=='Song')document.querySelectorAll('[data-bar="'+bar+'"]').forEach(e=>e.classList.add('now'))}
function warm(){if(G){routeMaster(G);P.ch.forEach((c,i)=>strip(G,i))}}
function dxPrecompute(nSteps,isSong){const d=sd(),pre={};
 const add=(i,tt,n)=>{if(!P.ch[i]||!['dx10','x1987'].includes(P.ch[i].type))return;const a=n[3]!=null?n[3]:.9,note=n[1]|0,dur=Math.max(.03,(n[2]||1)*d);(pre[i]=pre[i]||[]).push({t:tt,k:'on',n:note,v:a},{t:tt+dur,k:'off',n:note})};
 const play=(p,off,tt)=>{const o=off%steps(p);P.ch.forEach((c,i)=>(P.pats[p][i]||[]).forEach(n=>{if(n[0]==o)add(i,tt,n)}))};
 for(let s=0;s<nSteps;s++){let tt=s*d;if(s%2)tt+=d*P.swing/100;if(!isSong){play(pat,s,tt);continue}P.clips.forEach(c=>{if(s<c.s||s>=c.s+c.l)return;if(typeof isPat=='function'&&isPat(c.t)&&P.pats[+c.t.slice(1)])play(+c.t.slice(1),s-c.s,tt)})}
 return pre}
function dispose(g){try{g.s.forEach(s=>{if(!s)return;[s.f,s.q,s.c,s.b,s.d,s.gb,s.k,s.rv,s.dx,s.x7].forEach(n=>{if(n&&n.port)n.port.postMessage({kill:1})});[s.f,s.q,s.c,s.b,s.d,s.gb,s.k,s.ri,s.v,s.p,s.r,s.a,s.rv,s.dx,s.x7].forEach(n=>{try{n&&n.disconnect()}catch(e){}})});if(g.mc&&g.mc.port)g.mc.port.postMessage({kill:1});[g.out,g.mc,g.lim,g.m,g.an].forEach(n=>{try{n&&n.disconnect()}catch(e){}})}catch(e){}}
function start(){clearInterval(timer);ctx();warm();cacheWarm();G.cp=null;step=(song&&!loopOn)?cue:0;next=ac.currentTime+.12;
  if(countIn&&!rec){const d=sd();for(let i=0;i<4;i++)click(G,next+i*d*4,i==0);next+=d*16}
  if(window.kbRecordMark){const first=absStep();let local=first;if(song){const clip=P.clips.find(c=>c.t=='p'+pat&&first>=c.s&&first<c.s+c.l);local=clip?(first-clip.s)%steps():-1}window.kbRecordMark(local,performance.now()+Math.max(0,(next-ac.currentTime)*1000));}
  if(typeof gbSyncAll==='function')gbSyncAll();
  timer=setInterval(tick,30);$('play').textContent='Stop';document.querySelectorAll('.nplay').forEach(b=>{b.textContent='Stop';b.classList.add('on')});kick()}
function stop(){if(window.kbReleaseAll)window.kbReleaseAll();playGen++;clearInterval(timer);timer=0;if(G){const o=G;G=graph(ac);dispose(o);setTimeout(warm,0)}$('play').textContent='Play';document.querySelectorAll('.nplay').forEach(b=>{b.textContent='Play';b.classList.remove('on')});vclr();curLocal=-1;window.prHead&&prHead(-1);$('pos').textContent='001:1:1';if(rec){rec.stop();rec=0}}
const DATA={};function st(){P.ch.forEach(c=>c.data&&(DATA[c.id]=c.data));return JSON.stringify(P,(k,v)=>k=='data'?undefined:v)}
function snap(){hist.push(st());fut.length=0;if(hist.length>40)hist.shift();dirty=1}
