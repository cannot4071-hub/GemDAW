/* GemBass - monophonic bass synthesizer for GemDAW.
 * Three independently switchable oscillators, a plucked resonant low-pass,
 * amplitude and filter envelopes, glide, soft saturation and three-band EQ.
 * Standalone WebAssembly instrument: no samples, imports or external runtime.
 */
#include <math.h>
#include <stdint.h>

#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(n)))
#else
#define EXPORT(n)
#endif

#define NP 17
#define MAXN 512
#define PI 3.14159265358979323846f
#define TAU 6.28318530717958647692f
#define LV 0.42f

enum {
  P_SAW, P_SQUARE, P_SUB,
  P_BASS, P_MID, P_TREBLE,
  P_CUTOFF, P_RESONANCE, P_PLUCK, P_FILTER_DECAY,
  P_ATTACK, P_DECAY, P_SUSTAIN, P_RELEASE,
  P_DRIVE, P_GLIDE, P_LEVEL
};

static const float DEF[NP] = {
  1.f, 1.f, 1.f, .5f, .5f, .5f,
  .48f, .18f, .50f, .34f,
  .08f, .55f, .66f, .32f,
  .10f, .66f, .85f
};

typedef struct { float b0,b1,b2,a1,a2,z1,z2; } BQ;
static BQ eqBass, eqMid, eqTreble;
static float P[NP], sr=48000.f;
static float outL[MAXN], outR[MAXN];
static int dirty=1;
static float sBass,sMid,sTreble;
static float bassSmooth,eqSmooth;
static float phaseSaw,phaseSquare,phaseSub;
static float freq=55.f,targetFreq=55.f,glideStep=1.f;
static int glideLeft=0;
static int keys[32],keyCount=0;
static float keyVel[32];
static unsigned long sampleClock=0,lastOnClock=~0ul;
static int stage=0; /* 0 off, 1 attack, 2 decay, 3 sustain, 4 release */
static float amp=0.f,ampSmooth=0.f,filterEnv=0.f,clickEnv=0.f,noteVelocity=.9f;
static float attackStep=0.f,decayK=1.f,releaseK=1.f,filterDecayK=1.f;
static float filterG=0.f,filterK=1.f,filterA1=1.f,filterA2=0.f,filterA3=0.f;
static float ic1eq=0.f,ic2eq=0.f;
static float cutoffBase=900.f,resonanceQ=1.f,pluck=0.f,drive=0.f,level=1.f,glideTime=.08f;
static uint32_t noiseSeed=0x6d2b79f5u;
static float noisePrev=0.f;
static float targetBass=0.f,targetMid=0.f,targetTreble=0.f;

static float clampf(float x,float a,float b){return x<a?a:x>b?b:x;}
static float hz(int n){return 440.f*exp2f(((float)n-69.f)/12.f);}
static float flushf(float x){return fabsf(x)<1e-20f?0.f:x;}
static float softclip(float x){x=clampf(x,-3.f,3.f);return x*(27.f+x*x)/(27.f+9.f*x*x);}
static float rand_bipolar(void){uint32_t x=noiseSeed;x^=x<<13;x^=x>>17;x^=x<<5;noiseSeed=x;return (float)(int32_t)x*(1.f/2147483648.f);}

static float poly_blep(float t,float dt){
  if(dt<=0.f)return 0.f;
  if(t<dt){t/=dt;return t+t-t*t-1.f;}
  if(t>1.f-dt){t=(t-1.f)/dt;return t*t+t+t+1.f;}
  return 0.f;
}
static float osc_saw(float *phase,float f){
  float dt=clampf(f/sr,0.f,.45f),t=*phase,y=2.f*t-1.f-poly_blep(t,dt);
  t+=dt;if(t>=1.f)t-=1.f;*phase=t;return y;
}
static float osc_square(float *phase,float f){
  float dt=clampf(f/sr,0.f,.45f),t=*phase,y=(t<.5f?1.f:-1.f)+poly_blep(t,dt)-poly_blep(t<.5f?t+.5f:t-.5f,dt);
  t+=dt;if(t>=1.f)t-=1.f;*phase=t;return y;
}
static float osc_sine(float *phase,float f){
  float y=sinf(TAU*(*phase));*phase+=f/sr;if(*phase>=1.f)*phase-=1.f;return y;
}

