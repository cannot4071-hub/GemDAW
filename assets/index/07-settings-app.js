['Beat','Notes','Song','Mix','Browser','File'].forEach(t=>$('tabs').append(el('button','',t,()=>{tab=t;$('view').scrollTo(0,0);render()})));
$('tabs').append(el('button','','Settings',()=>openSettings()));
// Interface zoom = layout viewport width (everything stays consistent). Applied at launch and live.
let gz=1;try{gz=parseFloat(localStorage.gdzoom)||1}catch(e){}
function gdZoom(z){gz=Math.max(.6,Math.min(1.8,Math.round(z*20)/20));try{localStorage.gdzoom=gz}catch(e){}const m=document.querySelector('meta[name=viewport]'),w=Math.round((screen.width||innerWidth)/gz);
  m.content=gz==1?'width=device-width,initial-scale=1,user-scalable=no':'width='+w+',initial-scale='+gz+',minimum-scale='+gz+',maximum-scale='+gz+',user-scalable=no'}
gdZoom(gz);
function gdRenderer(){try{const c=document.createElement('canvas'),g=c.getContext('webgl')||c.getContext('experimental-webgl');if(!g)return'WebGL not available';const e=g.getExtension('WEBGL_debug_renderer_info'),s=e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER),l=g.getExtension('WEBGL_lose_context');l&&l.loseContext();return s}catch(x){return'unknown'}}
function openSettings(){if($('gset'))return;let info={on:false,perm:false,pkg:'',sdk:0};try{info=JSON.parse(window.Android.angleInfo())}catch(e){}
  const has=!!(window.Android&&window.Android.angleInfo),m=el('div','gs'),b=el('div','gsb'),row=(t,...k)=>{const d=el('div','gsr');d.append(el('span','',t),...k);return d},msg=el('p','tiny',''),close=()=>m.remove();m.id='gset';
  const sw=el('div','sw'+(info.on?' on':''));sw.onclick=()=>{if(!has){msg.textContent='ANGLE can only be switched inside the Android app.';return}
    const want=!sw.classList.contains('on'),res=window.Android.setAngle(want);
    if(res=='ok'){sw.classList.toggle('on',want);msg.innerHTML='';msg.append('Saved. Restart the app to '+(want?'start using':'stop using')+' ANGLE. ',el('button','','Restart now',()=>window.Android.restart()))}
    else if(res=='noperm')msg.textContent='Android only lets this app change the graphics driver after a one-time permission. On a computer with USB debugging, run: adb shell pm grant '+info.pkg+' android.permission.WRITE_SECURE_SETTINGS  then try again.';
    else msg.textContent='This device did not accept the change.'};
  const latb=el('button','',LATN[lat],()=>{lat=(lat+1)%3;try{localStorage.gdlat=lat}catch(e){}latb.textContent=LATN[lat];msg.textContent='Audio mode: '+LATN[lat]+'. It applies the next time the app starts.'});const zl=el('span','','');const zs=()=>zl.textContent=Math.round(gz*100)+'%';zs();
  const swp=el('div','sw'+(padOn?' on':''));swp.onclick=()=>{padOn=!padOn;try{localStorage.lrpad=padOn?'1':'0'}catch(e){}swp.classList.toggle('on',padOn);render()};const swi=el('div','sw'+(padInvert?' on':''));swi.onclick=()=>{padInvert=!padInvert;try{localStorage.lrpadinvert=padInvert?'1':'0'}catch(e){}swi.classList.toggle('on',padInvert)};
  let vintage1987=false;try{vintage1987=localStorage.getItem('gdvintage1987')==='1'}catch(e){}
  const vintageSw=el('div','sw'+(vintage1987?' on':''));vintageSw.onclick=()=>{vintage1987=!vintage1987;let saved=false;try{localStorage.setItem('gdvintage1987',vintage1987?'1':'0');saved=localStorage.getItem('gdvintage1987')===(vintage1987?'1':'0')}catch(e){}vintageSw.classList.toggle('on',vintage1987);if(!saved){msg.textContent='Could not save Vintage Theme (1987) on this device.';return}msg.textContent='Saved. Restart GemDAW to '+(vintage1987?'enable':'disable')+' Vintage Theme (1987).';if(window.Android&&typeof window.Android.restart==='function')msg.append(' ',el('button','','Restart now',()=>window.Android.restart()))};
  b.append(el('h3','','Settings'),row('Vintage Theme (1987)',vintageSw),row('ANGLE rendering (restart needed)',sw),msg,row('Song: mousepad instead of Hand button',swp),row('Song: invert mousepad movement',swi),row('Audio engine',latb),
    row('Interface zoom',el('span','gzr',''),),el('p','tiny','Renderer in use: '+gdRenderer()));
  const zr=b.querySelector('.gzr');zr.append(el('button','','−',()=>{gdZoom(gz-.1);zs()}),zl,el('button','','+',()=>{gdZoom(gz+.1);zs()}),el('button','','Reset',()=>{gdZoom(1);zs()}));
  b.append(el('button','','Close',close));m.append(b);m.onclick=e=>{if(e.target===m)close()};document.body.append(m)}
// Credits: a popup with a single OK button, shown once per app session
{let cb;cb=el('button','','Credits',()=>{cb.remove();const m=el('div','cr'),b=el('div','crb'),t=el('p','','it\'s all Mr Gem Star\nsource: trust me bro');m.id='credits';b.append(t,el('button','','OK',()=>m.remove()));m.append(b);document.body.append(m)});$('tabs').append(cb)}  // once per session: the button returns the next time the app is opened
$('play').onclick=async()=>{if(timer){stop();render();return}if(starting)return;starting=1;ctx();const gen=playGen;
  try{await audPrep();await warmSF()}catch(e){}starting=0;if(gen==playGen&&!timer){start();render()}};$('mode').onclick=()=>{stop();song=!song;render()};
$('pat').onchange=e=>{pat=+e.target.value;render()};
$('plen').onchange=e=>{let n=Math.round(+e.target.value);if(!(n>=1))n=1;n=Math.min(pk(pat)=='k'?16384:128,n);snap();P.lens[pat]=n*4;stop();render()};
['bpm','swing'].forEach(k=>$(k).onchange=e=>{snap();P[k]=Math.max(+e.target.min,Math.min(+e.target.max,+e.target.value||0));render()});
const ld=j=>{P=JSON.parse(j);P.ch.forEach(c=>DATA[c.id]&&(c.data=DATA[c.id]));P=upgrade(P);dirty=1;mix();render()};
$('undo').onclick=()=>{if(hist.length){fut.push(st());ld(hist.pop())}};$('redo').onclick=()=>{if(fut.length){hist.push(st());ld(fut.pop())}};
$('met').onclick=()=>{met=!met;$('met').className=met?'on':''};
$('loop').onclick=()=>{loopOn=!loopOn;if(loopOn&&!(P.loopB>P.loopA)){P.loopA=0;P.loopB=Math.min(4,P.bars)}loopAnchor=null;$('loop').className=loopOn?'on':'';render()};
$('count').onclick=()=>{countIn=!countIn;$('count').className=countIn?'on':''};
vizInit();$('unsolo').onclick=()=>{snap();P.ch.forEach(c=>c.solo=false);mix();render()};
// ===== GEM SF PLAYER: SoundFont (.sf2) import + playback =====
