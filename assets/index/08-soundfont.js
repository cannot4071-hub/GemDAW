const SFS={},SFP={};
function sfParse(ab){
 const dv=new DataView(ab),u8=new Uint8Array(ab),tag=o=>String.fromCharCode(u8[o],u8[o+1],u8[o+2],u8[o+3]),str=(o,l)=>{let s='';for(let k=0;k<l&&u8[o+k];k++)s+=String.fromCharCode(u8[o+k]);return s};
 if(ab.byteLength<12||tag(0)!='RIFF'||tag(8)!='sfbk')throw new Error('not an SF2');
 const ch={};let smpl=null,name='';
 const walk=(o,end)=>{while(o+8<=end){const t=tag(o),sz=dv.getUint32(o+4,true),d=o+8;if(t=='LIST'){const lt=tag(d);if(lt=='pdta'||lt=='sdta'||lt=='INFO')walk(d+4,Math.min(end,d+sz))}else if(t=='smpl')smpl=[d,sz];else if(t=='INAM')name=str(d,sz);else ch[t]=[d,sz];o=d+sz+(sz&1)}};
 walk(12,Math.min(ab.byteLength,8+dv.getUint32(4,true)));
 if(!smpl)throw new Error('no sample data');
 const rec=(t,n,fn)=>{const c=ch[t];if(!c)throw new Error('missing '+t);const o=[];for(let p=c[0];p+n<=c[0]+c[1];p+=n)o.push(fn(p));return o},gen=o=>({op:dv.getUint16(o,true),v:dv.getInt16(o+2,true),lo:u8[o+2],hi:u8[o+3]}),u32=o=>dv.getUint32(o,true);
 const sf={name,
  ph:rec('phdr',38,o=>({name:str(o,20),num:dv.getUint16(o+20,true),bank:dv.getUint16(o+22,true),bag:dv.getUint16(o+24,true)})),
  pb:rec('pbag',4,o=>({g:dv.getUint16(o,true)})),pg:rec('pgen',4,gen),
  ins:rec('inst',22,o=>({name:str(o,20),bag:dv.getUint16(o+20,true)})),ib:rec('ibag',4,o=>({g:dv.getUint16(o,true)})),ig:rec('igen',4,gen),
  sh:rec('shdr',46,o=>({name:str(o,20),s:u32(o+20),e:u32(o+24),ls:u32(o+28),le:u32(o+32),rate:u32(o+36),root:u8[o+40],corr:dv.getInt8(o+41)})),
  zc:{},bufs:{}};
 const n=smpl[1]>>1;sf.pcm=smpl[0]%2==0?new Int16Array(ab,smpl[0],n):new Int16Array(ab.slice(smpl[0],smpl[0]+n*2));
 sf.presets=sf.ph.slice(0,-1).map((p,pi)=>({name:p.name,bank:p.bank,num:p.num,pi})).sort((a,b)=>a.bank-b.bank||a.num-b.num);
 if(!sf.presets.length)throw new Error('no presets');
 return sf}
function sfResolve(sf,pi){
 const zs=(bags,gens,b0,b1)=>{const o=[];for(let b=b0;b<b1;b++){const m={};for(let k=bags[b].g;k<bags[b+1].g;k++)m[gens[k].op]=gens[k];o.push(m)}return o};
 const pz=zs(sf.pb,sf.pg,sf.ph[pi].bag,sf.ph[pi+1].bag),out=[];let pgl=null;
 pz.forEach((z,k)=>{if(!z[41]){if(k==0)pgl=z;return}
  const Pz=Object.assign({},pgl||{},z),ii=z[41].v&0xffff;if(ii>=sf.ins.length-1)return;
  const iz=zs(sf.ib,sf.ig,sf.ins[ii].bag,sf.ins[ii+1].bag);let igl=null;
  iz.forEach((y,j)=>{if(!y[53]){if(j==0)igl=y;return}
   const I=Object.assign({},igl||{},y),rg=op=>{const a=I[op],b=Pz[op];return[Math.max(a?a.lo:0,b?b.lo:0),Math.min(a?a.hi:127,b?b.hi:127)]},kr=rg(43),vr=rg(44);if(kr[0]>kr[1]||vr[0]>vr[1])return;
   const iv=(op,d)=>I[op]?I[op].v:d,add=(op,d)=>iv(op,d)+(Pz[op]?Pz[op].v:0),smp=I[53].v&0xffff;if(smp>=sf.sh.length-1)return;
   out.push({kr,vr,smp,root:I[58]&&I[58].v>=0?I[58].v:null,tune:add(51,0)*100+add(52,0),scale:iv(56,100),mode:iv(54,0)&3,att:Math.max(0,add(48,0)),pan:Math.max(-500,Math.min(500,add(17,0))),fc:add(8,13500),q:add(9,0),
    so:iv(0,0)+iv(4,0)*32768,eo:iv(1,0)+iv(12,0)*32768,lso:iv(2,0)+iv(45,0)*32768,leo:iv(3,0)+iv(50,0)*32768,
    v:{del:add(33,-12000),att:add(34,-12000),hold:add(35,-12000),dec:add(36,-12000),sus:Math.max(0,add(37,0)),rel:add(38,-12000)}})})});
 return out}
