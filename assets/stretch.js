// Looproom DSP: pitch-preserving time-stretch (WSOLA), pitch shift (stretch + resample), tempo guessing.
(function(root){
const tick=()=>new Promise(r=>setTimeout(r,0));
// Stretch duration by factor S (S>1 = longer/slower) without changing pitch.
async function timeStretch(chans,S,sr){
  const n=chans[0].length,N=2048,H=N>>1,tol=Math.round(N/4),outLen=Math.max(1,Math.round(n*S)),nc=chans.length;
  const win=new Float32Array(N);for(let i=0;i<N;i++)win[i]=.5-.5*Math.cos(2*Math.PI*i/N);
  const D=4,dn=Math.floor(n/D),dec=new Float32Array(dn);
  for(let i=0;i<dn;i++){let s=0;for(let c=0;c<nc;c++){const a=chans[c];for(let k=0;k<D;k++)s+=a[i*D+k]}dec[i]=s/(nc*D)}
  const out=chans.map(()=>new Float32Array(outLen+N)),ws=new Float32Array(outLen+N),M=N/D;
  let prev=0,frames=Math.ceil(outLen/H)+1;
  for(let k=0;k<frames;k++){
    let c=0;
    if(k>0){
      const nom=Math.round(k*H/S),ref=(prev+H)/D|0,lo=Math.max(0,nom-tol),hi=Math.min(Math.max(0,n-N),nom+tol);
      c=Math.max(0,Math.min(nom,Math.max(0,n-N)));
      if(ref+M<dn&&hi>=lo){
        let best=-1e30;
        for(let p=lo;p<=hi;p+=D){const q=p/D|0;let dot=0,en=1e-9;
          for(let j=0;j<M;j+=2){const y=dec[q+j];dot+=dec[ref+j]*y;en+=y*y}
          const sc=dot/Math.sqrt(en);if(sc>best){best=sc;c=p}}
      }
    }
    const o=k*H;
    for(let ch=0;ch<nc;ch++){const a=chans[ch],b=out[ch];
      for(let i=0;i<N&&c+i<n;i++)b[o+i]+=a[c+i]*win[i]}
    for(let i=0;i<N;i++)ws[o+i]+=win[i];
    prev=c;
    if(k%200==199)await tick();
  }
  return out.map(b=>{const r=new Float32Array(outLen);for(let i=0;i<outLen;i++)r[i]=ws[i]>1e-3?b[i]/ws[i]:0;return r});
}
// Read the signal r times faster (pitch up by r, length / r). Cubic interpolation.
function resample(chans,r){
  return chans.map(a=>{const n=a.length,m=Math.max(1,Math.floor(n/r)),o=new Float32Array(m);
    for(let i=0;i<m;i++){const x=i*r,k=x|0,f=x-k,p0=a[k-1>=0?k-1:0],p1=a[k],p2=a[k+1<n?k+1:n-1],p3=a[k+2<n?k+2:n-1];
      o[i]=p1+.5*f*(p2-p0+f*(2*p0-5*p1+4*p2-p3+f*(3*(p1-p2)+p3-p0)))}
    return o})}
// S = duration factor, semi = pitch shift in semitones (duration unaffected by the pitch part).
async function process(chans,sr,S,semi){
  S=S||1;semi=semi||0;
  let x=chans;
  if(Math.abs(semi)>1e-4){const r=Math.pow(2,semi/12);x=await timeStretch(x,S*r,sr);return resample(x,r)}
  if(Math.abs(S-1)>1e-4)return timeStretch(x,S,sr);
  return x.map(a=>Float32Array.from(a));
}
// Tempo guess from onset-envelope autocorrelation. Returns {bpm,bars} or null.
function detectBPM(chans,sr){
  const n=chans[0].length,hop=512,win=1024,nf=Math.floor((n-win)/hop);
  if(nf<sr/hop*1.5)return null;
  const fps=sr/hop,env=new Float32Array(nf);
  for(let f=0;f<nf;f++){let e=0;const o=f*hop;for(let i=0;i<win;i+=2){let s=0;for(let c=0;c<chans.length;c++)s+=chans[c][o+i];s/=chans.length;e+=s*s}env[f]=Math.sqrt(e/(win/2))}
  const on=new Float32Array(nf);let m=0;
  for(let f=1;f<nf;f++){const d=env[f]-env[f-1];on[f]=d>0?d:0;m+=on[f]}
  m/=nf;let sd=0;for(let f=0;f<nf;f++){on[f]=Math.max(0,on[f]-m);sd+=on[f]}
  if(sd<1e-9)return null;
  const ac=L=>{const l=Math.floor(L),fr=L-l;let s=0;for(let i=0;i+l+1<nf;i++)s+=on[i]*(on[i+l]*(1-fr)+on[i+l+1]*fr);return s/(nf-l)};
  let best=0,bs=-1;
  for(let b=60;b<=200;b+=.25){const L=60*fps/b;
    const prior=Math.exp(-.5*Math.pow(Math.log2(b/120)/.9,2));
    const sc=(ac(L)+.5*ac(2*L)+.25*ac(4*L)+.3*ac(L/2))*prior;
    if(sc>bs){bs=sc;best=b}}
  let bpm=best;const dur=n/sr;
  // snap to a whole number of bars when that only moves the tempo by a few percent
  const bars=Math.max(1,Math.round(dur*bpm/240)),snapped=bars*240/dur;
  if(Math.abs(snapped/bpm-1)<.03)bpm=snapped;
  return{bpm:Math.round(bpm*100)/100,bars:Math.max(1,Math.round(dur*bpm/240))};
}
const API={timeStretch,resample,process,detectBPM};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else root.Stretch=API;
})(typeof self!=='undefined'?self:this);
