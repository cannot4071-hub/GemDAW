// GEM-X1987: a small six-operator FM keyboard written from scratch, with DX7 .syx import.
(function(g){
const SR=32000,TAB=Float32Array.from({length:4096},(_,i)=>Math.sin(i*Math.PI/2048));
// Per algorithm: carriers | modulator>target pairs | feedback source and destination
const ALG=`13|21 43 54 65|66;13|21 43 54 65|22;14|21 32 54 65|66;14|21 32 54 65|46;135|21 43 65|66;135|21 43 65|56;13|21 43 53 65|66;13|21 43 53 65|44;13|21 43 53 65|22;14|21 32 54 64|33;14|21 32 54 64|66;13|21 43 53 63|22;13|21 43 53 63|66;13|21 43 54 64|66;13|21 43 54 64|22;1|21 31 51 43 65|66;1|21 31 51 43 65|22;1|21 31 41 54 65|33;145|21 32 64 65|66;124|31 32 54 64|33;1245|31 32 64 65|33;1345|21 63 64 65|66;1245|32 64 65|66;12345|63 64 65|66;12345|64 65|66;124|32 54 64|66;124|32 54 64|33;136|21 43 54|55;1235|43 65|66;1236|43 54|55;12345|65|66;123456||66`.split(';').map(s=>{const[c,m,f]=s.split('|');return{car:[...c].map(n=>n-1),mod:m.split(' ').filter(x=>x).map(x=>[x[0]-1,x[1]-1]),fs:f[0]-1,fd:f[1]-1}});
const txt=a=>String.fromCharCode(...a).replace(/[^ -~]/g,' ').trim();
function packed(d){const ops=[];for(let i=0;i<6;i++){const o=d.subarray((5-i)*17,(5-i)*17+17);
  ops.push({r:[...o.subarray(0,4)],l:[...o.subarray(4,8)],bp:o[8],ld:o[9],rd:o[10],lc:o[11]&3,rc:o[11]>>2&3,rs:o[12]&7,det:o[12]>>3&15,ams:o[13]&3,kvs:o[13]>>2&7,ol:o[14],fix:o[15]&1,cr:o[15]>>1&31,fn:o[16]})}
  return{ops,alg:d[110]&31,fb:d[111]&7,ls:d[112],ld:d[113],pmd:d[114],amd:d[115],wave:d[116]>>1&7,pms:d[116]>>4&7,trp:d[117],oks:d[111]>>3&1,lks:d[116]&1,pr:[...d.subarray(102,106)],pl:[...d.subarray(106,110)],name:txt(d.subarray(118,128))}}
function single(d){const ops=[];for(let i=0;i<6;i++){const o=d.subarray((5-i)*21,(5-i)*21+21);
  ops.push({r:[...o.subarray(0,4)],l:[...o.subarray(4,8)],bp:o[8],ld:o[9],rd:o[10],lc:o[11],rc:o[12],rs:o[13],ams:o[14],kvs:o[15],ol:o[16],fix:o[17],cr:o[18],fn:o[19],det:o[20]})}
  return{ops,alg:d[134]&31,fb:d[135]&7,ls:d[137],ld:d[138],pmd:d[139],amd:d[140],wave:d[142],pms:d[143],trp:d[144],oks:d[136],lks:d[141],pr:[...d.subarray(126,130)],pl:[...d.subarray(130,134)],name:txt(d.subarray(145,155))}}
// Returns a list of voices from a 32-voice bank or a single-voice dump.
function parse(u){const out=[];
  if(u.length==4096)for(let v=0;v<32;v++)out.push(packed(u.subarray(v*128,v*128+128)));
  for(let i=0;i+6<u.length;i++){if(u[i]!=0xF0||u[i+1]!=0x43)continue;
    if(u[i+3]==9&&i+4102<=u.length)for(let v=0;v<32;v++)out.push(packed(u.subarray(i+6+v*128,i+134+v*128)));
    else if(u[i+3]==0&&i+161<=u.length)out.push(single(u.subarray(i+6,i+161)))}
  return out}
const LOW=[0,5,9,13,17,20,23,25,27,29,31,33,35,37,39,41,42,43,45,46],scl=v=>v<20?LOW[v|0]:28+Math.min(99,v),db=v=>(scl(v)-127)*.75;
const INIT=(()=>{const op=(ol,cr,r,l)=>({r,l,bp:39,ld:0,rd:0,lc:0,rc:0,rs:2,det:7,ams:0,kvs:3,ol,fix:0,cr,fn:0});
  const car=()=>op(99,1,[95,40,30,60],[99,85,0,0]),mod=(v,c)=>op(v,c,[95,55,30,60],[99,60,0,0]);
  return{name:'E.PIANO',alg:4,fb:5,ls:35,ld:0,pmd:0,amd:0,wave:4,pms:0,trp:24,ops:[car(),mod(72,1),car(),mod(60,1),car(),mod(58,14)]}})();

const PM=[0,.08,.17,.3,.49,.73,1.2,2.5],pst=l=>Math.sign(l-50)*((l-50)/50)**2*48;
function voice(p,n,v){const nn=n+(p.trp-24),pl=p.pl||[50,50,50,50];
  return{p,n,v,nn,t:0,held:1,peg:pst(pl[3]),pstage:0,f1:0,f2:0,out:new Float64Array(6),
  ops:p.ops.map(o=>{const dist=n-(o.bp+21),dep=dist<0?o.ld:o.rd,cur=dist<0?o.lc:o.rc,x=Math.min(1,Math.abs(dist)/48);
    return{o,ks:dep/99*48*(cur==1||cur==2?x*x:x)*(cur<2?-1:1),lv:db(o.l[3]),st:0,ph:p.oks===0?Math.random()*4096:0,a:0,step:0,inc:0}})}}
// Advances envelopes, pitch and LFO by one control block and returns the loudest carrier level in dB.
function control(q,B,sr,bend,lfo){const p=q.p,A=ALG[p.alg],dt=B/sr,pr=p.pr||[99,99,99,99],pl=p.pl||[50,50,50,50];
  if(!q.held)q.pstage=3;const pt=pst(pl[q.pstage]),ps=.5*2**(pr[q.pstage]*.12)*dt;
  q.peg=q.peg<pt?Math.min(pt,q.peg+ps):Math.max(pt,q.peg-ps);if(q.held&&q.pstage<2&&q.peg==pt)q.pstage++;
  const fade=Math.min(1,q.t/(.01+p.ld/99*3)),w=lfo*fade,semi=q.peg+bend+w*PM[p.pms]*p.pmd/99;let loud=-200;
  q.ops.forEach((s,i)=>{const o=s.o;if(!q.held)s.st=3;
    const tg=db(o.l[s.st]),rate=Math.min(99,o.r[s.st]+o.rs*Math.max(0,q.n-21)/8),sp=.3*2**(rate*.16)*dt;
    if(s.lv<tg){s.lv=Math.max(s.lv,-60);s.lv=Math.min(tg,s.lv+sp*4*Math.max(.1,-s.lv/96))}else s.lv=Math.max(tg,s.lv-sp);
    if(q.held&&s.st<2&&Math.abs(s.lv-tg)<.01)s.st++;
    const base=Math.min(0,db(o.ol)+s.ks)-o.kvs/7*(1-q.v)*40,d=base+s.lv-(1-w)/2*p.amd/99*[0,4,10,24][o.ams]*fade;
    s.step=((d<-90?0:10**(d/20))-s.a)/B;
    const hz=o.fix?10**((o.cr%4)+o.fn/100):440*2**((q.nn+semi-69)/12)*(o.cr||.5)*(1+o.fn/100)*2**((o.det-7)/1200);
    s.inc=hz*4096/sr;if(A.car.includes(i))loud=Math.max(loud,base+s.lv)});
  q.t+=dt;return loud}
if(typeof AudioWorkletProcessor!='undefined'){
registerProcessor('gem-x1987',class extends AudioWorkletProcessor{
  constructor(o){super();this.q=[];this.vs=[];this.o={cut:1,res:0,bend:0,mono:0,lfoR:.3,vib:0};this.vd=new Float32Array(32768);this.vw=0;this.vph=0;this.vdep=0;this.p=INIT;this.lt=0;this.sh=0;this.z1=0;this.z2=0;
    const take=d=>{if(d.kill)this.dead=1;if(d.p)this.p=d.p;if(d.o)Object.assign(this.o,d.o);if(d.notes){this.q.push(...d.notes);this.q.sort((a,b)=>a.t-b.t||(a.k=='on')-(b.k=='on'))}};
    take(o.processorOptions||{});this.port.onmessage=e=>take(e.data)}
  event(e){if(e.k=='on'){const p=this.p;if(this.o.mono)this.vs.forEach(v=>v.held=0);if(p.lks)this.lt=0;
      if(this.vs.length>=16){const i=this.vs.findIndex(v=>!v.held);this.vs.splice(Math.max(0,i),1)}this.vs.push(voice(p,e.n,e.v))}
    else{const v=this.vs.find(v=>v.held&&v.n==e.n);if(v)v.held=0}}
  process(_,outs){if(this.dead)return false;const O=outs[0],y=O[0],B=32,o=this.o;
    for(let at=0;at<y.length;at+=B){const now=(currentFrame+at)/sampleRate;while(this.q.length&&this.q[0].t<=now)this.event(this.q.shift());
      const p=this.p,c=this.lt*(.06+p.ls*.2),ph=c%1;if((c|0)!=this.cyc){this.cyc=c|0;this.sh=Math.random()*2-1}
      const lfo=[1-4*Math.abs(ph-.5),1-2*ph,2*ph-1,ph<.5?1:-1,Math.sin(2*Math.PI*ph),this.sh][p.wave]||0;this.lt+=B/sampleRate;
      for(let j=this.vs.length-1;j>=0;j--){const q=this.vs[j],A=ALG[q.p.alg],ops=q.ops,out=q.out,fbk=q.p.fb?Math.PI*2**(q.p.fb-6):0,norm=.3/Math.sqrt(A.car.length);
        const loud=control(q,B,sampleRate,o.bend,lfo);
        for(let k=at;k<at+B;k++){for(let i=5;i>=0;i--){const s=ops[i];let m=0;for(const[src,dst]of A.mod)if(dst==i)m+=out[src]*12.566;
            if(i==A.fd)m+=(q.f1+q.f2)/2*fbk;out[i]=TAB[(s.ph+m*651.9)&4095]*s.a;s.a+=s.step;s.ph=(s.ph+s.inc)%4096}
          q.f2=q.f1;q.f1=out[A.fs];let sum=0;for(const n of A.car)sum+=out[n];y[k]+=sum*norm}
        if(!q.held&&loud<-72)this.vs.splice(j,1)}}
    // Global low-pass, outside the FM voices. Fully open cutoff bypasses it.
    if(o.cut<.999){const g2=Math.tan(Math.PI*Math.min(.45*sampleRate,30*600**o.cut)/sampleRate),k=2-1.9*o.res,a=1/(1+g2*(g2+k));
      for(let i=0;i<y.length;i++){const v3=y[i]-this.z2,v1=a*this.z1+g2*a*v3,v2=this.z2+g2*v1;this.z1=2*v1-this.z1;this.z2=2*v2-this.z2;y[i]=v2}}
    // Vibrato add-on: runs on the finished sound (a modulated delay), so the .syx voice itself is never touched.
    {const L=this.vd,M=32767,dev=(o.vib||0)*(o.vib||0)*.0595,rate=.1*Math.pow(120,o.lfoR==null?.3:o.lfoR),Dt=Math.min(.18*sampleRate,dev/(2*Math.PI*rate)*sampleRate);
      for(let i=0;i<y.length;i++){L[this.vw&M]=y[i];this.vdep+=(Dt-this.vdep)*.002;
        if(this.vdep>.05||Dt>0){this.vph+=rate/sampleRate;if(this.vph>=1)this.vph-=1;const rp=this.vw-2-this.vdep*(1+Math.sin(6.283185307*this.vph)),i0=Math.floor(rp),f=rp-i0,
          a=L[(i0-1)&M],b=L[i0&M],c=L[(i0+1)&M],d=L[(i0+2)&M],c1=.5*(c-a),c2=a-2.5*b+2*c-.5*d,c3=.5*(d-a)+1.5*(b-c);y[i]=((c3*f+c2)*f+c1)*f+b}
        this.vw++}}
    for(let ch=1;ch<O.length;ch++)O[ch].set(y);return true}})}
const voiceOf=c=>(c.voices&&c.voices[c.voice|0])||INIT,optOf=c=>({cut:c.xcut==null?1:c.xcut,res:c.xres||0,mono:c.xmono?1:0,bend:0,lfoR:c.xlr==null?.3:c.xlr,vib:c.xvib||0});
const load=x=>x.gx||(x.gx=x.audioWorklet.addModule('gemx.js').then(()=>{x.gxok=1}));
// One processor per channel strip. During export the notes are handed over when it is created.
// Octave setting (-2..+2): every note is moved 12 semitones per step before it reaches the synth
const sh=(c,ev)=>{const k=12*(c.x7o|0);return k&&ev?ev.map(e=>Object.assign({},e,{n:Math.max(0,Math.min(127,e.n+k))})):ev};
function node(x,s,c,pre){if(!x.gxok){load(x);return null}
  if(!s.x7){s.x7=new AudioWorkletNode(x,'gem-x1987',{numberOfInputs:0,outputChannelCount:[2],processorOptions:{p:voiceOf(c),o:optOf(c),notes:sh(c,pre)}});s.x7.connect(s.f)}
  return s.x7}
const send=(n,c,notes)=>n.port.postMessage({p:voiceOf(c),o:optOf(c),notes:sh(c,notes)});
g.GemX={parse,load,node,send,voiceOf};
})(typeof window!='undefined'?window:globalThis);