// exact bank/patch if the font has it, otherwise the nearest preset (same bank first)
function sfFind(sf,bank,patch){const L=sf.presets;let p=L.find(x=>x.bank==bank&&x.num==patch);if(p)return p;
 const sb=L.filter(x=>x.bank==bank);if(sb.length)return sb.find(x=>x.num>=patch)||sb[sb.length-1];return L.find(x=>x.bank==0&&x.num==0)||L[0]}
function sfZones(sf,bank,patch){const p=sfFind(sf,bank,patch),k=p.bank+':'+p.num;return sf.zc[k]||(sf.zc[k]=sfResolve(sf,p.pi))}
function sfBuf(sf,z){const sh=sf.sh[z.smp],key=z.smp+':'+z.so+':'+z.eo+':'+z.lso+':'+z.leo;if(sf.bufs[key]!==undefined)return sf.bufs[key];let r=null;
 try{const s=sh.s+z.so,e=sh.e+z.eo,n=e-s;if(n>1&&s>=0&&e<=sf.pcm.length){const f=new Float32Array(n);for(let k=0;k<n;k++)f[k]=sf.pcm[s+k]/32768;
  const rate=Math.max(3000,sh.rate||44100),buf=new AudioBuffer({length:n,sampleRate:rate,numberOfChannels:1});buf.copyToChannel(f,0);
  r={buf,sh,ls:Math.max(0,(sh.ls+z.lso-s)/rate),le:Math.min(n/rate,(sh.le+z.leo-s)/rate)}}}catch(x){}
 return sf.bufs[key]=r}
