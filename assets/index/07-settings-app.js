['Beat','Notes','Song','Mix','Browser','File'].forEach(t=>$('tabs').append(el('button','',t,()=>{tab=t;$('view').scrollTo(0,0);render()})));
$('tabs').append(el('button','','Settings',()=>openSettings()));
// Interface zoom = layout viewport width (everything stays consistent). Applied at launch and live.
let gz=1;try{gz=parseFloat(localStorage.gdzoom)||1}catch(e){}
function gdZoom(z){gz=Math.max(.6,Math.min(1.8,Math.round(z*20)/20));try{localStorage.gdzoom=gz}catch(e){}const m=document.querySelector('meta[name=viewport]'),w=Math.round((screen.width||innerWidth)/gz);
  m.content=gz==1?'width=device-width,initial-scale=1,user-scalable=no':'width='+w+',initial-scale='+gz+',minimum-scale='+gz+',maximum-scale='+gz+',user-scalable=no'}
gdZoom(gz);
// Accessibility lives inside Settings; preferences persist across sessions.
const ACCESS_KEY='gemdaw.accessibility';
let accessPrefs={scale:1,focus:true,contrast:false,motion:false};
try{let saved=localStorage.getItem(ACCESS_KEY),legacyKey='';if(!saved)for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key&&/^gemdaw\.rc\d+\.accessibility$/.test(key)){legacyKey=key;saved=localStorage.getItem(key);break}}accessPrefs=Object.assign(accessPrefs,JSON.parse(saved||'{}'));if(saved&&!localStorage.getItem(ACCESS_KEY)){localStorage.setItem(ACCESS_KEY,saved);if(legacyKey)localStorage.removeItem(legacyKey)}}catch(e){}
const accessStyle=el('style');accessStyle.textContent='html.gux-contrast{filter:contrast(1.18)}html.gux-focus-visible :focus-visible{outline:2px solid #fff!important;outline-offset:2px!important}html.gux-reduced *{scroll-behavior:auto!important;animation-duration:.001ms!important;transition-duration:.001ms!important}body{font-size:calc(11px * var(--gux-scale,1))}:where(html.oled) .sw{background:#111;border:1px solid #444}:where(html.oled) .sw.on{background:#ffb238;border-color:#ffb238}';document.head.append(accessStyle);
function applyAccessibility(){document.documentElement.style.setProperty('--gux-scale',String(accessPrefs.scale));document.documentElement.classList.toggle('gux-contrast',!!accessPrefs.contrast);document.documentElement.classList.toggle('gux-focus-visible',!!accessPrefs.focus);document.documentElement.classList.toggle('gux-reduced',!!accessPrefs.motion)}
function saveAccessibility(){try{localStorage.setItem(ACCESS_KEY,JSON.stringify(accessPrefs))}catch(e){}applyAccessibility()}
applyAccessibility();
// OLED mode: dark and gray surfaces go to pure black, colours stay normal (CSS overrides in index.html under html.oled)
let oled=false;try{oled=localStorage.gdoled==='1'}catch(e){}
function gdOled(on){oled=!!on;try{localStorage.gdoled=oled?'1':'0'}catch(e){}document.documentElement.classList.toggle('oled',oled)}
gdOled(oled);
function gdRenderer(){try{const c=document.createElement('canvas'),g=c.getContext('webgl')||c.getContext('experimental-webgl');if(!g)return'WebGL not available';const e=g.getExtension('WEBGL_debug_renderer_info'),s=e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER),l=g.getExtension('WEBGL_lose_context');l&&l.loseContext();return s}catch(x){return'unknown'}}
function openSettings(){if($('gset'))return;let info={on:false,perm:false,pkg:'',sdk:0};try{info=JSON.parse(window.Android.angleInfo())}catch(e){}
  const has=!!(window.Android&&window.Android.angleInfo),m=el('div','gs'),b=el('div','gsb'),row=(t,...k)=>{const d=el('div','gsr');d.append(el('span','',t),...k);return d},msg=el('p','tiny',''),close=()=>m.remove();m.id='gset';
  const sw=el('div','sw'+(info.on?' on':''));sw.onclick=()=>{if(!has){msg.textContent='ANGLE can only be switched inside the Android app.';return}
    const want=!sw.classList.contains('on'),res=window.Android.setAngle(want);
    if(res=='ok'){sw.classList.toggle('on',want);msg.innerHTML='';msg.append('Saved. Restart the app to '+(want?'start using':'stop using')+' ANGLE. ',el('button','','Restart now',()=>window.Android.restart()))}
    else if(res=='noperm')msg.textContent='Android only lets this app change the graphics driver after a one-time permission. On a computer with USB debugging, run: adb shell pm grant '+info.pkg+' android.permission.WRITE_SECURE_SETTINGS  then try again.';
    else msg.textContent='This device did not accept the change.'};
  const latb=el('button','',LATN[lat],()=>{lat=(lat+1)%3;try{localStorage.gdlat=lat}catch(e){}latb.textContent=LATN[lat];msg.textContent='Audio mode: '+LATN[lat]+'. It applies the next time the app starts.'});const zl=el('span','','');const zs=()=>zl.textContent=Math.round(gz*100)+'%';zs();
  const swo=el('div','sw'+(oled?' on':''));swo.onclick=()=>{gdOled(!oled);swo.classList.toggle('on',oled);render()};
  const swp=el('div','sw'+(padOn?' on':''));swp.onclick=()=>{padOn=!padOn;try{localStorage.lrpad=padOn?'1':'0'}catch(e){}swp.classList.toggle('on',padOn);render()};const swi=el('div','sw'+(padInvert?' on':''));swi.onclick=()=>{padInvert=!padInvert;try{localStorage.lrpadinvert=padInvert?'1':'0'}catch(e){}swi.classList.toggle('on',padInvert)};
  b.append(el('h3','','Settings'),row('ANGLE rendering (restart needed)',sw),msg,row('Song: mousepad instead of Hand button',swp),row('Song: invert mousepad movement',swi),row('Audio engine',latb),row('OLED mode (true black surfaces)',swo),
    row('Interface zoom',el('span','gzr',''),),el('p','tiny','Renderer in use: '+gdRenderer()));
  const accTitle=el('h4','','Accessibility');accTitle.style.cssText='margin:14px 0 4px;padding-top:10px;border-top:1px solid #3a4858';
  const scaleSelect=el('select');[[.85,'85%'],[.9,'90%'],[.95,'95%'],[1,'100%'],[1.05,'105%'],[1.1,'110%'],[1.15,'115%'],[1.2,'120%'],[1.25,'125%'],[1.3,'130%'],[1.35,'135%'],[1.4,'140%'],[1.45,'145%'],[1.5,'150%']].forEach(([v,t])=>scaleSelect.add(new Option(t,String(v))));scaleSelect.value=String(accessPrefs.scale);scaleSelect.onchange=()=>{accessPrefs.scale=+scaleSelect.value;saveAccessibility();msg.textContent='Interface text size updated.'};
  const accessSwitch=(label,key)=>{const toggle=el('div','sw'+(accessPrefs[key]?' on':''));toggle.role='switch';toggle.setAttribute('aria-label',label);toggle.setAttribute('aria-checked',String(!!accessPrefs[key]));toggle.tabIndex=0;const change=()=>{accessPrefs[key]=!accessPrefs[key];toggle.classList.toggle('on',!!accessPrefs[key]);toggle.setAttribute('aria-checked',String(!!accessPrefs[key]));saveAccessibility();msg.textContent=label+' updated.'};toggle.onclick=change;toggle.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();change()}};return toggle};
  b.append(accTitle,row('Interface text size',scaleSelect),row('Stronger keyboard focus',accessSwitch('Stronger keyboard focus','focus')),row('Higher display contrast',accessSwitch('Higher display contrast','contrast')),row('Reduce motion and transitions',accessSwitch('Reduce motion and transitions','motion')));
  const zr=b.querySelector('.gzr');zr.append(el('button','','−',()=>{gdZoom(gz-.1);zs()}),zl,el('button','','+',()=>{gdZoom(gz+.1);zs()}),el('button','','Reset',()=>{gdZoom(1);zs()}));
  b.append(el('button','','Close',close));m.append(b);m.onclick=e=>{if(e.target===m)close()};document.body.append(m)}
