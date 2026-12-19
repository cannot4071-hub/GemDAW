function addPat(clone,kind){snap();const n=P.pats.length,k=clone?pk(pat):(kind||'d');P.lens[n]=clone?steps():16;P.pats.push(clone?copy(P.pats[pat]):{});(P.pk=P.pk||[])[n]=k;(P.names=P.names||[])[n]=clone?pname(pat)+' copy':'';pat=n;if(!clone)tab=k=='k'?'Notes':'Beat';render()}
function patBar(v){bar(v,[['+ New Piano Roll Pattern',()=>addPat(0,'k')],['Clone',()=>addPat(1)],['Rename',renamePat],['Delete pattern',delPat],['Loop',()=>$('loop').click(),!!loopOn]]);
  const b=v.lastChild,s=el('select'),ln=el('input');P.pats.forEach((_,i)=>pk(i)=='k'&&s.add(new Option(pname(i),i)));s.value=pat;s.onchange=()=>{pat=+s.value;render()};
  const LM=pk(pat)=='k'?16384:128;ln.type='number';ln.min=1;ln.max=LM;ln.step=1;ln.style.width='56px';ln.value=+(steps()/4).toFixed(2);ln.onchange=()=>{let n=Math.round(+ln.value);if(!(n>=1))n=1;n=Math.min(LM,n);snap();P.lens[pat]=n*4;stop();render()};
  b.prepend(el('span','tiny','Pattern'),s,el('span','tiny','Len'),ln)}
