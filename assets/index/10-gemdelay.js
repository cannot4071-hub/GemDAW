// GemDelay editor (engine: native/gem_delay.c -> gemdelay.wasm, routing in 01-core.js).
// One SVG panel: INPUT (pan, vol) | FEEDBACK (mode, vol, cut) | TIME (time, offset) | DRY (vol).
// Knobs: drag up/down, double-tap resets. TIME snaps to quarter-beat steps of the project tempo, OFS nudges it +-1/4 beat.
const GDNS='http://www.w3.org/2000/svg';
const gdEl=(t,a,kids)=>{const e=document.createElementNS(GDNS,t);for(const k in a||{})e.setAttribute(k,a[k]);(kids||[]).forEach(c=>e.append(c));return e};
const gdDb=g=>g<.001?'-inf dB':(20*Math.log10(g)).toFixed(1)+' dB';
const gdBeat=s=>{const w=Math.floor(s/4),r=s%4;return(w?w:'')+(w&&r?' ':'')+(r?['','1/4','1/2','3/4'][r]:'')+' beat'+(s>4?'s':'')};
const gdHz=n=>{const h=n>=.98?20000:dlyHz(n);return h<1000?Math.round(h)+' Hz':(h/1000).toFixed(1)+' kHz'};
// knob table: key, centre x/y, radius, caption, kind (uni | bi | step), formatter
const GDK=[
 {k:'pan',x:38,y:80,r:26,t:'PAN',kind:'bi',fmt:f=>f.pan===0?'Centre':Math.abs(Math.round(f.pan*100))+'% '+(f.pan<0?'left':'right')},
 {k:'vol',x:143,y:80,r:26,t:'VOL',kind:'uni',fmt:f=>'Input '+gdDb(f.vol*1.25)},
 {k:'fb',x:348,y:80,r:26,t:'VOL',kind:'uni',fmt:f=>'Feedback '+Math.round(f.fb*100)+'%'},
 {k:'cut',x:443,y:80,r:26,t:'CUT',kind:'uni',fmt:f=>'Feedback cut '+gdHz(f.cut)},
 {k:'time',x:540,y:80,r:28,t:'TIME',kind:'step',fmt:f=>'Time '+gdBeat(f.time)},
 {k:'ofs',x:645,y:80,r:26,t:'OFS',kind:'bi',fmt:f=>{const ms=Math.round(f.ofs*.25*60000/Math.max(20,P.bpm||120));return'Offset '+(ms>0?'+':'')+ms+' ms'}},
 {k:'dry',x:748,y:80,r:26,t:'VOL',kind:'uni',fmt:f=>'Dry '+gdDb(f.dry*1.25)}];
const GDM=['NORMAL','INVERT','P.PONG'];

