try{for(let i=localStorage.length-1;i>=0;i--){const key=localStorage.key(i);if(key&&/^gemdaw\.rc\d+\.recovery\.(v1|meta)$/.test(key))localStorage.removeItem(key)}}catch(e){}
let db;const rq=indexedDB.open('GemDAW',1);rq.onupgradeneeded=()=>rq.result.createObjectStore('s');
rq.onsuccess=()=>{db=rq.result;const g=db.transaction('s').objectStore('s').get('p');g.onsuccess=()=>{if(g.result){P=upgrade(g.result);decode();render()}setInterval(()=>{if(dirty){dirty=0;db.transaction('s','readwrite').objectStore('s').put(P,'p')}},1500)}};
render();loadKit();

const KBL=[['KeyZ','z',90,0],['KeyS','s',83,1],['KeyX','x',88,2],['KeyD','d',68,3],['KeyC','c',67,4],['KeyV','v',86,5],['KeyG','g',71,6],['KeyB','b',66,7],['KeyH','h',72,8],['KeyN','n',78,9],['KeyJ','j',74,10],['KeyM','m',77,11],['Comma',',',188,12],['KeyL','l',76,13],['Period','.',190,14],['Semicolon',';',186,15],['Slash','/',191,16],['KeyQ','q',81,12],['Digit2','2',50,13],['KeyW','w',87,14],['Digit3','3',51,15],['KeyE','e',69,16],['KeyR','r',82,17],['Digit5','5',53,18],['KeyT','t',84,19],['Digit6','6',54,20],['KeyY','y',89,21],['Digit7','7',55,22],['KeyU','u',85,23],['KeyI','i',73,24],['Digit9','9',57,25],['KeyO','o',79,26],['Digit0','0',48,27],['KeyP','p',80,28],['BracketLeft','[',219,29],['Equal','=',187,30],['BracketRight',']',221,31]];
const KB1={},KB2={},KB3={},kbDown=new Map(),NM='C C# D D# E F F# G G# A A# B'.split(' ');KBL.forEach(([c,k,n,o])=>{KB1[c]=o;KB2[k]=o;KB3[n]=o});
const kbOff=e=>{let o=KB1[e.code];if(o==null)o=KB2[(e.key||'').toLowerCase()];if(o==null)o=KB3[e.keyCode];return o};
const kbKey=m=>document.querySelector('.pk[data-m="'+m+'"]'),kbId=e=>e.code||e.key||String(e.keyCode);
let kbRecordClock={step:-1,at:0};
function kbRecordMark(local,at){kbRecordClock={step:Number.isFinite(local)?local:-1,at:Number.isFinite(at)?at:performance.now(),unit:Math.max(.001,sd())}}
function kbRecordPosition(){if(!timer||kbRecordClock.step<0)return null;return Math.max(0,kbRecordClock.step+Math.max(0,(performance.now()-kbRecordClock.at)/1000)/(kbRecordClock.unit||Math.max(.001,sd())))}
function kbRecordStart(id,channel,pitches){
 if(!kbRec||!timer)return null;const at=kbRecordPosition();if(at==null)return null;
 const patternIndex=pat,limit=steps(patternIndex),start=Math.max(0,Math.round(at)),pattern=P.pats[patternIndex],arr=pattern[channel]||(pattern[channel]=[]),created=[];
 snap();pitches.forEach(note=>{if(note<0||note>127)return;const item=[start,note,1,.9];arr.push(item);created.push(item)});
 if(!created.length)return null;grow(start);dirty=1;render();
 return{patternIndex,channel,limit,start,notes:created};
}
function kbUp(id){const d=kbDown.get(id);if(!d)return;kbDown.delete(id);if(d.record) {const at=kbRecordPosition(),end=at==null?d.record.start+1:Math.max(d.record.start+1,Math.round(at)),maxEnd=P.free?end:Math.min(d.record.limit,end);d.record.notes.forEach(note=>{note[2]=Math.max(1,maxEnd-d.record.start)});dirty=1;if(d.record.patternIndex===pat&&d.record.channel===sel)render()}d.stop();const kk=kbKey(d.m);kk&&kk.classList.remove('dn')}
function kbReleaseAll(){[...kbDown.keys()].forEach(kbUp)}
function kbOnKey(e){const c=P.ch[sel];if(!kbOn||tab!='Notes'||!c||drum(c)||c.type=='audio'||e.ctrlKey||e.metaKey||e.altKey)return;const tg=e.target,tn=tg&&tg.tagName;if(tn=='TEXTAREA'||tn=='SELECT'||(tn=='INPUT'&&!['range','checkbox','button'].includes(tg.type)))return;
 const ak=e.code=='ArrowUp'||e.code=='ArrowDown'||e.keyCode==38||e.keyCode==40;
 if(ak&&tn!='INPUT'){e.preventDefault();if(e.repeat)return;oct=Math.max(-4,Math.min(5,oct+((e.code=='ArrowUp'||e.keyCode==38)?1:-1)));prScroll.y=null;render();return}
 const o=kbOff(e);if(o==null)return;e.preventDefault();const id=kbId(e);if(e.repeat||kbDown.has(id))return;
 let m=(c.base||0)+12*oct+o+(P.kt|0);if(P.sl)m=snapScale(m);if(m<0||m>127)return;ctx();const cm=chordOf(m).filter(x=>x>=0&&x<=127),ss=cm.map(x=>holdVoice(G,sel,x,.85));
 const record=kbRec?kbRecordStart(id,sel,cm):null;kbDown.set(id,{m,record,stop:()=>ss.forEach(f=>f())});
 const kk=kbKey(m);kk&&kk.classList.add('dn');const ki=$('kbi');if(ki)ki.textContent=(e.key||e.code)+' → '+NM[m%12]+(Math.floor(m/12)-1)}
