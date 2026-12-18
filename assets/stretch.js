// Looproom sample processing API. Heavy PCM calculations run in native/sample_dsp.c via WASM.
(function(root){
async function process(chans,sr,S,semi){
  S=S||1;semi=semi||0;
  const pitch=Math.abs(semi)>1e-4?Math.pow(2,semi/12):1;
  if(pitch!==1){const stretched=await root.SampleDSP.timeStretch(chans,S*pitch);return root.SampleDSP.resample(stretched,pitch)}
  if(Math.abs(S-1)>1e-4)return root.SampleDSP.timeStretch(chans,S);
  return chans.map(a=>Float32Array.from(a));
}
const API={
  timeStretch:(chans,S)=>root.SampleDSP.timeStretch(chans,S),
  resample:(chans,r)=>root.SampleDSP.resample(chans,r),
  process,
  detectBPM:(chans,sr)=>root.SampleDSP.detectBPM(chans,sr)
};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else root.Stretch=API;
})(typeof self!=='undefined'?self:this);
