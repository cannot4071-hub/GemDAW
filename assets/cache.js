// Render cache (rc44). Each (pattern, channel) is rendered once, offline and DRY (before the mixer strip),
// then played back as one buffer instead of building oscillators/filters for every note.
// The mixer (volume, pan, EQ, compressor, reverb, chorus) stays live because the buffer feeds the normal strip.
// Cold renders use compact 24-bit PCM from the native codec; the JS deflate path remains the fallback.
// Nothing here is saved with a project; it is rebuilt after loading. A miss always falls back to live synthesis.
const CA=new Map(),CQ=[],CHOT=24e6,CALL=96e6;let cUse=0,cBusy=0,RC=null;
const rcReady=(async()=>{try{const r=await fetch('render_cache.wasm');if(!r.ok)return null;const m=await WebAssembly.compile(await r.arrayBuffer());RC=(await WebAssembly.instantiate(m,{})).exports;return RC}catch(e){return null}})();
// channel fields that only affect the mixer strip, not the rendered note audio
const CX=new Set(['vol','pan','mute','solo','rev','rvb','eq','eqOff','cmp','dly','fx','gain','panAmt','cut','name','data']);
const cacheable=c=>!!c&&!['audio','dx10','x1987','m1'].includes(c.type)&&!(c.type=='sf2'&&!(c.sf&&SFS[c.sf.id]));
const ckey=(p,i)=>i+'|'+JSON.stringify(P.ch[i],(k,v)=>CX.has(k)?undefined:v)+'|'+JSON.stringify((P.pats[p]||{})[i]||[])+'|'+steps(p)+'|'+sd().toFixed(5)+'|'+P.swing+'|'+ac.sampleRate;
const zip=async f=>{const n=f.length,u=new Uint8Array(f.buffer,f.byteOffset,n*4),s=new Uint8Array(n*4);for(let b=0;b<4;b++)for(let k=0;k<n;k++)s[b*n+k]=u[k*4+b];
  return new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())};
const unzip=async(z,n)=>{const s=new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()),u=new Uint8Array(n*4);
  for(let b=0;b<4;b++)for(let k=0;k<n;k++)u[k*4+b]=s[b*n+k];return new Float32Array(u.buffer)};
const RC_BLOCK=2048;
function cacheEncode(a,b,n){
  if(!RC)return null;
  const input=new Float32Array(RC.memory.buffer,RC.input(),RC_BLOCK*2),packed=new Uint8Array(RC.memory.buffer,RC.packed(),RC_BLOCK*6);
  let peak=0;
  for(let at=0;at<n;at+=RC_BLOCK){const count=Math.min(RC_BLOCK,n-at);for(let j=0;j<count;j++){input[j*2]=a[at+j];input[j*2+1]=b[at+j]}peak=Math.max(peak,RC.measure(count))}
  if(!(peak>=0))return null;
  const scale=peak/8388607,z=new Uint8Array(n*6);
  for(let at=0;at<n;at+=RC_BLOCK){const count=Math.min(RC_BLOCK,n-at);for(let j=0;j<count;j++){input[j*2]=a[at+j];input[j*2+1]=b[at+j]}const bytes=RC.encode(count,scale);if(bytes!==count*6)return null;z.set(packed.subarray(0,bytes),at*6)}
  return{z,scale};
}
function cacheDecode(e){
  const b=ac.createBuffer(2,e.n,ac.sampleRate),input=new Uint8Array(RC.memory.buffer,RC.packed(),RC_BLOCK*6),output=new Float32Array(RC.memory.buffer,RC.output(),RC_BLOCK*2);
  for(let at=0;at<e.n;at+=RC_BLOCK){const count=Math.min(RC_BLOCK,e.n-at),bytes=count*6;input.set(e.z.subarray(at*6,at*6+bytes));if(RC.decode(count,e.scale)!==count)throw new Error('Native render-cache decode failed');const l=new Float32Array(count),r=new Float32Array(count);for(let j=0;j<count;j++){l[j]=output[j*2];r[j]=output[j*2+1]}b.copyToChannel(l,0,at);b.copyToChannel(r,1,at)}
  return b;
}
// Returns the hot AudioBuffer for this pattern+channel, or null (not ready: queue it, caller plays live this pass)
function cacheGet(p,i){const k=ckey(p,i);let e=CA.get(k);if(!e){CA.set(k,e={st:0,k});CQ.push({k,p,i});cacheRun()}e.u=++cUse;
  if(e.st!=2||e.empty)return null;if(e.b)return e.b;
  if(!e.up){e.up=1;const load=e.pc?rcReady.then(()=>{if(!RC)throw new Error('Native render-cache codec unavailable');return cacheDecode(e)}):Promise.all(e.z.map(z=>unzip(z,e.n))).then(ch=>{const b=ac.createBuffer(2,e.n,ac.sampleRate);ch.forEach((a,j)=>b.copyToChannel(a,j));return b});
    load.then(b=>{e.b=b;cacheTrim()}).catch(()=>{CA.delete(e.k)}).finally(()=>e.up=0)}
  return null}