window.kbRecordMark=kbRecordMark;window.kbReleaseAll=kbReleaseAll;
addEventListener('keydown',kbOnKey,true);
addEventListener('keyup',e=>kbUp(kbId(e)),true);
addEventListener('blur',kbReleaseAll);
document.addEventListener('visibilitychange',()=>{if(document.hidden)kbReleaseAll()});

// Native (Android dispatchKeyEvent) path for OTG keyboards, plus telling the app shell when to capture keys
function kbNative(down,k){const e={code:'',key:k,keyCode:0,repeat:false,ctrlKey:false,metaKey:false,altKey:false,target:document.body,preventDefault(){}};
 if(k=='up'||k=='down'){if(down){e.code=k=='up'?'ArrowUp':'ArrowDown';e.key='';kbOnKey(e)}return}
 if(down)kbOnKey(e);else kbUp(kbId(e))}
let kbWas=null;function kbSync(){const c=P.ch[sel],ae=document.activeElement,tn=ae&&ae.tagName,typing=tn=='TEXTAREA'||tn=='SELECT'||(tn=='INPUT'&&!['range','checkbox','button'].includes(ae.type)),
 want=!!(kbOn&&tab=='Notes'&&c&&!drum(c)&&c.type!='audio'&&!typing&&$('ed').hidden);if(want!==kbWas&&window.Android&&Android.kbWant){kbWas=want;try{Android.kbWant(want)}catch(e){}}}
setInterval(kbSync,250);addEventListener('focusin',kbSync);addEventListener('focusout',kbSync);

// Shortcuts: Space play/stop, Ctrl+Z undo, Ctrl+Y / Ctrl+Shift+Z redo
const kbTextTarget=tg=>{const tn=tg&&tg.tagName;return tn=='TEXTAREA'||tn=='SELECT'||(tn=='INPUT'&&!['range','checkbox','button'].includes(tg.type))};
addEventListener('keydown',e=>{if(kbTextTarget(e.target))return;
 if((e.ctrlKey||e.metaKey)&&!e.altKey){const k=(e.key||'').toLowerCase();if(k=='z'||k=='y'){e.preventDefault();$(k=='y'||e.shiftKey?'redo':'undo').click()}return}
 if(e.code=='Space'||e.key==' '){e.preventDefault();if(!e.repeat)$('play').click()}},true);
addEventListener('keyup',e=>{if(!kbTextTarget(e.target)&&(e.code=='Space'||e.key==' '))e.preventDefault()},true);
addEventListener('change',e=>{if(e.target.tagName=='SELECT')e.target.blur()});
let taps=[];$('tap').onclick=()=>{const n=Date.now();if(taps.length&&n-taps[taps.length-1]>2000)taps=[];taps.push(n);taps=taps.slice(-8);if(taps.length>1){const d=(taps[taps.length-1]-taps[0])/(taps.length-1);P.bpm=Math.max(40,Math.min(240,Math.round(60000/d)));$('bpm').value=P.bpm;mix();dirty=1}};
gqInit();
