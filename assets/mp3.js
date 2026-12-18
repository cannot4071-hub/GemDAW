// Looproom MP3 encoder (own implementation): MPEG-1 Layer III, constant bitrate, long blocks, joint (mid/side) stereo chosen per frame, or mono.
// The encoder is the adjoint of the standard decoder chain (polyphase synthesis, IMDCT, alias reduction), so the
// filterbank is built from the decoder's own definition. Quantisation/rate control is a simple noise-shaping loop
// without a psychoacoustic model. Huffman tables 1,2,3,5,6,7,8,9 are the ISO 11172-3 constants; they are
// validated (prefix-free, Kraft sum) at load and any table that fails is not used.
(function(root){
'use strict';
const PI=Math.PI,nap=()=>new Promise(r=>setTimeout(r,0));
// ISO 11172-3 synthesis window D[0..256] x 65536; the second half is its mirror with the block sign pattern.
const ENW=[0,-1,-1,-1,-1,-1,-1,-2,-2,-2,-2,-3,-3,-4,-4,-5,
-5,-6,-7,-7,-8,-9,-10,-11,-13,-14,-16,-17,-19,-21,-24,-26,
-29,-31,-35,-38,-41,-45,-49,-53,-58,-63,-68,-73,-79,-85,-91,-97,
-104,-111,-117,-125,-132,-139,-147,-154,-161,-169,-176,-183,-190,-196,-202,-208,
213,218,222,225,227,228,228,227,224,221,215,208,200,189,177,163,
146,127,106,83,57,29,-2,-36,-72,-111,-153,-197,-244,-294,-347,-401,
-459,-519,-581,-645,-711,-779,-848,-919,-991,-1064,-1137,-1210,-1283,-1356,-1428,-1498,
-1567,-1634,-1698,-1759,-1817,-1870,-1919,-1962,-2001,-2032,-2057,-2075,-2085,-2087,-2080,-2063,
2037,2000,1952,1893,1822,1739,1644,1535,1414,1280,1131,970,794,605,402,185,
-45,-288,-545,-814,-1095,-1388,-1692,-2006,-2330,-2663,-3004,-3351,-3705,-4063,-4425,-4788,
-5153,-5517,-5879,-6237,-6589,-6935,-7271,-7597,-7910,-8209,-8491,-8755,-8998,-9219,-9416,-9585,
-9727,-9838,-9916,-9959,-9966,-9935,-9863,-9750,-9592,-9389,-9139,-8840,-8492,-8092,-7640,-7134,
6574,5959,5288,4561,3776,2935,2037,1082,70,-998,-2122,-3300,-4533,-5818,-7154,-8540,
-9975,-11455,-12980,-14548,-16155,-17799,-19478,-21189,-22929,-24694,-26482,-28289,-30112,-31947,-33791,-35640,
-37489,-39336,-41176,-43006,-44821,-46617,-48390,-50137,-51853,-53534,-55178,-56778,-58333,-59838,-61289,-62684,
-64019,-65290,-66494,-67629,-68692,-69679,-70590,-71420,-72169,-72835,-73415,-73908,-74313,-74630,-74856,-74992,
75038];
const D=new Float64Array(512);
for(let i=0;i<=256;i++){const v=ENW[i]/65536;D[i]=v;if(i)D[512-i]=(i&63)?-v:v}
// CT[k*64+r] = cos((16+r)(2k+1)pi/64): matrixing of the polyphase synthesis
const CT=new Float64Array(32*64);for(let k=0;k<32;k++)for(let r=0;r<64;r++)CT[k*64+r]=Math.cos((16+r)*(2*k+1)*PI/64);
// MC[i*18+k]: sine window x IMDCT cosine / 18 (the decoder's unscaled IMDCT gives 18x)
const MC=new Float64Array(36*18);for(let i=0;i<36;i++)for(let k=0;k<18;k++)MC[i*18+k]=Math.sin(PI/36*(i+.5))*Math.cos(PI/72*(2*i+19)*(2*k+1))/18;
const AA=[-.6,-.535,-.33,-.185,-.095,-.041,-.0142,-.0037].map(c=>{const q=Math.sqrt(1+c*c);return[1/q,-c/q]});
const SFB={44100:[0,4,8,12,16,20,24,30,36,44,52,62,74,90,110,134,162,196,238,288,342,418,576],48000:[0,4,8,12,16,20,24,30,36,42,50,60,72,88,106,128,156,190,230,276,330,384,576],32000:[0,4,8,12,16,20,24,30,36,44,54,66,82,102,126,156,194,240,296,364,448,550,576]};
const SRI={44100:0,48000:1,32000:2},BRI=[32,40,48,56,64,80,96,112,128,160,192,224,256,320];
const SL=[[0,0],[0,1],[0,2],[0,3],[3,0],[1,1],[1,2],[1,3],[2,1],[2,2],[2,3],[3,1],[3,2],[3,3],[4,2],[4,3]];
// Huffman code tables (code value, code length without sign bits); index = x*dim+y
const HT={
1:{d:2,c:[1,1,1,0],l:[1,3,2,3]},
2:{d:3,c:[1,2,1,3,1,1,3,2,0],l:[1,3,6,3,3,5,5,5,6]},
3:{d:3,c:[3,2,1,1,1,1,3,2,0],l:[2,2,6,3,2,5,5,5,6]},
5:{d:4,c:[1,2,6,5,3,1,4,4,7,5,7,1,6,1,1,0],l:[1,3,6,7,3,3,6,7,6,6,7,8,7,6,7,8]},
6:{d:4,c:[7,3,5,1,6,2,3,2,5,4,4,1,3,3,2,0],l:[3,3,5,7,3,2,4,5,4,4,5,6,6,5,6,7]},
7:{d:6,c:[1,2,10,19,16,10,3,3,7,10,5,3,11,4,13,17,8,4,12,11,18,15,11,2,7,6,9,14,3,1,6,4,5,3,2,0],l:[1,3,6,8,8,9,3,4,6,7,7,8,6,5,7,8,8,9,7,7,8,9,9,9,7,7,8,9,9,10,8,8,9,10,10,10]},
8:{d:6,c:[3,4,6,18,12,5,5,1,2,16,9,3,7,3,5,14,7,3,19,17,15,13,10,4,13,5,8,11,5,1,12,4,4,1,1,0],l:[2,3,6,8,8,9,3,2,4,8,8,8,6,4,6,8,8,9,8,8,8,9,9,10,8,7,8,9,10,10,9,8,9,9,11,11]},
9:{d:6,c:[7,5,9,14,15,7,6,4,5,5,6,7,7,6,8,8,8,5,15,6,9,10,5,1,11,7,9,6,4,1,14,4,6,2,6,0],l:[3,3,5,6,8,9,3,3,4,5,6,8,4,4,5,6,7,8,6,5,6,7,7,8,7,6,7,7,8,9,8,7,8,8,9,9]}};
function okTable(t){const n=t.l.length;if(n!=t.d*t.d||t.c.length!=n)return false;let k=0;
for(let i=0;i<n;i++){if(t.c[i]<0||t.c[i]>=Math.pow(2,t.l[i]))return false;k+=Math.pow(2,-t.l[i])}if(k>1+1e-9)return false;
for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){const a=t.l[i],b=t.l[j],m=Math.min(a,b);if((t.c[i]>>(a-m))===(t.c[j]>>(b-m)))return false}return true}
const TS=Object.keys(HT).map(Number).filter(t=>okTable(HT[t])),NT=TS.length+1;   // slot 0 = table 0 (all zeros)
const IXMAX=Math.max(1,...TS.map(t=>HT[t].d-1)),R=Math.pow(IXMAX+.55,4/3),BETA=.6,PCS=[];for(let i=0;i<NT;i++)PCS.push(new Float64Array(289));

class BW{constructor(buf,bit){this.b=buf;this.p=bit||0}
put(v,n){while(n>0){const free=8-(this.p&7),take=n<free?n:free,bits=(v>>>(n-take))&((1<<take)-1),i=this.p>>3;if(i<this.b.length)this.b[i]|=bits<<(free-take);this.p+=take;n-=take}}}

// 32 subband samples for slot u: adjoint of the standard polyphase synthesis, divided by 32
const Y=new Float64Array(64);
function subbands(xp,u,out,o){const base=32*u;
for(let r=0;r<64;r++){const rr=r&31;let s=0;for(let m=r>>5;m<16;m+=2)s+=D[32*m+rr]*xp[base+32*m+rr];Y[r]=s}
for(let k=0;k<32;k++){let s=0;const q=k*64;for(let r=0;r<64;r++)s+=CT[q+r]*Y[r];out[o+k]=s/32}}
function granA(xp,g){const A=new Float32Array(576);for(let t=0;t<18;t++)subbands(xp,18*g+t,A,t*32);
for(let t=1;t<18;t+=2)for(let sb=1;sb<32;sb+=2)A[t*32+sb]=-A[t*32+sb];return A}   // frequency inversion
function mdct(A0,A1,xr){for(let sb=0;sb<32;sb++)for(let k=0;k<18;k++){let s=0;for(let i=0;i<18;i++)s+=MC[i*18+k]*A0[i*32+sb]+MC[(18+i)*18+k]*A1[i*32+sb];xr[sb*18+k]=s}
for(let sb=1;sb<32;sb++)for(let i=0;i<8;i++){const lo=18*sb-1-i,hi=18*sb+i,p=xr[lo],q=xr[hi];xr[lo]=AA[i][0]*p-AA[i][1]*q;xr[hi]=AA[i][1]*p+AA[i][0]*q}}

function newGran(){return{xr:new Float64Array(576),a:new Float64Array(576),ix:new Int32Array(576),mb:new Float64Array(22),des:new Float64Array(22),sf:new Int32Array(22),gg:210,sc:0,sl1:0,sl2:0,p2:0,hb:0,bp:0,r0:0,r1:0,t:[0,0,0],bits:0}}
function prep(g,sfb){const xr=g.xr,a=g.a;for(let i=0;i<576;i++)a[i]=Math.pow(Math.abs(xr[i]),.75);
for(let b=0;b<22;b++){let m=0;for(let i=sfb[b];i<sfb[b+1];i++){const v=Math.abs(xr[i]);if(v>m)m=v}g.mb[b]=m}}
// quantise with noise level e (quarter-octave steps): bands get steps ~ amplitude^BETA, coarser-or-equal to the format's limit
function quantize(g,sfb,e){const mb=g.mb,des=g.des,sf=g.sf,ix=g.ix,a=g.a,ge=Math.pow(2,e/4);let stepG=0;
for(let b=0;b<21;b++){const m=mb[b];if(m>0){const d=Math.max(ge*Math.pow(m,BETA),m/R);des[b]=d;if(d>stepG)stepG=d}else des[b]=0}
if(mb[21]>0)stepG=Math.max(stepG,mb[21]/R);
if(!(stepG>0)){ix.fill(0);sf.fill(0);g.gg=210;return}
let gg=Math.ceil(4*Math.log2(stepG)+210);if(gg<0)gg=0;if(gg>255)gg=255;g.gg=gg;const sg=Math.pow(2,(gg-210)/4);
for(let b=0;b<22;b++){let s=0;if(b<21&&des[b]>0){s=Math.floor(2*Math.log2(sg/des[b]));if(s<0)s=0;const mx=b<11?15:7;if(s>mx)s=mx}
const f=Math.pow(sg*Math.pow(2,-s/2),-.75);let nz=0;for(let i=sfb[b];i<sfb[b+1];i++){let v=Math.floor(a[i]*f+.4054);if(v>IXMAX)v=IXMAX;ix[i]=v;if(v)nz=1}sf[b]=nz?s:0}}
// choose big_values regions and tables; returns Huffman bits (incl. sign bits)
function plan(g,sfb){const ix=g.ix;let last=-1;for(let i=575;i>=0;i--)if(ix[i]){last=i;break}
const bp=last<0?0:(last>>1)+1;g.bp=bp;g.t=[0,0,0];g.r0=g.r1=0;if(!bp)return 0;
for(let q=0;q<NT;q++)PCS[q][0]=0;
for(let q=0;q<bp;q++){const x=ix[2*q],y=ix[2*q+1];PCS[0][q+1]=PCS[0][q]+(x|y?1e6:0);
for(let ti=1;ti<NT;ti++){const t=HT[TS[ti-1]],mv=t.d-1;PCS[ti][q+1]=PCS[ti][q]+(x>mv||y>mv?1e6:t.l[x*t.d+y]+(x?1:0)+(y?1:0))}}
const rc=(a,b)=>{if(a>=b)return 0;let m=1e12;for(let ti=0;ti<NT;ti++){const c=PCS[ti][b]-PCS[ti][a];if(c<m)m=c}return m};
let best=1e12,br0=0,br1=0;
for(let r0=0;r0<16;r0++){const b1=Math.min(bp,sfb[r0+1]>>1);for(let r1=0;r1<8&&r0+r1+2<=22;r1++){const b2=Math.min(bp,sfb[r0+r1+2]>>1),c=rc(0,b1)+rc(b1,b2)+rc(b2,bp);if(c<best){best=c;br0=r0;br1=r1}}}
g.r0=br0;g.r1=br1;const b1=Math.min(bp,sfb[br0+1]>>1),b2=Math.min(bp,sfb[br0+br1+2]>>1),rg=[[0,b1],[b1,b2],[b2,bp]];
for(let k=0;k<3;k++){const[a,b]=rg[k];if(a>=b)continue;let m=1e12,bt=0;for(let ti=0;ti<NT;ti++){const c=PCS[ti][b]-PCS[ti][a];if(c<m){m=c;bt=ti}}g.t[k]=bt?TS[bt-1]:0}
g.rg=rg;return best}
function part2(g){const sf=g.sf;let m1=0,m2=0;for(let b=0;b<11;b++)if(sf[b]>m1)m1=sf[b];for(let b=11;b<21;b++)if(sf[b]>m2)m2=sf[b];
const n1=m1?32-Math.clz32(m1):0,n2=m2?32-Math.clz32(m2):0;let bi=0,bc=1e9;
for(let i=0;i<16;i++){const a=SL[i][0],b=SL[i][1];if(a>=n1&&b>=n2&&11*a+10*b<bc){bc=11*a+10*b;bi=i}}
g.sc=bi;g.sl1=SL[bi][0];g.sl2=SL[bi][1];g.p2=bc}
function build(g,sfb,e){quantize(g,sfb,e);g.hb=plan(g,sfb);part2(g);g.bits=g.p2+g.hb;return g.bits}
// finest noise level whose bit count fits
function fit(g,sfb,allowed){prep(g,sfb);let lo=-240,hi=120;
while(hi-lo>1){const mid=(lo+hi)>>1;if(build(g,sfb,mid)<=allowed)hi=mid;else lo=mid}
build(g,sfb,hi);if(g.bits>allowed){build(g,sfb,200)}}
function writeGran(w,g){const sf=g.sf;for(let b=0;b<11;b++)w.put(sf[b],g.sl1);for(let b=11;b<21;b++)w.put(sf[b],g.sl2);
const ix=g.ix,xr=g.xr;for(let k=0;k<3;k++){const tb=g.t[k];if(!tb)continue;const t=HT[tb],d=t.d,a=g.rg[k][0],b=g.rg[k][1];
for(let q=a;q<b;q++){const x=ix[2*q],y=ix[2*q+1],i=x*d+y;w.put(t.c[i],t.l[i]);if(x)w.put(xr[2*q]<0?1:0,1);if(y)w.put(xr[2*q+1]<0?1:0,1)}}}

// chs: array of 1 or 2 Float32Arrays; returns Uint8Array (an .mp3 file). onp(frac) optional.
async function encode(chs,sr,kbps,onp){
const nc=chs.length,sfb=SFB[sr],sri=SRI[sr],bri=BRI.indexOf(kbps)+1;
if(!(nc==1||nc==2)||!sfb||!bri)throw new Error('MP3: unsupported settings');
const n=chs[0].length,PAD=1056;let G=Math.ceil((PAD+n)/576);if(G<2)G=2;if(G&1)G++;const U=18*G,frames=G/2;
const xp=chs.map(c=>{const a=new Float32Array(32*(U+19)+512);for(let i=0;i<n;i++){const v=c[i];a[PAD+i]=v-v===0?v:0}return a});
const cache=chs.map(()=>new Map),getA=(ch,g)=>{const m=cache[ch];if(!m.has(g)){m.set(g,granA(xp[ch],g));m.delete(g-2)}return m.get(g)};
const exact=144000*kbps/sr,base=Math.floor(exact),fstep=exact-base,side=nc==1?17:32,out=[];let acc=0,total=0;
const GC=[[newGran(),newGran()],[newGran(),newGran()]];
for(let f=0;f<frames;f++){
acc+=fstep;let pad=0;if(acc>=1-1e-9){acc-=1;pad=1}const bytes=base+pad,fb=new Uint8Array(bytes);
for(let gr=0;gr<2;gr++){const g=2*f+gr;for(let ch=0;ch<nc;ch++)mdct(getA(ch,g),getA(ch,g+1),GC[gr][ch].xr)}
let ms=0;if(nc==2){let eM=0,eS=0;for(let gr=0;gr<2;gr++){const L=GC[gr][0].xr,Rr=GC[gr][1].xr;for(let i=0;i<576;i++){const a=L[i]+Rr[i],b=L[i]-Rr[i];eM+=a*a;eS+=b*b}}
ms=eM>0&&eS<.4*eM?1:0;if(ms)for(let gr=0;gr<2;gr++){const L=GC[gr][0].xr,Rr=GC[gr][1].xr;for(let i=0;i<576;i++){const a=L[i],b=Rr[i];L[i]=(a+b)*Math.SQRT1_2;Rr[i]=(a-b)*Math.SQRT1_2}}}
let rem=(bytes-4-side)*8,left=2*nc;
for(let gr=0;gr<2;gr++)for(let ch=0;ch<nc;ch++){const q=GC[gr][ch],allowed=Math.min(4095,Math.floor(rem/left));fit(q,sfb,allowed);rem-=q.bits;left--}
fb[0]=0xFF;fb[1]=0xFB;fb[2]=(bri<<4)|(sri<<2)|(pad<<1);fb[3]=nc==1?0xC0:(0x40|(ms?0x20:0));
const w=new BW(fb,32);w.put(0,9);w.put(0,nc==1?5:3);for(let ch=0;ch<nc;ch++)w.put(0,4);
for(let gr=0;gr<2;gr++)for(let ch=0;ch<nc;ch++){const q=GC[gr][ch];w.put(q.bits,12);w.put(q.bp,9);w.put(q.gg,8);w.put(q.sc,4);w.put(0,1);
w.put(q.t[0],5);w.put(q.t[1],5);w.put(q.t[2],5);w.put(q.r0,4);w.put(q.r1,3);w.put(0,1);w.put(0,1);w.put(0,1)}
for(let gr=0;gr<2;gr++)for(let ch=0;ch<nc;ch++)writeGran(w,GC[gr][ch]);
out.push(fb);total+=bytes;
if(f%8==7){if(onp)onp((f+1)/frames);await nap()}}
const res=new Uint8Array(total);let o=0;out.forEach(a=>{res.set(a,o);o+=a.length});return res}
root.Mp3={encode,tables:TS,ixmax:IXMAX};
})(typeof self!=='undefined'?self:this);