static void bq_peaking(BQ *b,float f,float q,float db){
  float A=powf(10.f,db/40.f),w=TAU*clampf(f,10.f,.45f*sr)/sr,c=cosf(w),s=sinf(w),al=s/(2.f*fmaxf(.05f,q));
  float a0=1.f+al/A;
  b->b0=(1.f+al*A)/a0;b->b1=(-2.f*c)/a0;b->b2=(1.f-al*A)/a0;
  b->a1=(-2.f*c)/a0;b->a2=(1.f-al/A)/a0;
}
static void bq_shelf(BQ *b,float f,float db,int high){
  float A=powf(10.f,db/40.f),w=TAU*clampf(f,10.f,.45f*sr)/sr,c=cosf(w),s=sinf(w);
  float sq=2.f*sqrtf(A)*(s*.70710678118f),b0,b1,b2,a0,a1,a2;
  if(!high){
    b0=A*((A+1.f)-(A-1.f)*c+sq);b1=2.f*A*((A-1.f)-(A+1.f)*c);b2=A*((A+1.f)-(A-1.f)*c-sq);
    a0=(A+1.f)+(A-1.f)*c+sq;a1=-2.f*((A-1.f)+(A+1.f)*c);a2=(A+1.f)+(A-1.f)*c-sq;
  }else{
    b0=A*((A+1.f)+(A-1.f)*c+sq);b1=-2.f*A*((A-1.f)+(A+1.f)*c);b2=A*((A+1.f)+(A-1.f)*c-sq);
    a0=(A+1.f)-(A-1.f)*c+sq;a1=2.f*((A-1.f)-(A+1.f)*c);a2=(A+1.f)-(A-1.f)*c-sq;
  }
  b->b0=b0/a0;b->b1=b1/a0;b->b2=b2/a0;b->a1=a1/a0;b->a2=a2/a0;
}
static float bq_run(BQ *b,float x){float y=b->b0*x+b->z1;b->z1=b->b1*x-b->a1*y+b->z2;b->z2=b->b2*x-b->a2*y;return flushf(y);}
static void eq_coeffs(void){
  bq_shelf(&eqBass,110.f,sBass,0);
  bq_peaking(&eqMid,850.f,.8f,sMid);
  bq_shelf(&eqTreble,3200.f,sTreble,1);
}
static void filter_coeffs(float cutoff,float q){
  float g=tanf(PI*clampf(cutoff,35.f,.44f*sr)/sr);
  filterK=1.f/fmaxf(.5f,q);filterG=g;
  filterA1=1.f/(1.f+g*(g+filterK));filterA2=g*filterA1;filterA3=g*filterA2;
}
static float lowpass(float x){
  float v3=x-ic2eq,v1=filterA1*ic1eq+filterA2*v3,v2=ic2eq+filterA2*ic1eq+filterA3*v3;
  ic1eq=2.f*v1-ic1eq;ic2eq=2.f*v2-ic2eq;return flushf(v2);
}
static void set_pitch(float n,int glide){
  targetFreq=hz((int)n);
  if(!glide||glideTime<.001f){freq=targetFreq;glideLeft=0;glideStep=1.f;}
  else{glideLeft=(int)(glideTime*sr);if(glideLeft<1)glideLeft=1;glideStep=expf(logf(targetFreq/fmaxf(1.f,freq))/(float)glideLeft);}
}
static void start_note(int n,float vel){
  set_pitch((float)n,stage!=0);if(stage==0){amp=0.f;ampSmooth=0.f;}
  noteVelocity=clampf(vel,0.f,1.f);stage=1;clickEnv=1.f;filterEnv=1.f;noisePrev=0.f;
}
static void begin_release(void){if(stage&&stage!=4)stage=4;}
static void remove_key(int at){int j;for(j=at;j<keyCount-1;j++){keys[j]=keys[j+1];keyVel[j]=keyVel[j+1];}if(keyCount>0)keyCount--;}

