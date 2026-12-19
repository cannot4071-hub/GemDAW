/* RC73 contextual workflow guide: concise next-step hints without blocking the creative flow. */
(()=>{
 const guides={
  Beat:[['Build a groove','Choose a drum pattern, tap cells to place hits, then use Fill and Shift to shape repetition.'],['Shape dynamics','Select a drum channel and edit its velocity lane so every hit does not land at the same strength.'],['Arrange the idea','Switch to Song mode and place pattern clips on the timeline.']],
  Notes:[['Start a phrase','Select an instrument track, choose a piano-roll pattern, then draw notes on the grid.'],['Make it feel played','Use MIDI Humanizer with small timing and velocity ranges; keep the result undoable.'],['Add expression','Edit note lengths and velocities, then audition the phrase while the loop is enabled.']],
  Song:[['Build sections','Use markers to label Intro, Verse, Chorus and other song sections.'],['Edit safely','Move clips, trim their edges, split them, and use Undo to reverse mistakes.'],['Prepare a mix','Switch to Mix to balance levels and pan before rendering.']],
  Mix:[['Balance first','Set track levels and pan before adding strong processing.'],['Use recall points','Save a mixer scene before making a large change so you can compare later.'],['Check the master','Watch the master waveform and avoid sustained clipping.']],
  Browser:[['Preview before adding','Audition samples before adding them to the rack. Favorites and recent items help narrow the library.'],['Keep the rack useful','Add only sounds you intend to use, then mute or group tracks to manage larger sessions.']],
  File:[['Save a working copy','Export the project file before a major change and keep a recovery checkpoint.'],['Render a review','Choose an export profile, check the format and sample rate, then render.'],['Check project health','Run the project integrity report before sharing a session.']]
 };
 function open(){const p=GemUX.panel('Workflow guide','Practical next steps for the current workspace: '+tab+'.');const a=guides[tab]||guides.Beat;a.forEach((x,i)=>{const s=GemUX.section('Step '+(i+1)+' · '+x[0]);s.append(GemUX.text('p',x[1],'gux-muted'));p.body.append(s)});p.body.append(GemUX.btn('Open command palette',()=>{p.close();GemCommandPalette.open()}))}
 window.GemWorkflowGuide={open,guides};const b=GemUX.btn('Guide',open,{title:'Contextual workflow guide'});b.dataset.rc73='1';$('tabs').append(b);
})();