// Credits: a popup with a single OK button, shown once per app session
{let cb;cb=el('button','','Credits',()=>{cb.remove();const m=el('div','cr'),b=el('div','crb'),t=el('p','','it\'s all Mr Gem Star\nsource: trust me bro');m.id='credits';b.append(t,el('button','','OK',()=>m.remove()));m.append(b);document.body.append(m)});$('tabs').append(cb)}  // once per session: the button returns the next time the app is opened
$('play').onclick=async()=>{if(timer){stop();render();return}if(starting)return;starting=1;ctx();const gen=playGen;
  try{await audPrep();await warmSF()}catch(e){}starting=0;if(gen==playGen&&!timer){start();render()}};$('mode').onclick=()=>{stop();song=!song;render()};
$('pat').onchange=e=>{pat=+e.target.value;render()};
$('plen').onchange=e=>{let n=Math.round(+e.target.value);if(!(n>=1))n=1;n=Math.min(pk(pat)=='k'?16384:128,n);snap();P.lens[pat]=n*4;stop();render()};
['bpm','swing'].forEach(k=>$(k).onchange=e=>{snap();P[k]=Math.max(+e.target.min,Math.min(+e.target.max,+e.target.value||0));mix();render()});
const ld=j=>{P=JSON.parse(j);P.ch.forEach(c=>DATA[c.id]&&(c.data=DATA[c.id]));P=upgrade(P);dirty=1;mix();render()};
$('undo').onclick=()=>{if(hist.length){fut.push(st());ld(hist.pop())}};$('redo').onclick=()=>{if(fut.length){hist.push(st());ld(fut.pop())}};
$('met').onclick=()=>{met=!met;$('met').className=met?'on':''};
$('loop').onclick=()=>{loopOn=!loopOn;if(loopOn&&!(P.loopB>P.loopA)){P.loopA=0;P.loopB=Math.min(4,P.bars)}loopAnchor=null;$('loop').className=loopOn?'on':'';render()};
$('count').onclick=()=>{countIn=!countIn;$('count').className=countIn?'on':''};
vizInit();$('unsolo').onclick=()=>{snap();P.ch.forEach(c=>c.solo=false);mix();render()};
// ===== GEM SF PLAYER: SoundFont (.sf2) import + playback =====