EXPORT("l") float *bass_l(void){return outL;}
EXPORT("r") float *bass_r(void){return outR;}
EXPORT("init") void bass_init(float rate){
  int i;sr=rate>8000.f?rate:48000.f;
  for(i=0;i<NP;i++)P[i]=DEF[i];
  keyCount=0;sampleClock=0;lastOnClock=~0ul;stage=0;amp=ampSmooth=filterEnv=clickEnv=0.f;
  phaseSaw=phaseSquare=phaseSub=0.f;freq=targetFreq=55.f;glideLeft=0;glideStep=1.f;
  ic1eq=ic2eq=0.f;eqBass.z1=eqBass.z2=eqMid.z1=eqMid.z2=eqTreble.z1=eqTreble.z2=0.f;
  noiseSeed=0x6d2b79f5u;noisePrev=0.f;sBass=sMid=sTreble=0.f;dirty=1;
  bassSmooth=1.f-expf(-1.f/(.0025f*sr));eqSmooth=1.f-expf(-1.f/(.018f*sr));
  for(i=0;i<MAXN;i++)outL[i]=outR[i]=0.f;
  /* apply() fills derived parameter values and filter coefficients */
  targetBass=targetMid=targetTreble=0.f;eq_coeffs();filter_coeffs(900.f,1.f);
}
EXPORT("set") void bass_set(int i,float v){if(i<0||i>=NP||v!=v)return;P[i]=clampf(v,0.f,1.f);dirty=1;}
EXPORT("get") float bass_get(int i){return i>=0&&i<NP?P[i]:0.f;}
EXPORT("nparams") int bass_nparams(void){return NP;}
EXPORT("active") int bass_active(void){return stage!=0;}
EXPORT("apply") void bass_apply(void){
  targetBass=(P[P_BASS]-.5f)*30.f;targetMid=(P[P_MID]-.5f)*24.f;targetTreble=(P[P_TREBLE]-.5f)*30.f;
  cutoffBase=55.f*powf(160.f,P[P_CUTOFF]);
  resonanceQ=.65f+11.f*P[P_RESONANCE]*P[P_RESONANCE];
  pluck=8.f*P[P_PLUCK];
  {float tau=.025f*powf(45.f,P[P_FILTER_DECAY]);filterDecayK=expf(-1.f/(tau*sr));}
  {float tau=.002f*powf(1000.f,P[P_ATTACK]);attackStep=1.f/(tau*sr);}
  {float tau=.03f*powf(200.f,P[P_DECAY]);decayK=expf(-1.f/(tau*sr));}
  {float tau=.004f*powf(750.f,P[P_RELEASE]);releaseK=expf(-1.f/(tau*sr));}
  drive=P[P_DRIVE];glideTime=.005f*powf(50.f,P[P_GLIDE]);level=P[P_LEVEL];
  dirty=0;
}
EXPORT("jump") void bass_jump(void){
  sBass=targetBass;sMid=targetMid;sTreble=targetTreble;eq_coeffs();
  filter_coeffs(cutoffBase*(1.f+pluck*filterEnv),resonanceQ);
}
EXPORT("note_on") void bass_note_on(int note,float vel){
  int i,had=keyCount;note=(int)clampf((float)note,0.f,127.f);vel=clampf(vel,0.f,1.f);
  if(lastOnClock==sampleClock&&keyCount>0){
    /* Chords struck on the same sample resolve to their lowest note. */
    if(note<keys[keyCount-1]){keys[keyCount-1]=note;keyVel[keyCount-1]=vel;noteVelocity=vel;set_pitch((float)note,stage!=0);}
    return;
  }
  lastOnClock=sampleClock;
  for(i=0;i<keyCount;i++)if(keys[i]==note)remove_key(i);
  if(keyCount>=32)remove_key(0);
  keys[keyCount]=note;keyVel[keyCount]=vel;keyCount++;
  if(had==0)start_note(note,vel);else{noteVelocity=vel;set_pitch((float)note,1);}
}
EXPORT("note_off") void bass_note_off(int note){
  int i,wasTop=-1;for(i=keyCount-1;i>=0;i--)if(keys[i]==note){wasTop=i;break;}
  if(wasTop<0)return;
  {int top=(wasTop==keyCount-1);remove_key(wasTop);
    if(top){if(keyCount>0){noteVelocity=keyVel[keyCount-1];set_pitch((float)keys[keyCount-1],1);}else begin_release();}}
}
EXPORT("all_off") void bass_all_off(void){keyCount=0;begin_release();}

