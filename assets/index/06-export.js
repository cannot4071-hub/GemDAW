// ---- Export: WAV / FLAC / MP3 / M4A (AAC) / OGG (Opus) ----
const nap=()=>new Promise(r=>setTimeout(r,0)),b64=u=>{let t='';for(let i=0;i<u.length;i+=8192)t+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(t)};
async function saveBytes(name,u,mime){if(window.Android&&Android.sPut){const N=3*262144;for(let o=0;o<u.length;o+=N){if(!Android.sPut(b64(u.subarray(o,o+N)),o==0))throw new Error('Could not write the file');await nap()}Android.saveFile(name,mime)}
else{const a=el('a');a.href=URL.createObjectURL(new Blob([u],{type:mime}));a.download=name;a.click()}}
async function renderSong(sr,mono){const d=sd(),pm=XO.what=='pat'&&P.pats[XO.pat]?XO.pat:-1;let last=0;
if(pm<0){P.clips.forEach(c=>last=Math.max(last,Math.ceil((c.s+c.l)/16)));if(!last)throw new Error('Add something to the Song tab first.')}
await decode();await audPrep();const keep=pat;if(pm>=0)pat=pm;let o,g,nst;
try{nst=pm>=0?steps(pm):last*16;const tail=P.ch.some(c=>c.type=='dx10')?6:2;o=new OfflineAudioContext(2,Math.ceil((nst*d+tail)*sr),sr);g=graph(o);try{await gemLoad(o)}catch(e){}routeMaster(g);try{await GemX.load(o)}catch(e){}
g.dxPre=dxPrecompute(nst,pm<0);
for(let k=0;k<nst;k++)sched2(g,k,k*d,pm<0)}finally{pat=keep}
const b=await o.startRendering();let L=b.getChannelData(0),R=b.getChannelData(1);
if(XO.cut){let e=L.length;while(e>0&&Math.abs(L[e-1])<1e-4&&Math.abs(R[e-1])<1e-4)e--;e=Math.min(L.length,Math.max(e+Math.round(sr*.01),sr>>4));L=L.slice(0,e);R=R.slice(0,e)}  // only the ending silence goes
if(!mono)return[L,R];const M=new Float32Array(L.length);for(let i=0;i<M.length;i++)M[i]=.5*(L[i]+R[i]);return[M]}
async function nativeEnc(f,chs,sr,kbps,info){const nc=chs.length,n=chs[0].length,B=32768;let first=true;
for(let p=0;p<n;p+=B){const m=Math.min(B,n-p),a=new Int16Array(m*nc);for(let c=0;c<nc;c++)for(let i=0;i<m;i++)a[i*nc+c]=Enc.q(chs[c][p+i],16,false);
if(!Android.ePut(b64(new Uint8Array(a.buffer)),first))throw new Error('Could not hand the audio to the encoder');first=false;if((p/B)%20==19){info('Sending audio '+Math.round(p/n*100)+'%');await nap()}}
info('Encoding '+XF[f].n+'…');await nap();if(!Android.encode(f,sr,nc,kbps))throw new Error('This phone could not encode '+XF[f].n+'.')}
const XF={wav:{n:'WAV',ext:'wav',mime:'audio/wav'},flac:{n:'FLAC',ext:'flac',mime:'audio/flac'},mp3:{n:'MP3',ext:'mp3',mime:'audio/mpeg'},m4a:{n:'M4A (AAC)',ext:'m4a',mime:'audio/mp4'},ogg:{n:'OGG (Opus)',ext:'ogg',mime:'audio/ogg'}};
const WD=[['8-bit','8'],['16-bit','16'],['24-bit','24'],['32-bit','32'],['32-bit float','32f'],['64-bit float','64f']];
let XO=Object.assign({fmt:'wav',sr:44100,depth:'16',kbps:192,mono:false,dither:true,cut:true,what:'song',pat:0},(()=>{try{return JSON.parse(localStorage.lrx||'{}')}catch(e){return{}}})());
function exportDlg(){stop();const box=$('ed'),nat=k=>{try{return!!(window.Android&&Android.canEnc&&Android.canEnc(k))}catch(e){return false}},fm=Object.keys(XF).filter(k=>(k!='m4a'&&k!='ogg')||nat(k));
if(!fm.includes(XO.fmt))XO.fmt='wav';const sv=()=>{try{localStorage.lrx=JSON.stringify(XO)}catch(e){}},close=()=>{box.hidden=true;box.className='ed';render()};let busyX=0;
function draw(){const f=XO.fmt,lossy=f=='mp3'||f=='m4a'||f=='ogg',dl=f=='wav'?WD:f=='flac'?WD.slice(0,3):[],srs=f=='ogg'?[48000]:lossy?[44100,48000]:[44100,48000,88200,96000],bl=f=='ogg'?[64,96,128,160,192,256]:[96,128,160,192,256,320];
box.className='ed';box.hidden=false;box.innerHTML='';if(!srs.includes(XO.sr))XO.sr=srs.includes(44100)?44100:srs[0];if(dl.length&&!dl.some(x=>x[1]==XO.depth))XO.depth='16';if(!bl.includes(XO.kbps))XO.kbps=128;
const sel=(lab,list,val,fn)=>{const l=el('label'),n=el('span','',lab),c=el('select');c.replaceChildren(...list.map(([t,v])=>new Option(t,v)));c.value=val;c.onchange=()=>{fn(c.value);sv();draw()};l.append(n,c);box.append(l)};
if(XO.what=='pat'&&!P.pats[XO.pat])XO.pat=0;box.append(el('h3','','Export · '+(XO.what=='pat'?'Pattern':'Song arrangement')));
bar(box,[['Song',()=>{XO.what='song';sv();draw()},XO.what!='pat'],['Pattern',()=>{XO.what='pat';sv();draw()},XO.what=='pat']]);
if(XO.what=='pat')sel('Pattern',P.pats.map((_,i)=>[pname(i),i]),XO.pat,v=>XO.pat=+v);
sel('Format',fm.map(k=>[XF[k].n,k]),f,v=>XO.fmt=v);sel('Sample rate',srs.map(r=>[r/1000+' kHz',r]),XO.sr,v=>XO.sr=+v);
if(dl.length)sel('Bit depth',dl,XO.depth,v=>XO.depth=v);if(lossy)sel('Bitrate',bl.map(r=>[r+' kbps',r]),XO.kbps,v=>XO.kbps=+v);
sel('Channels',[['Stereo',0],['Mono',1]],XO.mono?1:0,v=>XO.mono=!!+v);
bar(box,[[XO.cut?'Cut silence: ON':'Cut silence: OFF',()=>{XO.cut=!XO.cut;sv();draw()},XO.cut]]);
if(dl.length&&['8','16','24'].includes(XO.depth))bar(box,[[XO.dither?'Dither: ON':'Dither: OFF',()=>{XO.dither=!XO.dither;sv();draw()},XO.dither]]);
const msg=el('p','tiny','');const info=t=>msg.textContent=t;
const go=async()=>{if(busyX)return;busyX=1;try{info('Rendering…');await nap();const chs=await renderSong(XO.sr,XO.mono),name=(XO.what=='pat'?'pattern-'+String(pname(XO.pat)).replace(/[^A-Za-z0-9 _-]/g,'').trim()+'.':'song.')+XF[f].ext;
if(f=='wav'){const d=XO.depth;info('Encoding WAV…');await nap();await saveBytes(name,Enc.wav(chs,XO.sr,{bits:parseInt(d),float:d.endsWith('f')},XO.dither),XF[f].mime)}
else if(f=='flac')await saveBytes(name,await Enc.flac(chs,XO.sr,+XO.depth,XO.dither,x=>info('Encoding FLAC '+Math.round(x*100)+'%')),XF[f].mime);
else if(f=='mp3'){info('Encoding MP3…');await nap();await saveBytes(name,await Mp3.encode(chs,XO.sr,XO.kbps,x=>info('Encoding MP3 '+Math.round(x*100)+'%')),XF[f].mime)}
else{await nativeEnc(f,chs,XO.sr,XO.kbps,info);Android.saveFile(name,XF[f].mime)}
info('Done.')}catch(e){info('');alert((e&&e.message)||'Export failed.')}busyX=0};
bar(box,[['Export',go,true],['Close',close]]);box.append(msg)}
draw()}
async function loadKit(){ctx();for(const k of Object.keys(KALL))for(const f of KALL[k]){const id='kit:'+f;if(bufs[id])continue;try{const r=await fetch('samples/'+f+'.wav');bufs[id]=(await SampleDSP.trimBuffer(await ac.decodeAudioData(await r.arrayBuffer()),ac)).buffer}catch(e){}}}
