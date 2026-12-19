/* RC73 export profiles: reusable render settings mapped onto the existing export dialog. */
(()=>{
 const profiles=[
  {name:'Master WAV · 24-bit',fmt:'wav',sr:44100,depth:'24',kbps:192,mono:false,dither:true,cut:true,what:'song'},
  {name:'High-resolution WAV · 32-bit float',fmt:'wav',sr:48000,depth:'32f',kbps:192,mono:false,dither:false,cut:true,what:'song'},
  {name:'FLAC · 24-bit',fmt:'flac',sr:44100,depth:'24',kbps:192,mono:false,dither:true,cut:true,what:'song'},
  {name:'MP3 preview · 192 kbps',fmt:'mp3',sr:44100,depth:'16',kbps:192,mono:false,dither:true,cut:true,what:'song'},
  {name:'Mono reference · WAV',fmt:'wav',sr:44100,depth:'16',kbps:192,mono:true,dither:true,cut:true,what:'song'}
 ];
 function open(){const p=GemUX.panel('Export profiles','Choose a useful starting configuration, then open the regular export window to review the range and format before rendering.');profiles.forEach(x=>{const r=GemUX.row();r.append(GemUX.text('b',x.name),GemUX.btn('Use profile',()=>{Object.assign(XO,x);p.close();exportDlg();GemUX.toast('Export settings loaded. Review before exporting.','good')},{primary:true}));p.body.append(r)});}
 window.GemExportProfiles={open,profiles};const b=GemUX.btn('Export profiles',open,{title:'Load a common export configuration'});b.dataset.rc73='1';$('tabs').append(b);
})();