EXPORT("process") void bass_process(int n){
  int i;if(n>MAXN)n=MAXN;if(n<1)return;if(dirty)bass_apply();
  for(i=0;i<n;i++){
    float env,cut,sa=0.f,sq=0.f,sub=0.f,mix=0.f,noise,driveGain,y;
    if(glideLeft>0){freq*=glideStep;if(--glideLeft==0)freq=targetFreq;}
    if(stage==1){amp+=attackStep;if(amp>=1.f){amp=1.f;stage=2;}}
    else if(stage==2){float sus=P[P_SUSTAIN];amp=sus+(amp-sus)*decayK;if(amp<=sus+.0001f){amp=sus;stage=3;}}
    else if(stage==4){amp*=releaseK;if(amp<.00008f){amp=0.f;stage=0;}}
    ampSmooth+=(amp-ampSmooth)*bassSmooth;env=filterEnv;
    filterEnv*=filterDecayK;if(filterEnv<.0001f)filterEnv=0.f;
    if(P[P_SAW]>.5f)sa=osc_saw(&phaseSaw,freq*.999711f);
    else{phaseSaw+=freq*.999711f/sr;if(phaseSaw>=1.f)phaseSaw-=1.f;}
    if(P[P_SQUARE]>.5f)sq=osc_square(&phaseSquare,freq*1.000347f);
    else{phaseSquare+=freq*1.000347f/sr;if(phaseSquare>=1.f)phaseSquare-=1.f;}
    if(P[P_SUB]>.5f)sub=osc_sine(&phaseSub,freq*.5f);
    else{phaseSub+=freq*.5f/sr;if(phaseSub>=1.f)phaseSub-=1.f;}
    if(P[P_SAW]>.5f)mix+=.40f*sa;
    if(P[P_SQUARE]>.5f)mix+=.20f*sq;
    if(P[P_SUB]>.5f)mix+=.55f*sub;
    mix*=ampSmooth*LV*level*noteVelocity;
    /* A quiet, short broadband pick transient gives the note a defined front edge. */
    noise=rand_bipolar();{float hp=noise-noisePrev;noisePrev=noise;if(P[P_SAW]>.5f||P[P_SQUARE]>.5f||P[P_SUB]>.5f)mix+=hp*clickEnv*.014f*ampSmooth;}
    clickEnv*=.965f;
    cut=cutoffBase*(1.f+pluck*env);
    cut*=powf(2.f,((freq>0.f?69.f+12.f*log2f(freq/440.f):48.f)-48.f)/48.f);
    if((i&15)==0)filter_coeffs(cut,resonanceQ);
    y=lowpass(mix);
    driveGain=1.f+drive*5.f;y=softclip(y*driveGain)/(1.f+drive*1.1f);
    sBass+=(targetBass-sBass)*eqSmooth;sMid+=(targetMid-sMid)*eqSmooth;sTreble+=(targetTreble-sTreble)*eqSmooth;
    if((i&15)==0)eq_coeffs();
    y=bq_run(&eqBass,y);y=bq_run(&eqMid,y);y=bq_run(&eqTreble,y);
    y=clampf(y,-1.2f,1.2f);outL[i]=outR[i]=flushf(y);
    sampleClock++;
  }
}