function deletePatNow(target){snap();P.pats.splice(target,1);P.lens.splice(target,1);if(P.names)P.names.splice(target,1);if(P.pk)P.pk.splice(target,1);P.clips=P.clips.filter(c=>c.t!='p'+target).map(c=>{const m=/^p(\d+)$/.exec(c.t);return m&&+m[1]>target?Object.assign(c,{t:'p'+(m[1]-1)}):c});if(P.pm){const q={};for(const k in P.pm){const m=/^p(\d+)$/.exec(k);if(!m)q[k]=P.pm[k];else if(+m[1]!=target)q['p'+(+m[1]-(+m[1]>target))]=P.pm[k]}P.pm=q}pat=Math.min(target,P.pats.length-1);render()}
function delPat(){const target=pat,name=pname(target),m=el('div','cr'),b=el('div','crb'),h=el('h3','','DELETE PATTERN'),msg=el('p','',P.pats.length<2?'GemDAW needs at least one pattern.':'Delete “'+name+'”?\nTap OK five times to permanently delete it.'),actions=el('div','crbtns');b.append(h,msg);if(P.pats.length<2){actions.append(el('button','','OK',()=>m.remove()))}else{const dots=el('div','crsteps');const marks=Array.from({length:5},()=>{const d=el('i');dots.append(d);return d});let taps=0;const update=()=>{msg.textContent='Delete “'+name+'”?\nTap OK five times to permanently delete.\nConfirmation '+taps+' of 5';marks.forEach((d,i)=>d.classList.toggle('on',i<taps))};update();const cancel=el('button','crcancel','Cancel',()=>m.remove()),ok=el('button','','OK',()=>{taps++;update();if(taps===5){m.remove();deletePatNow(target)}});actions.append(cancel,ok);b.append(dots)}b.append(actions);m.append(b);m.onclick=e=>{if(e.target===m)m.remove()};document.body.append(m)}
function pick(acc,fn,many){const f=$('file');f.accept=acc;f.multiple=!!many;f.onchange=async()=>{const list=[...f.files];f.value='';many?fn(list):fn(list[0])};f.click()}
async function decode(){ctx();for(const c of P.ch){if(c.data&&!bufs[c.id]){try{const raw=await(await fetch(c.data)).arrayBuffer();bufs[c.id]=await trimSampleBuffer(c,await ac.decodeAudioData(raw.slice(0)))}catch(e){}}}audPrep();for(const c of P.ch)if(c.type=='sf2'&&c.sf)await sfEnsure(c.sf.id);dirty=1;audPrep()}
async function convert(file){if(!window.Android)throw 0;const buf=new Uint8Array(await file.arrayBuffer()),N=3*262144;
for(let o=0;o<buf.length;o+=N){const part=buf.subarray(o,o+N);let s='';for(let i=0;i<part.length;i+=8192)s+=String.fromCharCode.apply(null,part.subarray(i,i+8192));if(!Android.put(btoa(s),o==0))throw 0}
if(!Android.decode())throw 0;try{return await(await fetch('decoded.wav')).blob()}finally{Android.clean()}}
const trimDecoded=async b=>{try{return(await SampleDSP.trimBuffer(b,ac)).buffer}catch(e){return b}};
const url=b=>new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b)});
async function load(file){ctx();let blob=file,b;try{b=await ac.decodeAudioData(await file.arrayBuffer());b=await trimDecoded(b)}catch(e){blob=await convert(file);b=await ac.decodeAudioData(await blob.arrayBuffer());b=await trimDecoded(b)}const id='a'+Date.now()+Math.random().toString(36).slice(2,6),data=await url(blob);bufs[id]=b;return{id,data,b}}
const base=n=>n.replace(/\.\w+$/,'');
function addDrums(){pick('*/*',async list=>{const bad=[];let last;for(const f of list){try{const a=await load(f);snap();P.ch.push(mk(base(f.name),'sample',{id:a.id,data:a.data}));last=P.ch.length-1}catch(e){bad.push(f.name)}}render();if(window.GemTrackManager&&GemTrackManager.refresh)GemTrackManager.refresh();if(bad.length)alert('No readable audio in: '+bad.join(', '));else if(list.length==1)chEdit(last)},true)}
async function addAudio(blob,name){try{const a=await load(blob);snap();const bars=Math.max(1,Math.round(a.b.duration/(sd()*16)));P.ch.push(mk(name,'audio',{id:a.id,data:a.data,bars}));P.clips.push({t:a.id,s:cue,l:bars*16});P.bars=Math.max(P.bars,Math.ceil((cue+bars*16)/16));song=true;render()}catch(e){alert('No readable audio in that file.')}}
const importLoop=f=>addAudio(f,base(f.name));
function delCh(i){stop();snap();const id=P.ch[i].id;P.pats=P.pats.map(p=>{const q={};for(const k in p)if(+k!=i)q[k-(+k>i)]=p[k];return q});P.clips=P.clips.filter(c=>c.t!=id);P.ch.splice(i,1)}
// ---- Audio clips: pitch shift + stretch to song tempo (processed buffers, cached) ----
const pbs={};let prepP=null,prepAgain=0,bz=null;
function busy(on){if(!bz){bz=el('div','','Processing audio…');bz.style.cssText='position:fixed;right:8px;bottom:8px;z-index:20;background:#ffb238;color:#12171c;padding:6px 10px;border-radius:6px;font-size:12px';bz.hidden=true;document.body.append(bz)}bz.hidden=!on}
const audKey=c=>{const b=c&&c.type=='audio'&&bufs[c.id];if(!b)return null;const st=c.stretch&&c.otempo>0?1:0,pit=c.pit||0;if(!st&&!pit)return null;return[c.id,c.s||0,c.e==null?'':c.e,c.bars,pit,st,st?P.bpm:0].join('|')};
// While a new version is processing, reuse the previous one; a stretch clip with none yet stays silent (null) rather than playing at a forced speed.
const pbad={};
const abuf=(ch,b)=>{const k=audKey(ch),q=k&&pbs[ch.id];if(q)return[q.b,0,q.b.duration];if(k&&ch.stretch&&ch.otempo>0&&!pbad[k])return null;return[b,...span(ch,b)]};
const auChans=(c,b)=>{const[s,e]=span(c,b),sr=b.sampleRate,i0=Math.floor(s*sr),i1=Math.max(i0+16,Math.min(b.length,Math.floor(e*sr))),o=[];for(let k=0;k<b.numberOfChannels;k++)o.push(b.getChannelData(k).subarray(i0,i1));return[o,sr,(i1-i0)/sr]};
function audPrep(){if(!ac)return Promise.resolve();if(prepP){prepAgain=1;return prepP}
  prepP=(async()=>{try{do{prepAgain=0;for(const c of[...P.ch]){const k=audKey(c);if(!k){delete pbs[c.id];continue}if(pbad[k]||pbs[c.id]&&pbs[c.id].key==k)continue;
    try{const b=bufs[c.id],[chs,sr,dur]=auChans(c,b);let S=1;if(c.stretch&&c.otempo>0)S=c.bars*16*sd()/dur;busy(1);
    const out=await Stretch.process(chs,sr,S,c.pit||0),nb=ac.createBuffer(out.length,out[0].length,sr);out.forEach((a,j)=>nb.copyToChannel(a,j));if(audKey(c)==k)pbs[c.id]={key:k,b:nb}}catch(e){pbad[k]=1;delete pbs[c.id]}}}while(prepAgain)}catch(e){}busy(0);prepP=null})();return prepP}
