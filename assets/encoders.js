// GemDAW encoders (pure JS): WAV (8/16/24/32-bit int, 32/64-bit float) and FLAC (8/16/24-bit).
(function(root){
const P2=[];for(let i=0;i<=40;i++)P2.push(Math.pow(2,i));
const tick=()=>new Promise(r=>setTimeout(r,0));
let nativeWav=null;
(async()=>{
  try{
    const r=await fetch('wav_encoder.wasm');
    if(!r.ok)return;
    const m=await WebAssembly.compile(await r.arrayBuffer());
    const i=await WebAssembly.instantiate(m,{});
    nativeWav=i.exports;
  }catch(e){}
})();
// float [-1,1] -> integer with optional TPDF dither
function q(x,bits,dither){const m=P2[bits-1];let v=x*m;if(dither)v+=Math.random()-Math.random();v=Math.round(v);return v>m-1?m-1:v<-m?-m:v}

// fmt: {bits:8|16|24|32, float:bool}. chs: array of Float32Array. Returns Uint8Array
function wav(chs,sr,fmt,dither){
  if(nativeWav&&nativeWav.alloc&&nativeWav.free&&nativeWav.wav_size&&nativeWav.wav_encode&&nativeWav.memory){
    const nc=chs.length,n=chs[0].length,bits=fmt.bits,floating=!!fmt.float;
    const size=nativeWav.wav_size(n,nc,bits,floating?1:0);
    if(size>0){
      const ip=nativeWav.alloc(n*nc*4),op=nativeWav.alloc(size);
      if(ip&&op){
        try{
          const interleaved=new Float32Array(nativeWav.memory.buffer,ip,n*nc);
          for(let i=0;i<n;i++)for(let c=0;c<nc;c++)interleaved[i*nc+c]=chs[c][i];
          const got=nativeWav.wav_encode(ip,n,nc,sr,bits,floating?1:0,dither?1:0,op);
          if(got>0)return Uint8Array.from(new Uint8Array(nativeWav.memory.buffer,op,got));
        }finally{nativeWav.free(ip);nativeWav.free(op)}
      }
    }
  }
  const nc=chs.length,n=chs[0].length,bits=fmt.bits,bps=bits/8,flt=!!fmt.float,dl=n*nc*bps,hl=flt?58:44,u=new Uint8Array(hl+dl),v=new DataView(u.buffer);
  const s=(p,t)=>{for(let i=0;i<t.length;i++)u[p+i]=t.charCodeAt(i)};
  s(0,'RIFF');v.setUint32(4,hl-8+dl,true);s(8,'WAVE');s(12,'fmt ');
  let p;
  if(flt){v.setUint32(16,18,true);v.setUint16(20,3,true);p=22}else{v.setUint32(16,16,true);v.setUint16(20,1,true);p=22}
  v.setUint16(p,nc,true);v.setUint32(p+2,sr,true);v.setUint32(p+6,sr*nc*bps,true);v.setUint16(p+10,nc*bps,true);v.setUint16(p+12,bits,true);
  if(flt){v.setUint16(p+14,0,true);s(p+16,'fact');v.setUint32(p+20,4,true);v.setUint32(p+24,n,true);p+=28}else p+=14;
  s(p,'data');v.setUint32(p+4,dl,true);let o=p+8;
  for(let i=0;i<n;i++)for(let c=0;c<nc;c++){const x=chs[c][i];
    if(flt){if(bits==32){v.setFloat32(o,x,true)}else v.setFloat64(o,x,true)}
    else if(bits==8)u[o]=q(x,8,dither)+128;
    else if(bits==16)v.setInt16(o,q(x,16,dither),true);
    else if(bits==24){const k=q(x,24,dither);u[o]=k&255;u[o+1]=(k>>8)&255;u[o+2]=(k>>16)&255}
    else v.setInt32(o,q(x,32,false),true);
    o+=bps}
  return u}

// ---- FLAC ----
class BW{constructor(){this.b=new Uint8Array(1<<20);this.p=0;this.acc=0;this.nb=0}
  grow(){const n=new Uint8Array(this.b.length*2);n.set(this.b);this.b=n}
  put(v,n){this.acc=this.acc*P2[n]+v;this.nb+=n;while(this.nb>=8){if(this.p+2>=this.b.length)this.grow();this.nb-=8;const d=P2[this.nb],y=Math.floor(this.acc/d);this.acc-=y*d;this.b[this.p++]=y}}
  unary(k){while(k>=24){this.put(0,24);k-=24}this.put(1,k+1)}
  align(){if(this.nb)this.put(0,8-this.nb)}}
const T8=new Uint8Array(256),T16=new Uint16Array(256);
for(let i=0;i<256;i++){let c=i;for(let k=0;k<8;k++)c=c&128?((c<<1)^7)&255:(c<<1)&255;T8[i]=c;
  let d=i<<8;for(let k=0;k<8;k++)d=d&32768?((d<<1)^0x8005)&65535:(d<<1)&65535;T16[i]=d}
const crc8=(b,s,e)=>{let c=0;for(let i=s;i<e;i++)c=T8[c^b[i]];return c},crc16=(b,s,e)=>{let c=0;for(let i=s;i<e;i++)c=((c<<8)&65535)^T16[(c>>8)^b[i]];return c};
const sg=(v,bps)=>v<0?v+P2[bps]:v;
// Encode one subframe: returns {bits,w(bw)} choosing constant / verbatim / fixed predictor (order 0-4) + partitioned Rice
function sub(x,len,bps){
  let same=true;for(let i=1;i<len;i++)if(x[i]!==x[0]){same=false;break}
  if(same)return{bits:8+bps,w:bw=>{bw.put(0,8);bw.put(sg(x[0],bps),bps)}};
  let bo=0,bs=Infinity;const maxo=Math.min(4,len-1);
  for(let o=0;o<=maxo;o++){let s=0;for(let i=4;i<len;i++){let r;switch(o){case 0:r=x[i];break;case 1:r=x[i]-x[i-1];break;case 2:r=x[i]-2*x[i-1]+x[i-2];break;case 3:r=x[i]-3*x[i-1]+3*x[i-2]-x[i-3];break;default:r=x[i]-4*x[i-1]+6*x[i-2]-4*x[i-3]+x[i-4]}s+=r<0?-r:r}if(s<bs){bs=s;bo=o}}
  const o=bo,nr=len-o,u=new Int32Array(nr);
  for(let i=o,j=0;i<len;i++,j++){let r;switch(o){case 0:r=x[i];break;case 1:r=x[i]-x[i-1];break;case 2:r=x[i]-2*x[i-1]+x[i-2];break;case 3:r=x[i]-3*x[i-1]+3*x[i-2]-x[i-3];break;default:r=x[i]-4*x[i-1]+6*x[i-2]-4*x[i-3]+x[i-4]}u[j]=r<0?-2*r-1:2*r}
  let best=null;
  for(let po=0;po<=6;po++){const NP=1<<po;if(len%NP)break;const ps=len/NP;if(ps<=o)break;let tot=6+4+NP*4,ks=[],idx=0;
    for(let p=0;p<NP;p++){const cnt=p==0?ps-o:ps;let sum=0;for(let j=0;j<cnt;j++)sum+=u[idx+j];idx+=cnt;let k=0;while(k<14&&cnt*P2[k+1]<=sum)k++;ks.push(k);tot+=cnt*(k+1)+Math.floor(sum/P2[k])}
    if(!best||tot<best.tot)best={tot,po,ks}}
  const vb=8+len*bps,fb=8+o*bps+best.tot;
  if(vb<=fb)return{bits:vb,w:bw=>{bw.put(1<<1,8);for(let i=0;i<len;i++)bw.put(sg(x[i],bps),bps)}};
  return{bits:fb,w:bw=>{bw.put(((8+o)<<1),8);for(let i=0;i<o;i++)bw.put(sg(x[i],bps),bps);bw.put(0,2);bw.put(best.po,4);
    const NP=1<<best.po,ps=len/NP;let idx=0;
    for(let p=0;p<NP;p++){const k=best.ks[p],cnt=p==0?ps-o:ps;bw.put(k,4);for(let j=0;j<cnt;j++){const uu=u[idx++];bw.unary(Math.floor(uu/P2[k]));if(k)bw.put(uu%P2[k],k)}}}}}
function utf8(bw,v){if(v<128){bw.put(v,8);return}let n=v<2048?2:v<65536?3:v<2097152?4:v<67108864?5:6;const lead=[0,0,0xC0,0xE0,0xF0,0xF8,0xFC][n];bw.put(lead|Math.floor(v/P2[6*(n-1)]),8);for(let i=n-2;i>=0;i--)bw.put(128|(Math.floor(v/P2[6*i])&63),8)}
// chs: Float32Arrays (1 or 2 channels). bits 8|16|24. onp(frac) optional progress callback.
async function flac(chs,sr,bits,dither,onp){
  const nc=chs.length,n=chs[0].length,BS=4096,ints=chs.map(a=>{const o=new Int32Array(n);for(let i=0;i<n;i++)o[i]=q(a[i],bits,dither);return o});
  const bw=new BW();bw.put(0x664C6143,32);bw.put(1,1);bw.put(0,7);bw.put(34,24);
  const bsz=Math.max(16,Math.min(BS,n));bw.put(bsz,16);bw.put(bsz,16);bw.put(0,24);bw.put(0,24);bw.put(sr,20);bw.put(nc-1,3);bw.put(bits-1,5);
  bw.put(Math.floor(n/P2[32]),4);bw.put(n%P2[32],32);for(let i=0;i<4;i++)bw.put(0,32);
  for(let s=0,fi=0;s<n;s+=BS,fi++){
    const len=Math.min(BS,n-s),st=bw.p,X=ints.map(a=>a.subarray(s,s+len));
    let mode=nc-1,subs;
    if(nc==2){const L=X[0],R=X[1],M=new Int32Array(len),S=new Int32Array(len);for(let i=0;i<len;i++){S[i]=L[i]-R[i];M[i]=(L[i]+R[i])>>1}
      const a=sub(L,len,bits),b=sub(R,len,bits),m=sub(M,len,bits),d=sub(S,len,bits+1),c=[a.bits+b.bits,a.bits+d.bits,d.bits+b.bits,m.bits+d.bits],bi=c.indexOf(Math.min(...c));
      if(bi==0){mode=1;subs=[a,b]}else if(bi==1){mode=8;subs=[a,d]}else if(bi==2){mode=9;subs=[d,b]}else{mode=10;subs=[m,d]}}
    else subs=[sub(X[0],len,bits)];
    bw.put(0xFFF8,16);bw.put(len==BS?12:7,4);bw.put(0,4);bw.put(mode,4);bw.put(0,3);bw.put(0,1);utf8(bw,fi);if(len!=BS)bw.put(len-1,16);
    bw.put(crc8(bw.b,st,bw.p),8);
    subs.forEach(x=>x.w(bw));bw.align();bw.put(crc16(bw.b,st,bw.p),16);
    if(fi%40==39){if(onp)onp(s/n);await tick()}}
  return bw.b.slice(0,bw.p)}
const API={wav,flac,q};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else root.Enc=API;
})(typeof self!=='undefined'?self:this);