async function cacheJob(j){const e=CA.get(j.k);if(!e)return;e.st=1;
  try{const{p,i}=j;if(ckey(p,i)!==j.k){CA.delete(j.k);return}
    const L=steps(p),d=sd(),sr=ac.sampleRate,o=new OfflineAudioContext(2,Math.ceil((L*d+3)*sr),sr),dry=o.createGain(),g={x:o,n:G.n,s:[],out:o.destination};
    dry.connect(o.destination);g.s[i]={f:dry};
    (P.pats[p][i]||[]).forEach(n=>voiceVel(g,i,n[0]*d+(n[0]%2?d*P.swing/100:0),n[1],(n[2]||1)*d,n[3]));
    const r=await o.startRendering(),a=r.getChannelData(0),b=r.getChannelData(1);let n=r.length;
    while(n>0&&Math.abs(a[n-1])<1e-5&&Math.abs(b[n-1])<1e-5)n--;                       // drop the silent tail
    if(!n){e.empty=1;e.st=2;return}
    n=Math.min(r.length,n+64);e.n=n;
    await rcReady;
    const compact=cacheEncode(a,b,n);
    if(compact){e.pc=1;e.z=compact.z;e.scale=compact.scale;e.st=2;cacheTrim();return}
    const h=ac.createBuffer(2,n,sr);h.copyToChannel(a.subarray(0,n),0);h.copyToChannel(b.subarray(0,n),1);e.b=h;e.st=2;
    if(typeof CompressionStream!='undefined')e.z=await Promise.all([zip(h.getChannelData(0)),zip(h.getChannelData(1))]);
    cacheTrim()}catch(x){e.st=3}}                                                       // st 3 = cannot cache, always live
function cacheTrim(){let hot=0,all=0;const L=[...CA.values()],size=e=>e.pc?e.z.byteLength:e.z?e.z[0].length+e.z[1].length:0,used=e=>size(e)+(e.b?e.n*8:(!e.z&&!e.pc?e.n*8:0));
  L.forEach(e=>{if(e.b)hot+=e.n*8;if(e.st==2&&!e.empty)all+=used(e)});L.sort((x,y)=>x.u-y.u);
  for(const e of L){if(hot<=CHOT)break;if(e.b&&e.z&&e.st==2){e.b=null;hot-=e.n*8}}      // cold: keep only the compressed copy
  for(const e of L){if(all<=CALL)break;if(e.st==2&&!e.empty){all-=used(e);CA.delete(e.k)}}}
function cacheRun(){if(cBusy||!CQ.length)return;cBusy=1;cacheJob(CQ.shift()).finally(()=>{cBusy=0;setTimeout(cacheRun,timer?80:0)})}
function cacheWarm(){if(!ac||!G)return;P.pats.forEach((pt,p)=>P.ch.forEach((c,i)=>{if((pt[i]||[]).length&&cacheable(c))cacheGet(p,i)}))}
setInterval(()=>{if(ac&&G&&!timer)cacheWarm()},1500);