function dlyEdit(i){
 ctx();const c=P.ch[i],f=dlyOf(c),box=$('ed');
 const close=()=>{box.hidden=true;box.className='ed';mix();render()},again=()=>{mix();dirty=1};
 box.className='ed fx-full';box.hidden=false;box.innerHTML='';
 box.append(el('h3','','GemDelay · '+c.name));
 if(!ac.wg)box.append(el('p','tiny','The audio engine is still loading, or this WebView has no AudioWorklet.'));
 const info=el('p','tiny'),sumTxt=()=>{const ms=Math.round(dlySec(f)*1000);return(f.on?'ON':'OFF — tap the button below to hear it')+'  ·  delay '+ms+' ms ('+gdBeat(f.time)+(f.ofs?' '+(f.ofs>0?'+':'')+Math.round(f.ofs*.25*60000/Math.max(20,P.bpm||120))+' ms':'')+' at '+P.bpm+' BPM)'};
 info.textContent=sumTxt();
 const wrap=el('div','gd'),svg=gdEl('svg',{viewBox:'0 0 802 205',preserveAspectRatio:'xMidYMid meet'});
 const defs=gdEl('defs',{},[
  gdEl('linearGradient',{id:'gdbg',x1:0,y1:0,x2:0,y2:1},[gdEl('stop',{offset:0,'stop-color':'#505154'}),gdEl('stop',{offset:1,'stop-color':'#393a3d'})]),
  gdEl('radialGradient',{id:'gdkn',cx:.4,cy:.3,r:.85},[gdEl('stop',{offset:0,'stop-color':'#63666b'}),gdEl('stop',{offset:.55,'stop-color':'#34363a'}),gdEl('stop',{offset:1,'stop-color':'#1f2123'})]),
  gdEl('radialGradient',{id:'gdled',cx:.4,cy:.35,r:.7},[gdEl('stop',{offset:0,'stop-color':'#ffd0c0'}),gdEl('stop',{offset:.45,'stop-color':'#ff5b3c'}),gdEl('stop',{offset:1,'stop-color':'#a3200f'})])]);
 svg.append(defs,gdEl('rect',{x:0,y:0,width:802,height:205,fill:'url(#gdbg)'}),gdEl('rect',{x:0,y:155,width:802,height:50,fill:'#2b2c2e'}),gdEl('rect',{x:0,y:154,width:802,height:2,fill:'#202123'}));
 [196,498,697].forEach(x=>svg.append(gdEl('rect',{x:x-1,y:0,width:2,height:155,fill:'#26272a'}),gdEl('rect',{x:x+1,y:0,width:1,height:155,fill:'#5d5e62'})));
 const sec=(x,t)=>{const e=gdEl('text',{x,y:26,fill:'#d3d6da','font-size':21,'font-style':'italic','font-family':'system-ui,Segoe UI,sans-serif'});e.textContent=t;svg.append(e)};
 sec(14,'INPUT');sec(212,'FEEDBACK');sec(514,'TIME');sec(713,'DRY');
 const txt=(x,y,t,o)=>{const e=gdEl('text',Object.assign({x,y,fill:'#eceef0','font-size':15,'font-family':'system-ui,Segoe UI,sans-serif'},o||{}));e.textContent=t;return e};
 // feedback mode LEDs
 const leds=[];
 GDM.forEach((n,m)=>{const y=62+m*34,g=gdEl('g',{style:'cursor:pointer'}),ring=gdEl('circle',{cx:219,cy:y,r:12,fill:'#2b2c2e',stroke:'#1a1b1d','stroke-width':2}),dot=gdEl('circle',{cx:219,cy:y,r:9}),hit=gdEl('rect',{x:204,y:y-16,width:140,height:32,fill:'transparent'});
  g.append(hit,ring,dot,txt(240,y+5,n,{'font-size':16}));g.onclick=()=>{if(f.mode===m)return;snap();f.mode=m;paintLeds();again();info.textContent=sumTxt()};svg.append(g);leds.push(dot)});
 const paintLeds=()=>leds.forEach((d,m)=>{if(f.mode===m){d.setAttribute('fill','url(#gdled)');d.setAttribute('style','filter:drop-shadow(0 0 4px #ff5b3c)')}else{d.setAttribute('fill','#3b3d40');d.removeAttribute('style')}});
 paintLeds();
 // knobs
 const draws=[];
 GDK.forEach(K=>{
  const g=gdEl('g',{style:'cursor:ns-resize'}),ang=n=>(-135+270*n)*Math.PI/180,pt=(n,rad)=>[K.x+rad*Math.sin(ang(n)),K.y-rad*Math.cos(ang(n))];
  if(K.kind==='step'){for(let s=0;s<12;s++){const[px,py]=pt(s/11,K.r+17);g.append(gdEl('circle',{cx:px,cy:py,r:2.6,fill:'#8d9095',class:'gdd'}))}g.append(gdEl('circle',{cx:K.x-K.r-31,cy:K.y+2,r:2.8,fill:'#f0a020'}))}
  else{for(let s=0;s<7;s++){const n=s/6,[a,b]=pt(n,K.r+8),[c2,d]=pt(n,K.r+12);g.append(gdEl('line',{x1:a,y1:b,x2:c2,y2:d,stroke:'#2a2b2d','stroke-width':2}))}
   if(K.kind==='bi'){const[px,py]=pt(.5,K.r+18);g.append(gdEl('circle',{cx:px,cy:py,r:2.8,fill:'#f0a020'}))}}
  g.append(gdEl('circle',{cx:K.x,cy:K.y+2,r:K.r+3,fill:'#18191b',opacity:.55}),gdEl('circle',{cx:K.x,cy:K.y,r:K.r+1.5,fill:'#202123'}),gdEl('circle',{cx:K.x,cy:K.y,r:K.r-1,fill:'url(#gdkn)'}));
  const nd=gdEl('line',{stroke:'#f0a020','stroke-width':4.5,'stroke-linecap':'round'});g.append(nd,gdEl('circle',{cx:K.x,cy:K.y,r:K.r+16,fill:'transparent'}));
  svg.append(g,txt(K.x,K.y+K.r+30,K.t,{'text-anchor':'middle'}));
  const norm=()=>K.kind==='bi'?(f[K.k]+1)/2:K.kind==='step'?(f[K.k]-1)/11:f[K.k];
  const draw=()=>{const n=Math.max(0,Math.min(1,norm())),[x1,y1]=pt(n,K.r*.2),[x2,y2]=pt(n,K.r*.88);nd.setAttribute('x1',x1);nd.setAttribute('y1',y1);nd.setAttribute('x2',x2);nd.setAttribute('y2',y2);
   if(K.kind==='step')g.querySelectorAll('.gdd').forEach((d,s)=>d.setAttribute('fill',s===Math.round(n*11)?'#f0a020':'#8d9095'))};
  const apply=n=>{n=Math.max(0,Math.min(1,n));let v;if(K.kind==='bi'){v=n*2-1;if(Math.abs(v)<.05)v=0}else if(K.kind==='step')v=1+Math.round(n*11);else v=n;f[K.k]=v;draw();again();info.textContent=K.fmt(f)+'  ·  '+(f.on?'ON':'OFF')};
  let y0=null,n0=0;
  g.onpointerdown=e=>{snap();y0=e.clientY;n0=norm();g.setPointerCapture(e.pointerId);e.preventDefault()};
  g.onpointermove=e=>{if(y0==null)return;apply(n0+(y0-e.clientY)/170)};
  g.onpointerup=g.onpointercancel=()=>{y0=null};
  g.ondblclick=()=>{snap();f[K.k]=DLYDEF[K.k];draw();again();info.textContent=K.fmt(f)+' (reset)'};
  draw();draws.push(draw)});
 // footer
 const brand=txt(748,190,'GEMDELAY',{'text-anchor':'end','font-size':37,'font-style':'italic','font-family':'system-ui,Segoe UI,sans-serif',fill:'#e9eaec',style:'letter-spacing:1px'});
 svg.append(brand,gdEl('circle',{cx:776,cy:181,r:16,fill:'#f4d03a'}),txt(776,189,'G',{'text-anchor':'middle','font-size':23,'font-weight':700,'font-style':'italic',fill:'#3a2f06'}));
 wrap.append(svg);box.append(wrap,info);
 box.append(el('p','tiny','Drag a knob up or down. Double-tap a knob to reset it. TIME follows the project tempo; OFS nudges it by up to a sixteenth note either way. GemDelay sits before the reverb, and the reverb sits before the compressor.'));
 bar(box,[[f.on?'GemDelay ON':'GemDelay OFF',()=>{snap();f.on=!f.on;again();dlyEdit(i)},f.on],['Reset',()=>{snap();Object.assign(f,DLYDEF,{on:f.on});again();dlyEdit(i)}],['▶ Test',()=>prev(i)],['Reverb',()=>rvEdit(i)],['Done',close,true]]);
}