// One note: every matching zone becomes a looping/one-shot voice with its own envelope. Returns {stop(time)}.
function sfStart(g,i,t,m,vel){const c=P.ch[i],f=c&&c.sf,sf=f&&SFS[f.id];if(!sf){if(f)sfEnsure(f.id);return null}
 const x=g.x,st=strip(g,i),vv=Math.max(0,Math.min(1,vel)),v127=Math.max(1,Math.min(127,Math.round(vv*127))),
  zs=sfZones(sf,f.bank|0,f.patch|0).filter(z=>m>=z.kr[0]&&m<=z.kr[1]&&v127>=z.vr[0]&&v127<=z.vr[1]),vs=[];
 for(const z of zs){const b=sfBuf(sf,z);if(!b)continue;
  const src=x.createBufferSource(),ge=x.createGain(),root=z.root!=null?z.root:(b.sh.root==255?60:b.sh.root),nodes=[src,ge];
  src.buffer=b.buf;src.playbackRate.value=Math.pow(2,((m-root)*z.scale+z.tune+b.sh.corr)/1200);
  if(z.mode==1||z.mode==3){src.loop=true;src.loopStart=b.ls;src.loopEnd=b.le}
  let last=src;const hz=8.176*Math.pow(2,z.fc/1200);
  if(hz<19000){const lp=x.createBiquadFilter();lp.type='lowpass';lp.frequency.value=Math.max(60,hz);lp.Q.value=Math.min(20,Math.max(0,z.q/10));last.connect(lp);last=lp;nodes.push(lp)}
  last.connect(ge);last=ge;
  if(z.pan){const pn=x.createStereoPanner();pn.pan.value=z.pan/500;ge.connect(pn);last=pn;nodes.push(pn)}
  last.connect(st.f);
  let lfo=null;if(f.mod>0){lfo=x.createOscillator();const lg=x.createGain();lfo.frequency.value=5.5;lg.gain.value=f.mod*60;lfo.connect(lg);lg.connect(src.detune);lfo.start(t);nodes.push(lfo,lg)}
  const E=z.v,del=Math.pow(2,E.del/1200),att=f.a>0?f.a:Math.max(.002,Math.pow(2,E.att/1200)),hold=Math.pow(2,E.hold/1200),susDb=Math.min(100,E.sus/10),
   peak=Math.pow(vv,1.3)*Math.pow(10,-z.att/200)*.9,rel=f.r>0?f.r:Math.max(.005,Math.pow(2,E.rel/1200));
  let decT,susG;if(f.d>0){decT=f.d;susG=susDb>1?Math.pow(10,-susDb/20):.001}else{decT=Math.pow(2,E.dec/1200)*susDb/100;susG=Math.pow(10,-susDb/20)}
  const t1=t+(del>.002?Math.min(del,5):0),t2=t1+att,t3=t2+(hold>.002?Math.min(hold,20):0),gp=ge.gain;
  gp.setValueAtTime(0,t);if(t1>t)gp.setValueAtTime(0,t1);gp.linearRampToValueAtTime(peak,t2);gp.setValueAtTime(peak,t3);
  if(decT>.003&&susG<.999)gp.exponentialRampToValueAtTime(Math.max(1e-4,peak*susG),t3+Math.min(decT,60));
  src.start(t);let done=0;
  src.onended=()=>{nodes.forEach(n=>{try{n.disconnect()}catch(e){}})};
  vs.push({stop(te){if(done)return;done=1;te=Math.max(te,t+.005);if(gp.cancelAndHoldAtTime)gp.cancelAndHoldAtTime(te);else gp.cancelScheduledValues(te);
    gp.setTargetAtTime(0,te,rel/4.6);const end=te+rel*1.4+.05;try{src.stop(end);if(lfo)lfo.stop(end)}catch(e){}}})}
 return{stop(te){vs.forEach(v=>v.stop(te))},n:vs.length}}
function sfPrev(i){ctx();const c=P.ch[i],v=sfStart(G,i,ac.currentTime,c.base||60,.85);if(v)v.stop(ac.currentTime+.6)}
function sfSave(id,ab){return new Promise(res=>{try{const t=db.transaction('s','readwrite');t.objectStore('s').put(ab,'sf:'+id);t.oncomplete=()=>res(1);t.onerror=()=>res(0)}catch(e){res(0)}})}
function sfEnsure(id){if(SFS[id])return Promise.resolve(SFS[id]);if(SFP[id])return SFP[id];if(!db)return Promise.resolve(null);
 return SFP[id]=new Promise(res=>{const g=db.transaction('s').objectStore('s').get('sf:'+id);g.onsuccess=()=>{try{if(g.result)SFS[id]=sfParse(g.result)}catch(e){}delete SFP[id];res(SFS[id]||null);if(tab=='Notes'||!$('ed').hidden)render()};g.onerror=()=>{delete SFP[id];res(null)}})}
// import a .sf2 as a new playable channel, or swap the font of channel i
function sfImport(i){pick('*/*',async file=>{if(!file)return;let ab,sf;
 try{ab=await file.arrayBuffer();sf=sfParse(ab)}catch(e){return alert('That file is not a readable SoundFont (.sf2).')}
 const id='sf'+Date.now().toString(36);SFS[id]=sf;const saved=await sfSave(id,ab),p0=sfFind(sf,0,0),nm=file.name.replace(/\.sf2$/i,'');
 snap();if(i==null){P.ch.push(mk(nm.slice(0,18)||'SF2','sf2',{base:60,vol:.7,sf:{id,file:nm,bank:p0.bank,patch:p0.num,a:0,d:0,r:0,mod:0}}));i=P.ch.length-1;sel=i}
 else P.ch[i].sf=Object.assign({a:0,d:0,r:0,mod:0},P.ch[i].sf,{id,file:nm,bank:p0.bank,patch:p0.num});
 dirty=1;render();if(window.GemTrackManager&&GemTrackManager.refresh)GemTrackManager.refresh();sfEdit(i);if(!saved)alert('The SoundFont is loaded for this session, but this device would not store it. Import it again next time.')})}
