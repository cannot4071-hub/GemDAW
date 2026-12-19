/* RC73 shared interaction layer: compact panels, keyboard-safe inputs and non-blocking notices. */
(()=>{
  if(window.GemUX)return;
  const style=document.createElement('style');
  style.textContent=`
  .gux-shade{position:fixed;inset:0;z-index:80;background:#05090dcc;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box}
  .gux-panel{width:min(760px,96vw);max-height:92vh;display:flex;flex-direction:column;background:#18212b;border:1px solid #506071;box-shadow:0 14px 45px #000b;color:#e8edf2}
  .gux-head{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#111820;border-bottom:1px solid #354657;flex:none}
  .gux-head h2{font-size:15px;margin:0;font-weight:650;flex:1;min-width:0}
  .gux-sub{font-size:11px;color:#9aabba;margin:0;padding:7px 12px;border-bottom:1px solid #2a3948}
  .gux-body{overflow:auto;min-height:0;padding:10px;display:flex;flex-direction:column;gap:8px}
  .gux-section{border:1px solid #334454;padding:8px;background:#111922;display:flex;flex-direction:column;gap:7px}
  .gux-section h3{font-size:12px;letter-spacing:.4px;text-transform:uppercase;color:#ffbf58;margin:0}
  .gux-row{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
  .gux-row>label{flex:1;min-width:120px;color:#c6d1da;font-size:11px}
  .gux-row input[type=text],.gux-row input[type=number],.gux-row select,.gux-row textarea,.gux-body input[type=text],.gux-body input[type=number],.gux-body input[type=search],.gux-body select,.gux-body textarea{background:#0e151d;color:#e8edf2;border:1px solid #3a4c5e;padding:7px;min-width:0;box-sizing:border-box;font:inherit}
  .gux-row input[type=range]{flex:1;min-width:100px;accent-color:#ffb238}
  .gux-btn{background:#2c3948;color:#e8edf2;border:1px solid #45576a;padding:7px 10px;border-radius:2px;font:inherit;cursor:pointer;white-space:nowrap}
  .gux-btn.primary{background:#ffb238;color:#151b22;border-color:#ffb238;font-weight:700}
  .gux-btn.danger{background:#733b3b;border-color:#a55c5c}
  .gux-btn:disabled{opacity:.4;cursor:not-allowed}
  .gux-muted{font-size:11px;line-height:1.4;color:#9aabba;margin:0}
  .gux-kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px}
  .gux-kv>div{background:#0e151d;border:1px solid #334454;padding:7px;min-width:0}
  .gux-kv b{display:block;color:#ffbf58;font-size:15px;font-variant-numeric:tabular-nums}
  .gux-kv span{font-size:10px;color:#9aabba}
  .gux-toast-wrap{position:fixed;z-index:110;right:10px;bottom:10px;display:flex;flex-direction:column;gap:6px;pointer-events:none;max-width:min(360px,90vw)}
  .gux-toast{background:#111922;border:1px solid #506071;border-left:3px solid #ffb238;padding:8px 10px;color:#e8edf2;font-size:11px;box-shadow:0 5px 18px #0009}
  .gux-toast.error{border-left-color:#ff6b5e}.gux-toast.good{border-left-color:#7ad97a}
  .gux-list{display:flex;flex-direction:column;gap:3px}.gux-list>button{display:flex;align-items:center;gap:8px;text-align:left;white-space:normal}.gux-list>button span{flex:1;min-width:0}.gux-list small{color:#9aabba}
  .gux-tool-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:6px}.gux-tool-grid>.gux-btn{width:100%;min-height:34px;text-align:left;white-space:normal}
  @media(max-width:600px){.gux-shade{align-items:stretch;padding:0}.gux-panel{width:100%;max-height:100vh;border:0}.gux-body{padding:8px}.gux-head{padding:9px}}
  :where(html.oled) .gux-panel{background:#000;border-color:#555}
  :where(html.oled) .gux-head,:where(html.oled) .gux-section,:where(html.oled) .gux-kv>div{background:#080808}
  :where(html.oled) .gux-btn{background:#000;color:#e8edf2;border-color:#3c3c3c;box-shadow:inset 0 0 0 1px #3c3c3c}
  :where(html.oled) .gux-btn.primary{background:#ffb238;color:#151b22;border-color:#ffb238;box-shadow:none}
  :where(html.oled) .gux-btn.danger{background:#000;color:#ffaaa2;border-color:#a55c5c}
  :where(html.oled) .gux-row input,:where(html.oled) .gux-row select,:where(html.oled) .gux-row textarea,:where(html.oled) .gux-body input,:where(html.oled) .gux-body select,:where(html.oled) .gux-body textarea{background:#000;color:#e8edf2;border-color:#444;box-shadow:inset 0 0 0 1px #242424}
  :where(html.oled) .gux-toast{background:#000;border-color:#555}
  :where(html.oled) .gux-kv>div{border-color:#444}
  `;
  document.head.append(style);
  const toastWrap=document.createElement('div');toastWrap.className='gux-toast-wrap';document.body.append(toastWrap);
  const btn=(label,fn,opt={})=>{const b=document.createElement('button');b.className='gux-btn'+(opt.primary?' primary':'')+(opt.danger?' danger':'');b.type='button';b.textContent=label;if(opt.title)b.title=opt.title;if(opt.disabled)b.disabled=true;b.addEventListener('click',fn);return b};
  const tabButton=(label,fn,opt={})=>{const b=document.createElement('button');b.type='button';b.textContent=label;if(opt.title)b.title=opt.title;b.dataset.rc73='1';b.addEventListener('click',fn);return b};
  const section=(title)=>{const s=document.createElement('section');s.className='gux-section';if(title){const h=document.createElement('h3');h.textContent=title;s.append(h)}return s};
  const row=()=>{const r=document.createElement('div');r.className='gux-row';return r};
  const text=(tag,txt,cls)=>{const e=document.createElement(tag);e.textContent=txt;if(cls)e.className=cls;return e};
  const field=(label,value,kind='text',options={})=>{const r=row(),l=text('label',label),i=document.createElement(kind==='select'?'select':'input');if(kind!=='select')i.type=kind;i.value=value==null?'':value;if(options.min!=null)i.min=options.min;if(options.max!=null)i.max=options.max;if(options.step!=null)i.step=options.step;if(options.placeholder)i.placeholder=options.placeholder;if(options.options)options.options.forEach(x=>i.add(new Option(x[0],x[1])));r.append(l,i);return{row:r,input:i}};
  function panel(title,subtitle){
    const shade=document.createElement('div');shade.className='gux-shade';
    const box=document.createElement('div');box.className='gux-panel';
    const head=document.createElement('div');head.className='gux-head';head.append(text('h2',title));
    const body=document.createElement('div');body.className='gux-body';
    let closed=false;
    const remove=()=>{if(closed)return;closed=true;shade.remove();document.removeEventListener('keydown',esc,true)};
    const esc=e=>{if(e.key==='Escape'&&shade.isConnected)remove()};
    const close=btn('Close',remove);head.append(close);box.append(head);
    if(subtitle)box.append(text('p',subtitle,'gux-sub'));box.append(body);shade.append(box);
    shade.addEventListener('pointerdown',e=>{if(e.target===shade)remove()});
    document.addEventListener('keydown',esc,true);document.body.append(shade);
    return{shade,box,head,body,close:remove,button:btn,section,row,text,field};
  }
  function toast(message,type='info',duration=2600){const e=text('div',message,'gux-toast'+(type==='error'?' error':type==='good'?' good':''));toastWrap.append(e);setTimeout(()=>{e.style.opacity='0';setTimeout(()=>e.remove(),180)},duration);return e}
  window.GemUX={btn,tabButton,section,row,text,field,panel,toast,copy:value=>{try{navigator.clipboard.writeText(String(value)).then(()=>toast('Copied to clipboard.','good')).catch(()=>toast('Clipboard access is unavailable.','error'))}catch(e){toast('Clipboard access is unavailable.','error')}},safe:(fn)=>{try{return fn()}catch(e){console.error(e);toast(e.message||'Something went wrong.','error');return null}}};
})();
