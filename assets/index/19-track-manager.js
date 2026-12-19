/* RC73 track manager: track organisation and group actions. Browser remains the add-instrument workspace. */
(()=>{
 const groups=()=>[...new Set(P.ch.map(c=>c.group).filter(Boolean))].sort();
 const browserPlugins=[
  {id:'three',name:'3x-Gem',group:'Instruments',make:()=>mk('3x-Gem','3x',{base:48,vol:.4,rev:.2,osc:copy(OSC3)}),edit:i=>xgEdit(i)},
  {id:'x1987',name:'GEM-X1987',group:'Instruments',make:()=>mk('GEM-X1987','x1987',{base:60}),edit:i=>x7Edit(i)},
  {id:'m1',name:'Gemmie Slap M1',group:'Instruments',make:()=>mk('Slap M1','m1',{base:34})},
  {id:'dx10',name:'GEMMIE DX10',group:'Instruments',make:()=>mk('GEM DX10','dx10',{base:60,vol:.55,rev:.22})},
  {id:'bass',name:'GemBass',group:'Instruments',make:()=>mk('GemBass','gembass',{base:36,vol:.8,bass:BASSDEF.slice()}),edit:i=>bassEdit(i)},
  {id:'sine',name:'Synth sine',group:'Synths',make:()=>mk('Sine','sine',{base:60,vol:.45})},
  {id:'saw',name:'Synth saw',group:'Synths',make:()=>mk('Saw','sawtooth',{base:36,cut:.5})},
  {id:'square',name:'Synth square',group:'Synths',make:()=>mk('Square','square',{base:60,vol:.4})},
  {id:'triangle',name:'Synth triangle',group:'Synths',make:()=>mk('Triangle','triangle',{base:60,vol:.5})},
  {id:'pad',name:'Pad + chorus',group:'Synths',make:()=>mk('Pad','sine',{base:48,vol:.35,rev:.4,fx:{on:true,type:2,mix:.55,noise:.05,out:0,mono:false,speed:1}})}
 ];
 function refreshProject(){dirty=1;mix();render()}
 function addBrowserPlugin(id,refresh){const item=browserPlugins.find(x=>x.id===id);if(!item)return GemUX.toast('That Browser instrument is not available.','error');snap();const c=item.make();P.ch.push(c);sel=P.ch.length-1;P.nsel=sel;refreshProject();if(typeof refresh==='function')refresh();if(item.edit)item.edit(sel);GemUX.toast(item.name+' added to the project.','good');return c}
 function addBrowserKit(group,file,refresh){const id='kit:'+file;if(P.ch.some(c=>c.id===id||c.file===file&&c.kit===group))return GemUX.toast(file+' is already on the rack.','info');snap();P.ch.push(mk(group+(KALL[group]&&KALL[group][0]===file?'':' '+file),'sample',kitSound(group,file)));sel=P.ch.length-1;P.nsel=sel;refreshProject();if(typeof refresh==='function')refresh();GemUX.toast(file+' added to the project.','good');return P.ch[sel]}
 function addBrowserImport(kind){if(kind==='samples')return addDrums();if(kind==='soundfont')return sfImport(null)}
 function moveTrack(from,to){if(to<0||to>=P.ch.length||from<0||from>=P.ch.length||from===to)return;snap();const order=P.ch.map((_,i)=>i);const moved=order.splice(from,1)[0];order.splice(to,0,moved);P.ch=order.map(i=>P.ch[i]);P.pats=P.pats.map(pattern=>{const next={};order.forEach((oldIndex,newIndex)=>{if(pattern&&pattern[oldIndex]!=null)next[newIndex]=pattern[oldIndex]});return next});sel=to;P.nsel=to;dirty=1;mix();render();GemUX.toast('Track order updated.','good')}
 function duplicate(i){const c=P.ch[i];if(!c||c.type==='audio'||c.type==='sample'||drum(c))return GemUX.toast('This quick duplicate action is for instrument tracks.','error');snap();const n=copy(c);n.name=c.name+' copy';delete n.data;delete n.id;n.group=c.group||'';P.ch.push(n);const ni=P.ch.length-1;P.pats.forEach(p=>{if(p&&p[i])p[ni]=copy(p[i])});sel=ni;P.nsel=ni;dirty=1;mix();render();GemUX.toast('Instrument track duplicated.','good')}
 function open(){
  const p=GemUX.panel('Track manager','Organise existing tracks. Add instruments and samples from Browser.');
  const body=GemUX.section('Track list');p.body.append(body);
  function draw(){
   body.replaceChildren(GemUX.text('h3','Track list'));
   P.ch.forEach((c,i)=>{
    const r=GemUX.row();const name=document.createElement('b');name.textContent=(i+1)+'. '+c.name;name.style.flex='1';name.style.minWidth='110px';
    r.append(name,GemUX.text('span',c.type,'gux-muted'));
    r.append(GemUX.btn(i===sel?'Selected':'Select',()=>{sel=i;P.nsel=i;render();draw()}));
    r.append(GemUX.btn('↑',()=>{moveTrack(i,i-1);draw()},{disabled:i===0,title:'Move track up'}));
    r.append(GemUX.btn('↓',()=>{moveTrack(i,i+1);draw()},{disabled:i===P.ch.length-1,title:'Move track down'}));
    r.append(GemUX.btn('Rename',()=>{const n=prompt('Track name',c.name);if(n&&n.trim()){snap();c.name=n.trim();dirty=1;render();draw()}}));
    if(c.type!=='audio'&&c.type!=='sample'&&!drum(c))r.append(GemUX.btn('Duplicate',()=>{duplicate(i);draw()}));
    r.append(GemUX.btn(c.mute?'Unmute':'Mute',()=>{snap();c.mute=!c.mute;mix();dirty=1;render();draw()}));
    body.append(r);
    const g=GemUX.row(),label=document.createElement('label');label.textContent='Group';label.style.flex='0 0 75px';
    const select=document.createElement('select');select.add(new Option('Ungrouped',''));groups().forEach(x=>select.add(new Option(x,x)));select.value=c.group||'';
    const input=document.createElement('input');input.type='text';input.placeholder='New group';input.value=c.group||'';input.style.width='110px';
    const set=()=>{const value=input.value.trim()||select.value;if(value!==(c.group||'')){snap();c.group=value;dirty=1;draw()}};
    select.onchange=()=>{input.value=select.value;set()};input.onchange=set;g.append(label,select,input);body.append(g);
   });
   const acts=GemUX.section('Group actions');
   if(!groups().length)acts.append(GemUX.text('p','Assign a group name to one or more tracks to enable group actions.','gux-muted'));
   groups().forEach(group=>{
    const r=GemUX.row();r.append(GemUX.text('b',group),GemUX.text('span',P.ch.filter(c=>c.group===group).length+' tracks','gux-muted'));
    r.append(GemUX.btn('Mute group',()=>{snap();P.ch.forEach(c=>{if(c.group===group)c.mute=true});mix();dirty=1;render();draw()}));
    r.append(GemUX.btn('Unmute group',()=>{snap();P.ch.forEach(c=>{if(c.group===group)c.mute=false});mix();dirty=1;render();draw()}));
    r.append(GemUX.btn('Solo group',()=>{snap();P.ch.forEach(c=>{c.solo=c.group===group;if(c.group===group)c.mute=false});mix();dirty=1;render();draw()}));acts.append(r);
   });
   body.append(acts);
  }
  draw();window.GemTrackManager.refresh=draw;
 }

 window.GemTrackManager={open,addBrowserPlugin,addBrowserKit,addBrowserImport,duplicate,moveTrack,refresh:null};
 $('tracks').onclick=open;
 const obs=new MutationObserver(()=>{if(!window.P||!Array.isArray(P.ch))return;document.querySelectorAll('#view .row').forEach(r=>{const label=r.querySelector('.name');if(!label)return;const c=P.ch.find(x=>x.name===label.textContent&&x.color);if(c){r.style.setProperty('--c',c.color);label.style.borderLeftColor=c.color}});document.querySelectorAll('#view .strip').forEach((s,i)=>{const c=P.ch[i-1];if(i>0&&c&&c.color){s.style.setProperty('--c',c.color)}})});obs.observe($('view'),{childList:true,subtree:true});
})();
