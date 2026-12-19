// GemBass instrument panel and controls. Audio generation is entirely native C/WASM.
let bassSvgId=0;
function bassPanelStyle(){
 if(document.getElementById('gembass-style'))return;
 const st=el('style');st.id='gembass-style';st.textContent=`
.gbass-wrap{max-width:920px;margin:4px auto 18px;padding:0 7px 12px;box-sizing:border-box;color:#edf2fa}
.gbass-face{position:relative;overflow:hidden;border:1px solid #8196b6;border-radius:8px;background:radial-gradient(ellipse at 17% 6%,rgba(231,241,255,.4),transparent 35%),linear-gradient(148deg,#8297b5 0%,#405576 38%,#293d5e 71%,#1a2942 100%);box-shadow:inset 0 2px 5px #d7e5ff55,inset 0 -5px 12px #09132399,0 3px 12px #0008}
.gbass-face:before{content:'';position:absolute;inset:-18% -15% 48%;background:linear-gradient(18deg,transparent 24%,#dce8ff28 25%,#dce8ff09 58%,transparent 59%);transform:rotate(-7deg);pointer-events:none}
.gbass-head{height:32px;display:flex;align-items:center;justify-content:flex-end;gap:5px;padding:0 13px;background:linear-gradient(180deg,#080e18,#182438);border-bottom:1px solid #111d30;font:700 17px/1 system-ui,sans-serif;letter-spacing:2px;text-shadow:0 1px 2px #000}
.gbass-head span{color:#aebed1}.gbass-head strong{color:#e34d4d}.gbass-head em{font:600 8px/1 system-ui,sans-serif;letter-spacing:1px;color:#8196b0;margin-left:auto}
.gbass-eq{position:relative;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));min-height:220px;padding:14px 6% 9px;box-sizing:border-box;align-items:start;justify-items:center;gap:2px}
.gbass-knob{width:112px;max-width:100%;display:flex;align-items:center;flex-direction:column;gap:3px;touch-action:none;position:relative}
.gbass-knob:nth-child(2){margin-top:24px}.gbass-knob:nth-child(3){margin-top:48px}
.gbass-knob svg{width:88px;height:88px;max-width:100%;overflow:visible;filter:drop-shadow(0 5px 4px #101a2a99);touch-action:none}
.gbass-knob b{font:700 12px/1.1 system-ui,sans-serif;letter-spacing:1.2px;color:#dce5f1;text-shadow:0 1px 3px #091322}
.gbass-knob span{font:10px/1.1 ui-monospace,monospace;color:#b8c7db;text-shadow:0 1px 2px #101a2a}
.gbass-oscs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;padding:11px 6% 14px;background:linear-gradient(180deg,#10203a55,#0c172b99);border-top:1px solid #bed0eb35}
.gbass-osc{display:flex;flex-direction:column;align-items:center;gap:5px;padding:7px 4px 5px;border:1px solid #a8bdd322;border-radius:5px;background:linear-gradient(180deg,#8da2c01c,#07142a55);box-shadow:inset 0 1px 2px #e7efff22}
.gbass-osc svg{width:100%;max-width:90px;height:25px;overflow:visible}
.gbass-osc b{font:700 10px/1 system-ui,sans-serif;letter-spacing:1.2px;color:#dce6f4;text-shadow:0 1px 2px #091322}
.gbass-switch{width:34px;height:24px;display:grid;place-items:center;padding:0;border:1px solid #a9b8cc;border-radius:5px;background:linear-gradient(180deg,#475a74,#17263d);box-shadow:inset 0 1px 2px #d8e6ff4a,0 2px 3px #07101e;cursor:pointer}
.gbass-switch i{display:block;width:9px;height:9px;border-radius:50%;background:#222f41;border:1px solid #090f19;box-shadow:inset 0 1px 2px #000b,0 0 1px #000}
.gbass-switch.on i{background:#83ff9a;box-shadow:0 0 4px 2px #55ff79,0 0 11px 4px #2ff15b88,inset 0 0 2px #effff2}
.gbass-switch:active{transform:translateY(1px)}
.gbass-advanced{margin-top:12px;border:1px solid #34465e;border-radius:6px;background:linear-gradient(180deg,#1c2a3c,#121e2d);box-shadow:inset 0 1px #a9bdd222;padding:10px}
.gbass-advanced h4{margin:0 0 9px;color:#cbd8e8;font:700 10px/1 system-ui,sans-serif;letter-spacing:1.6px}
.gbass-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px 16px}
.gbass-control{min-width:0;display:flex;flex-direction:column;gap:4px;color:#b4c3d5;font:10px/1.2 system-ui,sans-serif}
.gbass-control div{display:flex;justify-content:space-between;gap:7px}.gbass-control output{color:#e4ecf7;font:10px ui-monospace,monospace}
.gbass-control input{width:100%;min-width:0;accent-color:#8ab4ef}
.gbass-note{margin:8px 2px 0;color:#b0bfd2;font-size:10px}
@media(max-width:520px){.gbass-eq{min-height:190px;padding-left:2%;padding-right:2%}.gbass-knob{width:95px}.gbass-knob svg{width:76px;height:76px}.gbass-knob:nth-child(2){margin-top:19px}.gbass-knob:nth-child(3){margin-top:38px}.gbass-controls{gap:6px 10px}.gbass-oscs{padding-left:3%;padding-right:3%}}
`;
 document.head.append(st);
}
function bassKnob(f,label,index){
 const NS='http://www.w3.org/2000/svg',cell=el('div','gbass-knob'),svg=document.createElementNS(NS,'svg'),defs=document.createElementNS(NS,'defs'),id='gbass-metal-'+(++bassSvgId);
 svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('role','img');svg.setAttribute('aria-label',label+' EQ control');
 const lg=document.createElementNS(NS,'linearGradient'),rg=document.createElementNS(NS,'radialGradient'),fg=document.createElementNS(NS,'radialGradient');
 lg.id=id+'-rim';lg.setAttribute('x1','0');lg.setAttribute('y1','0');lg.setAttribute('x2','1');lg.setAttribute('y2','1');
 [['0','#f8fbff'],['.16','#788da7'],['.34','#edf4fb'],['.58','#62758e'],['.82','#e2eafa'],['1','#53657c']].forEach(([o,c])=>{const q=document.createElementNS(NS,'stop');q.setAttribute('offset',o);q.setAttribute('stop-color',c);lg.append(q)});
 rg.id=id+'-face';rg.setAttribute('cx','.34');rg.setAttribute('cy','.25');rg.setAttribute('r','.82');
 [['0','#fbfdff'],['.42','#b9c5d2'],['.78','#748398'],['1','#36465b']].forEach(([o,c])=>{const q=document.createElementNS(NS,'stop');q.setAttribute('offset',o);q.setAttribute('stop-color',c);rg.append(q)});
 fg.id=id+'-inner';fg.setAttribute('cx','.32');fg.setAttribute('cy','.22');fg.setAttribute('r','.85');
 [['0','#f6f8fb'],['.38','#dce4ed'],['1','#8998aa']].forEach(([o,c])=>{const q=document.createElementNS(NS,'stop');q.setAttribute('offset',o);q.setAttribute('stop-color',c);fg.append(q)});
 defs.append(lg,rg,fg);svg.append(defs);
 const circ=(cx,cy,r,fill,stroke,sw)=>{const q=document.createElementNS(NS,'circle');q.setAttribute('cx',cx);q.setAttribute('cy',cy);q.setAttribute('r',r);q.setAttribute('fill',fill);if(stroke)q.setAttribute('stroke',stroke);if(sw)q.setAttribute('stroke-width',sw);svg.append(q);return q};
 circ(50,52,45,'#08142666');circ(50,48,42,'url(#'+id+'-rim)','#26364b',1.5);circ(50,48,35,'url(#'+id+'-face)','#dce6f1',1.1);circ(50,48,29,'url(#'+id+'-inner)','#53647a',1.1);
 for(let k=0;k<11;k++){const a=(-225+k*27)*Math.PI/180,x1=50+36*Math.cos(a),y1=48+36*Math.sin(a),x2=50+39*Math.cos(a),y2=48+39*Math.sin(a),tick=document.createElementNS(NS,'line');tick.setAttribute('x1',x1);tick.setAttribute('y1',y1);tick.setAttribute('x2',x2);tick.setAttribute('y2',y2);tick.setAttribute('stroke','#26364b');tick.setAttribute('stroke-width','1.3');svg.append(tick)}
 const shine=document.createElementNS(NS,'path');shine.setAttribute('d','M24 31 Q33 13 53 16');shine.setAttribute('fill','none');shine.setAttribute('stroke','#fff');shine.setAttribute('stroke-opacity','.55');shine.setAttribute('stroke-width','2');svg.append(shine);
 const needle=document.createElementNS(NS,'line');needle.setAttribute('x1','50');needle.setAttribute('y1','48');needle.setAttribute('stroke','#9f3032');needle.setAttribute('stroke-width','3.4');needle.setAttribute('stroke-linecap','round');svg.append(needle);circ(50,48,4,'#66788e','#f8fbff',1);
 const title=el('b','',label),value=el('span');cell.append(svg,title,value);
 const draw=()=>{const n=clampBass(+f[index]||0),a=(-135+n*270-90)*Math.PI/180;needle.setAttribute('x2',50+21*Math.cos(a));needle.setAttribute('y2',48+21*Math.sin(a));const db=(n-.5)*(label==='MID'?24:30);value.textContent=(db>0?'+':'')+db.toFixed(1)+' dB'};
 let y0=null,n0=0;svg.onpointerdown=e=>{snap();y0=e.clientY;n0=f[index];svg.setPointerCapture(e.pointerId)};
 svg.onpointermove=e=>{if(y0==null)return;f[index]=clampBass(n0+(y0-e.clientY)/150);draw();mix();dirty=1};
 svg.onpointerup=svg.onpointercancel=()=>{y0=null};
 svg.ondblclick=()=>{snap();f[index]=.5;draw();mix();dirty=1};draw();return cell;
}
function clampBass(v){return Math.max(0,Math.min(1,+v||0))}
function bassWave(type){
 const NS='http://www.w3.org/2000/svg',svg=document.createElementNS(NS,'svg');svg.setAttribute('viewBox','0 0 100 26');
 const bg=document.createElementNS(NS,'path');bg.setAttribute('d','M2 13 H98');bg.setAttribute('stroke','#b6c8df55');bg.setAttribute('stroke-width','1');svg.append(bg);
 const wave=document.createElementNS(NS,'path');let d='';
 if(type==='saw')d='M2 3 L98 23';else if(type==='square')d='M2 4 H48 V22 H98';else d='M2 13 Q14 -1 26 13 T50 13 T74 13 T98 13';
 wave.setAttribute('d',d);wave.setAttribute('fill','none');wave.setAttribute('stroke','#d5e4f8');wave.setAttribute('stroke-width','2.2');wave.setAttribute('stroke-linejoin','round');svg.append(wave);return svg;
}
function bassEdit(i){
 ctx();const c=P.ch[i],box=$('ed');if(!c||c.type!=='gembass')return;const f=bassOf(c),close=()=>{box.hidden=true;box.className='ed';render()},update=()=>{mix();dirty=1};
 bassPanelStyle();box.className='ed fx-full';box.hidden=false;box.innerHTML='';
 const wrap=el('div','gbass-wrap'),face=el('div','gbass-face'),head=el('div','gbass-head');head.append(el('span','','GEM'),el('strong','','BASS'),el('em','','MONOPHONIC SYNTH'));face.append(head);
 const eq=el('div','gbass-eq');eq.append(bassKnob(f,'BASS',3),bassKnob(f,'MID',4),bassKnob(f,'TREBLE',5));face.append(eq);
 const oscWrap=el('div','gbass-oscs');
 [['SAW',0,'saw'],['SQUARE',1,'square'],['SUB',2,'sub']].forEach(([name,index,wave])=>{
   const cell=el('div','gbass-osc'),button=el('button','gbass-switch'+(f[index]>.5?' on':''),'');button.type='button';button.setAttribute('aria-label',name+' oscillator '+(f[index]>.5?'enabled':'disabled'));button.append(el('i'));
   button.onclick=()=>{snap();f[index]=f[index]>.5?0:1;button.classList.toggle('on',f[index]>.5);button.setAttribute('aria-label',name+' oscillator '+(f[index]>.5?'enabled':'disabled'));update()};
   cell.append(bassWave(wave),el('b','',name),button);oscWrap.append(cell);
 });face.append(oscWrap);wrap.append(face);
 const advanced=el('div','gbass-advanced');advanced.append(el('h4','','FILTER / ENVELOPE'));
 const controls=[
  ['CUTOFF',6,v=>Math.round(55*Math.pow(160,v))+' Hz'],
  ['RESONANCE',7,v=>(.65+11*v*v).toFixed(1)+' Q'],
  ['PLUCK',8,v=>Math.round(v*100)+'%'],
  ['FILTER DECAY',9,v=>Math.round(25*Math.pow(45,v))+' ms'],
  ['ATTACK',10,v=>Math.round(2*Math.pow(1000,v))+' ms'],
  ['DECAY',11,v=>Math.round(30*Math.pow(200,v))+' ms'],
  ['SUSTAIN',12,v=>Math.round(v*100)+'%'],
  ['RELEASE',13,v=>Math.round(4*Math.pow(750,v))+' ms'],
  ['DRIVE',14,v=>Math.round(v*100)+'%'],
  ['GLIDE',15,v=>Math.round(5*Math.pow(50,v))+' ms']
 ];
 const grid=el('div','gbass-controls');controls.forEach(([label,index,fmt])=>{
   const cell=el('label','gbass-control'),row=el('div'),name=el('span','',label),value=el('output','',fmt(f[index])),range=el('input');range.type='range';range.min=0;range.max=1;range.step=.01;range.value=f[index];
   range.onpointerdown=snap;range.oninput=()=>{f[index]=clampBass(range.value);value.textContent=fmt(f[index]);update()};row.append(name,value);cell.append(row,range);grid.append(cell);
 });
 advanced.append(grid,el('p','gbass-note','Three blended oscillators feed a resonant low-pass filter, then soft saturation and the BASS / MID / TREBLE tone section.'));wrap.append(advanced);box.append(wrap);
 bar(box,[['▶ PREVIEW',()=>{ctx();mix();voiceVel(G,i,ac.currentTime,c.base||36,.9,.9)}],['RESET',()=>{snap();c.bass=BASSDEF.slice();bassEdit(i);mix();dirty=1}],['DONE',close,true]]);
}
