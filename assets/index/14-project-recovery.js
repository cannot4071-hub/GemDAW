/* RC73 recovery snapshots. The regular IndexedDB autosave remains the primary save path. */
(()=>{
  const KEY='gemdaw.rc73.recovery.v1',META='gemdaw.rc73.recovery.meta';let last='',ready=false;
  const serial=()=>{try{return JSON.stringify(P)}catch(e){return''}};
  const store=()=>{if(!ready||!P||!P.ch)return;const value=serial();if(!value||value===last)return;last=value;try{if(value.length>1700000){GemUX.toast('Recovery snapshot skipped: embedded media exceeds the browser safety limit. The main project autosave remains active.','error');return}localStorage.setItem(KEY,value);localStorage.setItem(META,JSON.stringify({at:Date.now(),length:value.length,version:73}));}catch(e){GemUX.toast('Recovery storage is full; the normal project autosave is still active.','error')}};
  function offer(){let data,meta;try{data=localStorage.getItem(KEY);meta=JSON.parse(localStorage.getItem(META)||'null')}catch(e){}if(!data||!meta||Date.now()-meta.at>7*86400000)return;
    const current=serial();if(!current||current===data)return;
    const p=GemUX.panel('Project recovery','A local safety snapshot is available. The normal on-device autosave is kept separately.');
    p.body.append(GemUX.text('p','Snapshot from '+new Date(meta.at).toLocaleString()+'. Restore only if it contains the work you expected to keep.','gux-muted'));
    const actions=GemUX.row();actions.append(GemUX.btn('Restore snapshot',()=>{try{if(!confirm('Replace the currently open project with the recovery snapshot?'))return;ld(data);p.close();GemUX.toast('Recovery snapshot restored.','good')}catch(e){GemUX.toast('Could not restore the snapshot.','error')}} ,{primary:true}),GemUX.btn('Keep current project',()=>p.close()));p.body.append(actions);
  }
  setTimeout(()=>{ready=true;offer()},2600);setInterval(store,12000);addEventListener('pagehide',store);addEventListener('beforeunload',store);
  window.GemRecovery={save:store,clear:()=>{localStorage.removeItem(KEY);localStorage.removeItem(META);last='';GemUX.toast('Recovery snapshot cleared.','good')},info:()=>{try{return JSON.parse(localStorage.getItem(META)||'null')}catch(e){return null}}};
})();
