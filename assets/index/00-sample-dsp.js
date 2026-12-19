// GemDAW native sample-DSP bridge. Heavy PCM math lives in native/sample_dsp.c.
(function(root){
'use strict';
let E=null, loadError=null;
const ready=(async()=>{
  try{
    const response=await fetch('sample_dsp.wasm');
    if(!response.ok)throw new Error('Could not load sample_dsp.wasm ('+response.status+').');
    const bytes=await response.arrayBuffer();
    const module=await WebAssembly.compile(bytes);
    const imports={};
    for(const item of WebAssembly.Module.imports(module)){
      if(item.kind==='function'){
        if(!imports[item.module])imports[item.module]={};
        imports[item.module][item.name]=(...args)=>{
          if(item.name==='proc_exit')throw new Error('Sample DSP WASM exited: '+args[0]);
          return 0;
        };
      }
    }
    const instance=await WebAssembly.instantiate(module,imports);
    E=instance.exports;
    if(!E.memory||!E.alloc||!E.free||!E.time_stretch||!E.resample||!E.detect_bpm||!E.trim_bounds)
      throw new Error('sample_dsp.wasm is missing required exports.');
    return true;
  }catch(error){loadError=error;throw error;}
})();
ready.catch(()=>{});
function channelsCheck(chans){
  if(!Array.isArray(chans)||!chans.length||chans.length>8)throw new Error('Unsupported audio channel count.');
  const n=chans[0]&&chans[0].length;
  if(!n||!Number.isSafeInteger(n)||n*chans.length>0x1fffffff||!chans.every(a=>a&&a.length===n))throw new Error('Audio channels must be non-empty, equal length, and fit in WASM memory.');
  return n;
}
function alloc(bytes){const p=E.alloc(bytes);if(!p)throw new Error('Not enough memory for sample processing.');return p>>>0;}
function pack(chans,n){
  const nc=chans.length,ptr=alloc(n*nc*4),view=new Float32Array(E.memory.buffer,ptr,n*nc);
  for(let c=0;c<nc;c++)view.set(chans[c],c*n);
  return ptr;
}
function unpack(ptr,n,nc){
  const view=new Float32Array(E.memory.buffer,ptr,n*nc),out=[];
  for(let c=0;c<nc;c++)out.push(Float32Array.from(view.subarray(c*n,(c+1)*n)));
  return out;
}
async function timeStretch(chans,stretch){
  await ready;const n=channelsCheck(chans),nc=chans.length;
  if(!(stretch>0)||!Number.isFinite(stretch))throw new Error('Invalid stretch factor.');
  const outN=Math.max(1,Math.round(n*stretch));
  if(!Number.isSafeInteger(outN)||outN*nc>0x1fffffff)throw new Error('Processed sample is too large for the native DSP buffer.');
  let ip=0,op=0;
  try{
    ip=pack(chans,n);op=alloc(outN*nc*4);
    const got=E.time_stretch(ip,n,nc,stretch,op);
    if(got<1)throw new Error('Native time-stretch failed.');
    return unpack(op,got,nc);
  }finally{if(ip)E.free(ip);if(op)E.free(op);}
}
async function resample(chans,ratio){
  await ready;const n=channelsCheck(chans),nc=chans.length;
  if(!(ratio>0)||!Number.isFinite(ratio))throw new Error('Invalid resampling ratio.');
  const outN=Math.max(1,Math.floor(n/ratio));
  if(!Number.isSafeInteger(outN)||outN*nc>0x1fffffff)throw new Error('Resampled audio is too large for the native DSP buffer.');
  let ip=0,op=0;
  try{
    ip=pack(chans,n);op=alloc(outN*nc*4);
    const got=E.resample(ip,n,nc,ratio,op);
    if(got<1)throw new Error('Native resampling failed.');
    return unpack(op,got,nc);
  }finally{if(ip)E.free(ip);if(op)E.free(op);}
}
async function detectBPM(chans,sr){
  await ready;const n=channelsCheck(chans),nc=chans.length;
  let ip=0,rp=0;
  try{
    ip=pack(chans,n);rp=alloc(8);
    if(!E.detect_bpm(ip,n,nc,sr,rp))return null;
    const r=new Float32Array(E.memory.buffer,rp,2);
    return{bpm:r[0],bars:r[1]};
  }finally{if(ip)E.free(ip);if(rp)E.free(rp);}
}

async function trimBuffer(buffer,context){
  try{await ready}catch(error){return{buffer,start:0,end:buffer.duration}}
  if(!buffer||!context)throw new Error('A decoded buffer and audio context are required.');
  const n=buffer.length,nc=buffer.numberOfChannels,sr=buffer.sampleRate;
  if(!Number.isSafeInteger(n)||n<1||nc<1||nc>8||n*nc>0x1fffffff)return{buffer,start:0,end:buffer.duration};
  const chans=[];
  for(let c=0;c<nc;c++)chans.push(buffer.getChannelData(c));
  const ip=pack(chans,n);
  let rp=0;
  try{
    rp=alloc(8);
    if(!E.trim_bounds(ip,n,nc,sr,rp))return{buffer,start:0,end:buffer.duration};
    const bounds=new Int32Array(E.memory.buffer,rp,2);
    const first=bounds[0],last=bounds[1];
    if(first<0||last>n||last<=first)return{buffer,start:0,end:buffer.duration};
    if(first===0&&last===n)return{buffer,start:0,end:buffer.duration};
    const out=context.createBuffer(nc,last-first,sr);
    for(let c=0;c<nc;c++)out.copyToChannel(chans[c].subarray(first,last),c);
    return{buffer:out,start:first/sr,end:last/sr};
  }finally{E.free(ip);if(rp)E.free(rp);}
}

root.SampleDSP={ready,timeStretch,resample,detectBPM,trimBuffer,get loadError(){return loadError;}};
})(typeof window!=='undefined'?window:globalThis);
