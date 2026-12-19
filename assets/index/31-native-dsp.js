/* RC73 native MIDI helper bridge. Musical editing maths is handled by the small C/WASM module. */
(()=>{
 let midiExports=null,midiPromise=null;
 async function loadMidi(){if(midiExports)return midiExports;if(!midiPromise)midiPromise=fetch('gem_midi_math.wasm').then(r=>{if(!r.ok)throw new Error('Could not load gem_midi_math.wasm');return r.arrayBuffer()}).then(b=>WebAssembly.instantiate(b,{})).then(x=>(midiExports=x.instance.exports));return midiPromise}
 const api={ready:loadMidi,quantize:(p,g,s)=>midiExports?midiExports.quantize(p,g,s):p+(Math.round(p/g)*g-p)*s,nearestScale:(n,r,m)=>midiExports?midiExports.nearest_scale(n,r,m):n,seed:s=>{if(midiExports)midiExports.seed(s>>>0)},random:()=>midiExports?midiExports.random01():Math.random(),jitter:a=>midiExports?midiExports.jitter(a):(Math.random()*2-1)*a,swing:(step,amount)=>midiExports?midiExports.swing(step,amount):(Math.floor(step)%2?Math.max(0,Math.min(100,amount))*.01:0)};
 window.GemNativeDSP=api;setTimeout(()=>api.ready().catch(()=>{}),500);
})();