const sfTM={a:[.002,5],d:[.02,10],r:[.01,10]},sfT2N=(k,s)=>{if(!(s>0))return 0;const[a,b]=sfTM[k];return Math.max(.03,Math.min(1,Math.log(s/a)/Math.log(b/a)))},sfN2T=(k,n)=>{if(n<.02)return 0;const[a,b]=sfTM[k];return a*Math.pow(b/a,n)},
 sfTf=s=>s<=0?'Auto':s<1?Math.round(s*1000)+' ms':s.toFixed(2)+' s';
function sfFader(par,lab,get,set,fmt,done){const w=el('div','sff'),tr=el('div','sfft'),cap=el('div','sfc'),val=el('div','sfv'),b=el('b','',lab);tr.append(el('i'),cap);
 const draw=()=>{const n=get();cap.style.bottom=(n*100)+'%';val.textContent=fmt(n)},mv=e=>{const r=tr.getBoundingClientRect();set(Math.max(0,Math.min(1,1-(e.clientY-r.top)/r.height)));draw()};
 tr.onpointerdown=e=>{snap();tr.setPointerCapture(e.pointerId);tr._d=1;mv(e)};tr.onpointermove=e=>{if(tr._d)mv(e)};tr.onpointerup=tr.onpointercancel=()=>{if(tr._d){tr._d=0;dirty=1;done&&done()}};
 w.append(tr,b,val);par.append(w);draw()}
function sfKnob(par,lab,get,set,fmt,def,done){const NS='http://www.w3.org/2000/svg',w=el('div','sfk'),sv=document.createElementNS(NS,'svg'),mkp=()=>{const p=document.createElementNS(NS,'path');p.setAttribute('fill','none');p.setAttribute('stroke-width','4');p.setAttribute('stroke-linecap','round');return p},
 tk=mkp(),vp=mkp(),bd=document.createElementNS(NS,'circle'),pl=document.createElementNS(NS,'line'),val=el('div','sfv'),b=el('b','',lab);
 sv.setAttribute('viewBox','0 0 64 64');tk.setAttribute('stroke','#3a4858');vp.setAttribute('stroke','#ffb238');bd.setAttribute('cx',32);bd.setAttribute('cy',32);bd.setAttribute('r',20);bd.setAttribute('fill','#0e1318');bd.setAttribute('stroke','#2c3948');bd.setAttribute('stroke-width','2');
 pl.setAttribute('stroke','#e8edf2');pl.setAttribute('stroke-width','3');pl.setAttribute('stroke-linecap','round');sv.append(tk,vp,bd,pl);
 const pt=(n,r)=>{const a=(-135+270*n-90)*Math.PI/180;return[32+r*Math.cos(a),32+r*Math.sin(a)]},arc=(n0,n1)=>{const[x0,y0]=pt(n0,27),[x1,y1]=pt(n1,27);return'M'+x0+' '+y0+'A27 27 0 '+((n1-n0)*270>180?1:0)+' 1 '+x1+' '+y1};
 const draw=()=>{const n=Math.max(0,Math.min(1,get()));tk.setAttribute('d',arc(0,1));vp.setAttribute('d',n>.001?arc(0,n):'');const[x1,y1]=pt(n,5),[x2,y2]=pt(n,17);pl.setAttribute('x1',x1);pl.setAttribute('y1',y1);pl.setAttribute('x2',x2);pl.setAttribute('y2',y2);val.textContent=fmt(n)};
 let y0,n0;sv.onpointerdown=e=>{snap();y0=e.clientY;n0=get();sv.setPointerCapture(e.pointerId)};sv.onpointermove=e=>{if(y0==null)return;set(Math.max(0,Math.min(1,n0+(y0-e.clientY)/160)));draw()};
 sv.onpointerup=sv.onpointercancel=()=>{if(y0!=null){y0=null;dirty=1;done&&done()}};sv.ondblclick=()=>{snap();set(def);draw();dirty=1;done&&done()};
 w.append(sv,b,val);par.append(w);draw()}
