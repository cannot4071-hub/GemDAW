/* Gem Blood Overdrive — Looproom native DSP.
 * Signal path: pre-band low-pass -> driven soft clip -> post low-pass -> output compensation.
 * Parameters 0..1: Pre Band, Color, Pre Amp, x100, Post Filter, Post Gain.
 */
#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(n)))
#else
#define EXPORT(n)
#endif
#define MAXN 512
static float L[MAXN], R[MAXN], FS=48000.0f;
static float P[6]={0.0f,0.5f,0.18f,0.0f,0.72f,0.82f};
static float preL=0,preR=0,postL=0,postR=0;
static float clampf(float x,float a,float b){return x<a?a:(x>b?b:x);}
static float lpcoef(float hz){float x=6.28318530718f*hz/FS;return clampf(x/(1.0f+x),0.00001f,0.99f);}
static float sat(float x){x=clampf(x,-4.0f,4.0f);return x*(27.0f+x*x)/(27.0f+9.0f*x*x);}
EXPORT("l") float *gem_l(void){return L;}
EXPORT("r") float *gem_r(void){return R;}
EXPORT("init") void gem_init(float sr){FS=sr>1000?sr:48000;preL=preR=postL=postR=0;}
EXPORT("set") void gem_set(int i,float v){if(i>=0&&i<6)P[i]=clampf(v,0,1);}
EXPORT("apply") void gem_apply(void){}
EXPORT("process") void gem_process(int n){
 float color=180.0f+P[1]*11820.0f;
 float preHz=18000.0f-P[0]*(18000.0f-color);
 float postHz=700.0f+P[4]*19300.0f;
 float a=lpcoef(preHz),b=lpcoef(postHz);
 float drive=1.0f+P[2]*19.0f;
 if(P[3]>.5f)drive*=100.0f;
 float makeup=0.25f+P[5]*1.25f;
 for(int i=0;i<n&&i<MAXN;i++){
   float x=L[i],y=R[i];
   preL+=a*(x-preL);preR+=a*(y-preR);
   /* Blend the pre-band path with the dry signal for progressively stronger filtering. */
   float u=x+(preL-x)*(0.12f+P[0]*0.88f);
   float v=y+(preR-y)*(0.12f+P[0]*0.88f);
   u=sat(u*drive);v=sat(v*drive);
   postL+=b*(u-postL);postR+=b*(v-postR);
   L[i]=clampf(postL*makeup,-1.0f,1.0f);
   R[i]=clampf(postR*makeup,-1.0f,1.0f);
 }
}
