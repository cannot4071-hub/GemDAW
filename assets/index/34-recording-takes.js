/* RC73 layered recording sets: each mic pass remains a separate source track and can be auditioned safely. */
(()=>{
 const groups=()=>Array.isArray(P.takeGroups)?P.takeGroups:(P.takeGroups=[]);
 const tracks=()=>P.ch.map((c,i)=>({c,i})).filter(x=>x.c.type==='audio'&&x.c.id);
 const byId=id=>P.ch.find(c=>c.id===id);
 function selectTake(group,id){
  if(!group||!group.ids.includes(id)||!byId(id))return;
  snap();group.active=id;
  group.ids.forEach(other=>{const c=byId(other);if(c)c.mute=other!==id});
  mix();dirty=1;render();GemUX.toast('Active take: '+(byId(id)?.name||'Audio track'),'good');
 }
 function create(name,ids){
  const valid=[...new Set(ids)].filter(id=>tracks().some(x=>x.c.id===id));
  if(!name.trim()||valid.length<2)return GemUX.toast('Name the take set and select at least two audio tracks.','error');
  snap();groups().push({id:'takes-'+Date.now(),name:name.trim(),ids:valid,active:valid[0],created:Date.now()});dirty=1;drawLater();GemUX.toast('Take set created. Existing recordings were not altered.','good');
 }
 let redraw=null;
 function drawLater(){if(redraw)redraw()}
 function open(){
  const p=GemUX.panel('Recording takes','Record each pass as a new audio lane, then group related passes and choose which one is active. Existing source clips remain intact.');
  const head=GemUX.section('Create a take set');const name=document.createElement('input');name.type='text';name.placeholder='Set name · e.g. Main vocal';name.style.width='100%';head.append(name);const checks=new Map();
  const pick=GemUX.section('Audio lanes');tracks().forEach(({c})=>{const row=GemUX.row(),box=document.createElement('input');box.type='checkbox';box.checked=false;checks.set(c.id,box);row.append(box,GemUX.text('label',c.name),GemUX.text('small',groups().some(g=>g.ids.includes(c.id))?'Already grouped':'Audio track','gux-muted'));pick.append(row)});
  head.append(pick,GemUX.btn('Create take set',()=>create(name.value,[...checks].filter(([,v])=>v.checked).map(([id])=>id)),{primary:true}));p.body.append(head);
  const out=GemUX.section('Saved take sets');p.body.append(out);
  const draw=()=>{out.replaceChildren(GemUX.text('h3','Saved take sets'));if(!groups().length){out.append(GemUX.text('p','No take sets yet. Record another pass, then select two or more audio tracks above.','gux-muted'));return}
   groups().forEach((g,i)=>{g.ids=g.ids.filter(id=>!!byId(id));const row=GemUX.row();row.append(GemUX.text('b',g.name),GemUX.text('span',g.ids.length+' lanes','gux-muted'));const detail=GemUX.section('');g.ids.forEach(id=>{const c=byId(id);if(!c)return;const r=GemUX.row();r.append(GemUX.text('span',c.name),GemUX.text('small',id===g.active?'Active take':c.mute?'Muted':'Audible','gux-muted'));r.append(GemUX.btn(id===g.active?'Active':'Use take',()=>selectTake(g,id),{primary:id===g.active,disabled:id===g.active}));detail.append(r)});
    row.append(GemUX.btn('Rename',()=>{const n=prompt('Take set name',g.name);if(n&&n.trim()){snap();g.name=n.trim();dirty=1;draw()}}));row.append(GemUX.btn('Show all',()=>{snap();g.ids.forEach(id=>{const c=byId(id);if(c)c.mute=false});g.active=null;mix();dirty=1;render();GemUX.toast('All takes in this set are audible.','good')}));row.append(GemUX.btn('Dissolve',()=>{if(!confirm('Remove this take set? The audio tracks and clips will remain.'))return;snap();groups().splice(i,1);dirty=1;draw()}));out.append(row,detail);
   });
  };
  redraw=draw;draw();const close=p.close;p.close=()=>{redraw=null;close()};const closeButton=p.head.querySelector('button');if(closeButton)closeButton.addEventListener('click',()=>{redraw=null});
 }
 window.GemTakeManager={open,create,selectTake};
 const b=GemUX.btn('Takes',open,{title:'Organise layered recording passes'});b.dataset.rc73='1';$('tabs').append(b);
})();
