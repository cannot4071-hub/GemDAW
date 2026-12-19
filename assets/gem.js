// GemDSP worklet: runs one of the C plugins (native/gem.c -> WebAssembly) on an audio node.
//   unit 'chorus' = GEM60CHORUS, 'comp' = Gemmie Compressor, 'eq' = Gem Quantisizer, 'verb' = GemVerb
//   unit 'delay'  = GemDelay (native/gem_delay.c): tempo-synced stereo delay insert
//   unit 'dx10'   = GEMMIE DX10 (native/gem_dx10.c): eight-voice FM. Notes in, no audio input.
//   unit 'bass'   = GemBass (native/gem_bass.c): monophonic bass instrument. Notes in, no audio input.
// Messages: {set:[[index,value],...], apply:1, jump:1, notes:[{t,k:'on'|'off'|'all',n,v}]}
class GemFx extends AudioWorkletProcessor{
  constructor(o){super();const po=o.processorOptions||{};this.u=po.unit;this.ok=false;this.idle=0;this.tail=0;this.pk=0;this.q=[];this.monitor=false;this.compMakeup=0;this.monFrames=0;this.monPos=0;this.monIn=new Float32Array(128);this.monOut=new Float32Array(128);
    try{const e=new WebAssembly.Instance(po.mod instanceof WebAssembly.Module?po.mod:new WebAssembly.Module(po.wasm),{}).exports;e.init(sampleRate);
      this.e=e;this.L=new Float32Array(e.memory.buffer,e.l(),512);this.R=new Float32Array(e.memory.buffer,e.r(),512);this.ok=true}catch(x){}
    this.port.onmessage=m=>this.msg(m.data);if(po.notes)this.enq(po.notes);if(po.msg)this.msg(po.msg)}
  enq(a){if(!a||!a.length)return;for(let i=0;i<a.length;i++)this.q.push(a[i]);this.q.sort((x,y)=>x.t-y.t||((x.k=='off'?0:1)-(y.k=='off'?0:1)))}
  fire(ev){const e=this.e;if(!e||!ev)return;if(ev.k=='on')e.note_on(ev.n|0,+ev.v||0);else if(ev.k=='off')e.note_off(ev.n|0);else if(ev.k=='all')e.all_off()}
  msg(d){if(d&&d.kill){this.dead=true;return}if(!d)return;if(d.monitor!=null){this.monitor=!!d.monitor;if(!this.monitor)this.monFrames=0}if(!this.ok)return;const e=this.e;if(d.set)for(const[i,v]of d.set){e.set(i,v);if(this.u==='comp'&&i===4)this.compMakeup=v}
    if(this.u==='beat'){
      if(d.tt&&e.tbl_t){const n=Math.min(1025,d.tt.length);new Float32Array(e.memory.buffer,e.tbl_t(),n).set(d.tt.subarray?d.tt.subarray(0,n):d.tt.slice(0,n))}
      if(d.tv&&e.tbl_v){const n=Math.min(1025,d.tv.length);new Float32Array(e.memory.buffer,e.tbl_v(),n).set(d.tv.subarray?d.tv.subarray(0,n):d.tv.slice(0,n))}
      if(d.q&&e.queue)e.queue(d.q[0]?1:0,d.q[1]?1:0);
      if(d.sync&&e.sync){const bpm=d.sync.bpm>0?d.sync.bpm:120;e.set(10,bpm);e.sync((+d.sync.beat||0)+(currentTime-(+d.sync.t||0))*bpm/60)}
    }
    if(d.apply)e.apply();if(d.jump&&e.jump)e.jump();if(d.notes)this.enq(d.notes);
    if(this.u==='dx10'||this.u==='bass')return;
    // silence limit before a reverb/chorus stops running: reverb tail (decay + pre-delay) or chorus delay line
    if(this.u==='verb'&&d.set){let t=1.6,p=0;for(const[i,v]of d.set){if(i===0)t=v;if(i===2)p=v}this.tail=(t*1.3+p+.5)*sampleRate}
    else if(this.u==='delay'&&d.set){let t=.4,f=0;for(const[i,v]of d.set){if(i===5)t=v;if(i===3)f=v}const g=Math.min(.97,f*.97),n=g>.01?Math.min(60,Math.ceil(Math.log(1e-4)/Math.log(g))):1;this.tail=(Math.min(t*(n+1),40)+.5)*sampleRate}
    else if(this.u==='chorus')this.tail=.5*sampleRate;this.idle=0}
  process(ins,outs){if(this.dead)return false;const o=outs[0];if(!o||!o.length)return true;const n=o[0].length;
    if(this.u==='dx10'||this.u==='bass'){
      if(!this.ok){for(let c=0;c<o.length;c++)o[c].fill(0);return true}
      const t0=currentTime;let i=0;
      while(i<n){
        while(this.q.length&&Math.round((this.q[0].t-t0)*sampleRate)<=i)this.fire(this.q.shift());
        let end=n;if(this.q.length){const s=Math.round((this.q[0].t-t0)*sampleRate);if(s>i&&s<n)end=s}
        const m=end-i;if(m<1){i++;continue}
        this.e.process(m);o[0].set(this.L.subarray(0,m),i);if(o[1])o[1].set(this.R.subarray(0,m),i);i=end}
      return true}
    const i=ins[0],a=i&&i[0],b=i&&(i[1]||i[0]);
    if(!this.ok){for(let c=0;c<o.length;c++){const s=i&&(i[c]||i[0]);if(s)o[c].set(s);else o[c].fill(0)}return true}
    if(this.tail&&a){let pk=0;for(let k=0;k<n;k++)pk=Math.max(pk,Math.abs(a[k]),Math.abs(b[k]));
      if(pk<1e-6){this.idle+=n;if(this.idle>this.tail){for(let c=0;c<o.length;c++)o[c].fill(0);return true}}else this.idle=0}
    else if(this.tail&&!a){this.idle+=n;if(this.idle>this.tail){for(let c=0;c<o.length;c++)o[c].fill(0);return true}}
    if(a){this.L.set(a);this.R.set(b)}else{this.L.fill(0,0,n);this.R.fill(0,0,n)}
    let pin=null,parts=0;
    if(this.u==='comp'&&this.monitor){parts=Math.min(16,n);pin=new Float32Array(parts);for(let j=0;j<parts;j++){const lo=Math.floor(j*n/parts),hi=Math.max(lo+1,Math.floor((j+1)*n/parts));let pk=0;for(let k=lo;k<hi;k++)pk=Math.max(pk,Math.abs(this.L[k]),Math.abs(this.R[k]));pin[j]=pk}}
    this.e.process(n);
    if(pin){for(let j=0;j<parts;j++){const lo=Math.floor(j*n/parts),hi=Math.max(lo+1,Math.floor((j+1)*n/parts));let pk=0;for(let k=lo;k<hi;k++)pk=Math.max(pk,Math.abs(this.L[k]),Math.abs(this.R[k]));this.monIn[this.monPos]=pin[j];this.monOut[this.monPos]=pk;this.monPos=(this.monPos+1)&127}this.monFrames+=n;if(this.monFrames>=1024){this.monFrames=0;const vi=new Float32Array(128),vo=new Float32Array(128);for(let j=0;j<128;j++){const k=(this.monPos+j)&127;vi[j]=this.monIn[k];vo[j]=this.monOut[k]}let estimated=0,used=0;for(let j=0;j<128;j++)if(vi[j]>1e-4){estimated+=Math.max(0,20*Math.log10(vi[j]/Math.max(1e-5,vo[j]))+this.compMakeup);used++}estimated=used?estimated/used:0;this.port.postMessage({type:'meter',input:vi,output:vo,gr:this.e.gr?Math.max(0,-this.e.gr()):estimated})}}
    o[0].set(this.L.subarray(0,n));if(o[1])o[1].set(this.R.subarray(0,n));return true}}
registerProcessor('gem-fx',GemFx);