function auEdit(i){ctx();const c=P.ch[i],box=$('ed');if(!c||c.type!='audio')return;const b=bufs[c.id];if(!b){alert('Audio is still loading, try again in a moment.');return}
  const close=()=>{box.hidden=true;box.className='ed';render()},crop=()=>span(c,b),
  fit=()=>{const[s,e]=crop();if(c.otempo>0)c.bars=Math.max(1,Math.round((e-s)*c.otempo/240))},
  chg=()=>{dirty=1;audPrep();draw()},
  guess=async()=>{try{const[chs,sr]=auChans(c,b),r=await Stretch.detectBPM(chs,sr);if(!r){alert('Could not find a steady tempo in this clip. Type the original tempo yourself.');return false}c.otempo=r.bpm;c.bars=r.bars;return true}catch(e){alert('Native sample DSP is unavailable. Rebuild the app with sample_dsp.wasm.');return false}},
  num=(lab,val,mn,mx,st,fn)=>{const l=el('label'),n=el('span','',lab),inp=el('input');inp.type='number';inp.min=mn;inp.max=mx;inp.step=st;inp.value=val;inp.onchange=()=>{snap();fn(+inp.value);chg()};l.append(n,inp);box.append(l)};
  function draw(){const top=box.scrollTop,[s,e]=crop(),ratio=c.bars*16*sd()/(e-s);box.innerHTML='';box.className='ed sheet';box.hidden=false;
    box.append(el('h3','',c.name+' · Pitch & tempo'));
    sl(box,'Pitch',()=>c.pit||0,-12,12,.1,x=>(x>0?'+':'')+x.toFixed(1)+' st',v=>c.pit=Math.round(v*10)/10,f=>{if(f)chg()});
    bar(box,[['−1 st',()=>{snap();c.pit=Math.max(-12,Math.round(((c.pit||0)-1)*10)/10);chg()}],['+1 st',()=>{snap();c.pit=Math.min(12,Math.round(((c.pit||0)+1)*10)/10);chg()}],['Reset pitch',()=>{snap();c.pit=0;chg()}]]);
    bar(box,[[c.stretch?'Stretch to song tempo: ON':'Stretch to song tempo: OFF',async()=>{snap();c.stretch=!c.stretch;if(c.stretch&&!(c.otempo>0)&&!(await guess()))c.stretch=false;chg()},!!c.stretch]]);
    num('Original tempo (BPM)',c.otempo||'',30,300,.01,v=>{c.otempo=v>=30&&v<=300?v:0;if(c.otempo)fit()});
    bar(box,[['Guess tempo',async()=>{snap();if(await guess()){c.stretch=true;chg()} }],['÷ 2',()=>{if(c.otempo>0){snap();c.otempo=Math.round(c.otempo/2*100)/100;fit();chg()}}],['× 2',()=>{if(c.otempo>0){snap();c.otempo=Math.round(c.otempo*2*100)/100;fit();chg()}}]]);
    num('Loop length (bars)',c.bars,1,256,1,v=>{c.bars=Math.max(1,Math.min(256,Math.round(v)||1));if(c.stretch||c.otempo>0)c.otempo=Math.round(c.bars*240/(e-s)*100)/100});
    box.append(el('p','tiny','Clip '+(e-s).toFixed(2)+' s · '+c.bars+' bar'+(c.bars>1?'s':'')+' · song tempo '+P.bpm+' BPM'+(c.stretch&&c.otempo>0?' · stretch ×'+ratio.toFixed(3):'')+'. Press Play in the Song tab to hear it; the first play after a change prepares the audio.'));
    bar(box,[['Channel settings',()=>{close();chEdit(i)}],['Done',close,true]]);box.scrollTop=top}
  draw()}
