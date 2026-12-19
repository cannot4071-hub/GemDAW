/* RC73 arrangement markers: named song positions with jump, rename and delete actions. */
(()=>{
 const list=()=>Array.isArray(P.markers)?P.markers:(P.markers=[]);
 const stepNow=()=>Math.max(0,Math.round((typeof cue==='number'?cue:0)));
 const barText=s=>'Bar '+(Math.floor(s/16)+1)+' · beat '+(Math.floor(s%16/4)+1);
 function add(){const name=prompt('Marker name','Verse');if(name==null||!name.trim())return;const s=stepNow();snap();list().push({name:name.trim(),step:s,id:'m'+Date.now()});list().sort((a,b)=>a.step-b.step);dirty=1;GemUX.toast('Marker added at '+barText(s)+'.','good')}
 function open(){const p=GemUX.panel('Arrangement markers','Markers are saved inside the project and use the song timeline grid.');const top=GemUX.row();top.append(GemUX.text('span','Cursor: '+barText(stepNow()),'gux-muted'),GemUX.btn('Add at cursor',add,{primary:true}),GemUX.btn('Add at bar 1',()=>{const name=prompt('Marker name','Intro');if(name&&name.trim()){snap();list().push({name:name.trim(),step:0,id:'m'+Date.now()});list().sort((a,b)=>a.step-b.step);dirty=1;draw()}}));p.body.append(top);const out=GemUX.section('Markers');p.body.append(out);
  function draw(){out.replaceChildren(GemUX.text('h3','Markers'));if(!list().length){out.append(GemUX.text('p','No markers yet. Add one at the current song cursor.','gux-muted'));return}list().sort((a,b)=>a.step-b.step).forEach((m,i)=>{const r=GemUX.row();r.append(GemUX.text('b',m.name),GemUX.text('span',barText(m.step),'gux-muted'));r.append(GemUX.btn('Go',()=>{song=true;tab='Song';cue=m.step;stop();render();p.close()}));r.append(GemUX.btn('Rename',()=>{const n=prompt('Marker name',m.name);if(n&&n.trim()){snap();m.name=n.trim();dirty=1;draw()}}));r.append(GemUX.btn('Delete',()=>{snap();list().splice(i,1);dirty=1;draw()}));out.append(r)})}draw()}
 window.GemMarkers={open,add,list};const b=GemUX.btn('Markers',open,{title:'Manage arrangement markers'});b.dataset.rc73='1';$('tabs').append(b);
})();