function sfEdit(i){ctx();const c=P.ch[i],box=$('ed');if(!c||c.type!='sf2')return;if(!c.sf)c.sf={id:'',file:'',bank:0,patch:0,a:0,d:0,r:0,mod:0};const f=c.sf,sf=SFS[f.id];
 box.className='ed sfw';box.hidden=false;box.innerHTML='';
 const close=()=>{box.hidden=true;box.className='ed';render()},top=el('div','sft'),pat=el('div','sfp');
 top.append(el('button','','📂',()=>sfImport(i)),el('div','sfname',f.file||'No SoundFont loaded'),el('button','','✎',()=>{const n=prompt('Channel name',c.name);if(n){snap();c.name=n;dirty=1;sfEdit(i)}}),el('button','xx','✕',close));box.append(top);
 const pl=el('label','','PATCH'),bl=el('label','','BANK'),pi=el('input'),bi=el('input'),nv=el('div','sfnm'),nl=el('label','','NAME');pi.type=bi.type='number';pi.min=bi.min=0;pi.max=127;bi.max=128;
 const show=()=>{pi.value=f.patch|0;bi.value=f.bank|0;const p=sf&&sfFind(sf,f.bank|0,f.patch|0);nv.textContent=p?p.name:(f.id?'Loading…':'—')},
  chosen=(b,p)=>{if(!sf)return;snap();const q=sfFind(sf,b,p);f.bank=q.bank;f.patch=q.num;dirty=1;show();sfPrev(i)},
  stepP=d=>{if(!sf)return;const L=sf.presets,k=L.findIndex(x=>x.bank==(f.bank|0)&&x.num==(f.patch|0)),q=L[Math.max(0,Math.min(L.length-1,(k<0?0:k)+d))];chosen(q.bank,q.num)};
 pi.onchange=bi.onchange=()=>chosen(+bi.value|0,+pi.value|0);
 pl.append(el('button','',' ◀',()=>stepP(-1)),pi,el('button','','▶',()=>stepP(1)));bl.append(bi);nl.append(nv);pat.append(pl,bl,nl);box.append(pat);show();
 if(f.id&&!sf){box.append(el('p','tiny','This SoundFont is not stored on this device. Tap the folder to import it again.'));sfEnsure(f.id).then(s=>{if(s&&!$('ed').hidden&&$('ed').className=='ed sfw')sfEdit(i)})}
 const grid=el('div','sfg'),en=el('div','sfbox'),mi=el('div','sfbox'),er=el('div','sfrow'),mr=el('div','sfrow'),prv=()=>sfPrev(i);
 en.append(el('h4','','Envelope'));mi.append(el('h4','','Misc'));
 sfFader(er,'A',()=>sfT2N('a',f.a),n=>f.a=sfN2T('a',n),n=>sfTf(sfN2T('a',n)),prv);
 sfFader(er,'D',()=>sfT2N('d',f.d),n=>f.d=sfN2T('d',n),n=>sfTf(sfN2T('d',n)),prv);
 sfFader(er,'R',()=>sfT2N('r',f.r),n=>f.r=sfN2T('r',n),n=>sfTf(sfN2T('r',n)),prv);
 sfKnob(mr,'CUT',()=>c.cut==null?1:c.cut,n=>{c.cut=n;mix()},n=>{const h=80*Math.pow(600,n);return h<1000?Math.round(h)+' Hz':(h/1000).toFixed(1)+' kHz'},1,prv);
 sfKnob(mr,'MOD',()=>f.mod||0,n=>f.mod=n,n=>Math.round(n*100)+'%',0,prv);
 en.append(er);mi.append(mr);grid.append(en,mi);box.append(grid,el('div','sfbrand','GEM SF PLAYER'))}