const gear=i=>el('button','gear','⚙',()=>chEdit(i));
async function chEdit(i,again){
  ctx();if(!again)snap();
  const c=P.ch[i],box=$('ed');
  let b=null;
  try{b=await ensureBuf(i)}catch(e){}
  // synths: no waveform — still full mix + chorus
  const isSynth=!drum(c)&&c.type!='audio'&&c.type!='sample';
  let src;
  const quiet=()=>{try{src&&src.stop()}catch(e){}};
  const close=()=>{quiet();box.hidden=true;box.className='ed';render()};
  function draw(){
    const top=box.scrollTop;box.innerHTML='';box.className='ed';box.hidden=false;
    box.append(el('h3','',c.name+' · Channel'));
    volSliders(box,c);panSliders(box,c);
    [['Cutoff',c.cut,0,1,v=>{c.cut=v;mix()}],['Reverb send',c.rev,0,1,v=>{c.rev=v;mix()}]].forEach(([lab,val,a,bb,fn])=>{const l=el('label'),n=el('span','',lab+' · '+Math.round(val*100)+'%'),r=el('input');r.type='range';r.min=a;r.max=bb;r.step=.01;r.value=val;r.onpointerdown=snap;r.oninput=()=>{fn(+r.value);n.textContent=lab+' · '+Math.round(+r.value*100)+'%';dirty=1};l.append(n,r);box.append(l)});
    if(c.kit&&KIT[c.kit]&&KIT[c.kit].length>1){const l=el('label','','Sample variant'),m=el('select');m.replaceChildren(...KIT[c.kit].map(f=>new Option(f,f)));m.value=c.file;
      m.onchange=async e=>{quiet();snap();Object.assign(c,kitSound(c.kit,e.target.value));delete c.s;delete c.e;await ensureBuf(i);chEdit(i,true)};l.append(m);box.append(l)}
    if(b){
      const D=b.duration,[s,e]=span(c,b),cv=el('canvas');
      box.append(el('p','tiny','Crop — drag yellow handles. Works on kit, clap, imports & recordings.'));
      box.append(cv,el('p','','Start '+s.toFixed(3)+' s · End '+e.toFixed(3)+' s · Keeps '+(e-s).toFixed(3)+' s'));
      cv.width=800;cv.height=160;const x=cv.getContext('2d'),d=b.getChannelData(0),stp=d.length/800;
      const set=(a,z)=>{c.s=Math.max(0,Math.min(a,z-.005));c.e=Math.min(D,Math.max(z,c.s+.005));dirty=1};
      const paint=()=>{const[s,e]=span(c,b);x.clearRect(0,0,800,160);for(let p=0;p<800;p++){let m=0;for(let k=Math.floor(p*stp);k<Math.floor((p+1)*stp);k++)m=Math.max(m,Math.abs(d[k]||0));x.fillStyle='#4fd1c5';x.fillRect(p,80-m*70,1,m*140)}
        x.fillStyle='rgba(255,178,56,.25)';x.fillRect(0,0,s/D*800,160);x.fillRect(e/D*800,0,800-e/D*800,160);x.fillStyle='#ffb238';x.fillRect(s/D*800-2,0,4,160);x.fillRect(e/D*800-2,0,4,160)};
      paint();let drag=0;cv.onpointerdown=ev=>{const u=ev.offsetX/800*D,[s,e]=span(c,b);drag=Math.abs(u-s)<Math.abs(u-e)?1:2;cv.setPointerCapture(ev.pointerId)};
      cv.onpointermove=ev=>{if(!drag)return;const u=ev.offsetX/800*D,[s,e]=span(c,b);if(drag==1)set(u,e);else set(s,u);paint()};cv.onpointerup=()=>drag=0;
      [['Pitch (semitones)',c.pitch||0,-12,12,v=>{c.pitch=v}],['Loop bars (audio)',c.bars||1,1,64,v=>{c.bars=v|0}]].forEach(([lab,val,a,bb,fn])=>{const l=el('label'),n=el('span','',lab+' · '+(+val).toFixed(2)),r=el('input');r.type='range';r.min=a;r.max=bb;r.step=lab.indexOf('bars')>=0?1:.01;r.value=val;r.onpointerdown=snap;r.oninput=()=>{fn(+r.value);n.textContent=lab+' · '+(+r.value).toFixed(2);dirty=1};l.append(n,r);box.append(l)});
      bar(box,[['Play',()=>{quiet();ctx();if(c.type==='audio'||bufs[c.id])src=clip(G,i,ac.currentTime,2**((c.pitch||0)/12));else voiceVel(G,i,ac.currentTime,c.base||60,.4,.9)}],['Reverse',()=>{snap();c.rv=!c.rv;draw()}]]);
    } else if(c.type=='dx10'){
      box.append(el('p','tiny','GEMMIE DX10 — eight-voice FM. Open GEMMIE DX10 below for tone, ratio and envelopes.'));
    } else if(c.type=='x1987'){
      box.append(el('p','tiny','GEM-X1987: tap GEM-X1987 menu below to import .syx files and pick a voice.'));
    } else if(c.type=='m1'){
      box.append(el('p','tiny','Gemmie Slap M1: slap bass keyboard. No controls.'));
    } else if(isSynth){
      box.append(el('p','tiny','Synth channel — no waveform to crop. Use chorus below.'));
    } else {
      box.append(el('p','','No audio buffer yet. Import a sample or wait for the kit to load, then open gear again.'));
    }
    if(isSynth||c.fx){
      if(!c.fx)c.fx=Object.assign({},FXD);
      const f=c.fx;
      box.append(el('h3','','Chorus'));
      bar(box,[[f.on?'Chorus ON':'Chorus OFF',()=>{snap();f.on=!f.on;mix();draw()},f.on]]);
      bar(box,[['I',0],['II',1],['I+II',2]].map(([n,tt])=>[n,()=>{snap();f.type=tt;mix();draw()},f.type==tt]));
      bar(box,[['Stereo',()=>{snap();f.mono=false;mix();draw()},!f.mono],['Mono',()=>{snap();f.mono=true;mix();draw()},f.mono]]);
      [['Intensity','mix',0,1,.01],['Speed','speed',.5,2,.1],['Noise','noise',0,1,.01],['Output','out',-12,12,1]].forEach(([lab,k,a,bb,z])=>{const l=el('label'),n=el('span','',lab+' · '+f[k]),r=el('input');r.type='range';r.min=a;r.max=bb;r.step=z;r.value=f[k];r.onpointerdown=snap;r.oninput=()=>{f[k]=+r.value;n.textContent=lab+' · '+f[k];mix();dirty=1};l.append(n,r);box.append(l)});
    }
    bar(box,[c.type=='audio'?['Pitch / Stretch',()=>{close();auEdit(i)}]:[],c.type=='sf2'?['GEM SF PLAYER',()=>{close();sfEdit(i)}]:[],c.type=='dx10'?['GEMMIE DX10',()=>{close();dxEdit(i)}]:[],c.type=='3x'?['3x-Gem menu',()=>{close();xgEdit(i)},true]:[],c.type=='x1987'?['GEM-X1987 menu',()=>{close();x7Edit(i)},true]:[],['Reverb',()=>{close();rvEdit(i)}],['GemDelay',()=>{close();dlyEdit(i)}],['Gem Beat',()=>{close();gbEdit(i)}],['EQ',()=>{close();eqEdit(i)}],isSynth?['▶ Preview',()=>{ctx();[0,4,7].forEach(o=>voiceVel(G,i,ac.currentTime,(c.base||60)+o,.9,.8))}]:[],['Mute',()=>{snap();c.mute=!c.mute;mix();draw()},c.mute],['Delete channel',()=>{delCh(i);close()}],['Done',close,true]]);
    box.scrollTop=top;
  }
  draw();
}
function edit(i,again){chEdit(i,again)}
async function record(){if(rec){stop();return}try{ctx();const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});const m=new MediaRecorder(stream),parts=[];m.ondataavailable=e=>e.data.size&&parts.push(e.data);
m.onstop=()=>{stream.getTracks().forEach(t=>t.stop());if(parts.length)addAudio(new Blob(parts,{type:m.mimeType||'audio/webm'}),'Take '+(P.ch.filter(c=>c.type=='audio').length+1))};m.start();rec=m;song=true;start();render()}catch(e){alert('Recording needs microphone permission. Allow it in Android settings.')}}
async function save(name,blob){if(window.Android)Android.save(name,(await url(blob)).split(',')[1]);else{const a=el('a');a.href=URL.createObjectURL(blob);a.download=name;a.click()}}
