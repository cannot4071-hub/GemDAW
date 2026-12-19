/* RC73 project hub: lightweight session identity, tempo and portable project note fields. */
(()=>{
  const meta=()=>P.meta||(P.meta={title:'Untitled session',notes:'',created:Date.now()});
  function open(){const m=meta(),p=GemUX.panel('Project hub','Keep project identity and the main session settings together.');
    const title=GemUX.field('Project name',m.title||'Untitled session');title.input.maxLength=80;
    const bpm=GemUX.field('Tempo (BPM)',P.bpm,'number',{min:40,max:240,step:.01});
    const bars=GemUX.field('Arrangement length (bars)',P.bars,'number',{min:1,max:512,step:1});
    const note= document.createElement('textarea');note.rows=5;note.value=m.notes||'';note.placeholder='Song idea, key, collaborators, mix notes…';note.style.width='100%';note.style.resize='vertical';
    p.body.append(title.row,bpm.row,bars.row,GemUX.text('label','Session notes'),note);
    const stats=GemUX.section('Session overview');stats.className+=' gux-section';stats.append(GemUX.text('p',P.ch.length+' channels · '+P.pats.length+' patterns · '+(P.clips||[]).length+' arrangement clips','gux-muted'));p.body.append(stats);
    p.body.append(GemUX.btn('Apply project settings',()=>{const v=+bpm.input.value,n=+bars.input.value;if(!title.input.value.trim()){GemUX.toast('Project name cannot be empty.','error');return}if(!(v>=40&&v<=240)||!(n>=1&&n<=512)){GemUX.toast('Check the tempo and arrangement length.','error');return}snap();m.title=title.input.value.trim();m.notes=note.value;P.bpm=Math.round(v*100)/100;P.bars=Math.round(n);m.updated=Date.now();dirty=1;mix();render();p.close();GemUX.toast('Project settings updated.','good')},{primary:true}));
    p.body.append(GemUX.btn('Save a named checkpoint',()=>{if(!Array.isArray(P.checkpoints))P.checkpoints=[];const name=prompt('Checkpoint name','Before next edit');if(name&&name.trim()){P.checkpoints.push({name:name.trim(),at:Date.now(),data:serialCheckpoint()});P.checkpoints=P.checkpoints.slice(-12);dirty=1;GemUX.toast('Checkpoint saved.','good')}}));
  }
  function serialCheckpoint(){const snapshot=JSON.parse(JSON.stringify(P));delete snapshot.checkpoints;return JSON.stringify(snapshot)}
  window.GemProjectHub={open,meta};
  const b=GemUX.btn('Project',open,{title:'Project settings and notes'});b.dataset.rc73='1';$('tabs').append(b);
})();
