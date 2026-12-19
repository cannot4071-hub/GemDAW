/* RC73 discoverable shortcut reference; only documents shortcuts actually wired in the app. */
(()=>{
 const rows=[['Space','Play or stop'],['Ctrl / Cmd + Z','Undo'],['Ctrl / Cmd + Y','Redo'],['Ctrl / Cmd + Shift + Z','Redo'],['Ctrl / Cmd + K','Open command palette'],['Z–M','Play keyboard notes in the piano roll'],['Q–P','Play the upper keyboard row in the piano roll'],['Arrow Up / Down','Change piano-roll octave'],['Escape','Close an open panel'],['?','Open this guide']];
 function open(){const p=GemUX.panel('Keyboard shortcuts','Shortcuts are context-aware. Text fields keep their normal typing behavior.');const box=GemUX.section('Available shortcuts');rows.forEach(([k,d])=>{const r=GemUX.row();const a=GemUX.text('b',k);a.style.minWidth='170px';r.append(a,GemUX.text('span',d,'gux-muted'));box.append(r)});p.body.append(box);p.body.append(GemUX.text('p','External MIDI and USB keyboard input are handled separately from these application shortcuts.','gux-muted'))}
 window.GemShortcutGuide={open,rows};const b=GemUX.btn('Help',open,{title:'Keyboard shortcut guide'});b.dataset.rc73='1';$('tabs').append(b);
 const typing=e=>{const t=e.target;return t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'||t.isContentEditable)};
 addEventListener('keydown',e=>{if(e.key==='?'&&!typing(e)){e.preventDefault();open()}});
})();
