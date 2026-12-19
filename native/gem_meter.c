/* GemDAW RC73 metering helpers. Input is copied into a bounded WASM work buffer. */
#define EXPORT(n) __attribute__((export_name(n)))
static float work[8192];
static float work_right[8192];
static float absf(float x){return x<0.0f?-x:x;}
static float clampf(float x,float a,float b){return x<a?a:(x>b?b:x);}
static double sqrt_approx(double q){if(q<=0.0)return 0.0;double x=q>1.0?q:1.0;int i;for(i=0;i<80;i++){double y=.5*(x+q/x);if(y==x)return y;x=y;}return x;}
EXPORT("data") float *meter_data(void){return work;}
EXPORT("data_right") float *meter_data_right(void){return work_right;}
EXPORT("capacity") int meter_capacity(void){return 8192;}
EXPORT("peak") float meter_peak(int n){int i;if(n<0)n=0;if(n>8192)n=8192;float p=0;for(i=0;i<n;i++){float a=absf(work[i]);if(a>p)p=a;}return p;}
EXPORT("peak_right") float meter_peak_right(int n){int i;if(n<0)n=0;if(n>8192)n=8192;float p=0;for(i=0;i<n;i++){float a=absf(work_right[i]);if(a>p)p=a;}return p;}
EXPORT("rms") float meter_rms(int n){int i;if(n<0)n=0;if(n>8192)n=8192;if(!n)return 0;double s=0;for(i=0;i<n;i++)s+=(double)work[i]*(double)work[i];return(float)sqrt_approx(s/(double)n);}
EXPORT("rms_right") float meter_rms_right(int n){int i;if(n<0)n=0;if(n>8192)n=8192;if(!n)return 0;double s=0;for(i=0;i<n;i++)s+=(double)work_right[i]*(double)work_right[i];return(float)sqrt_approx(s/(double)n);}
EXPORT("dc") float meter_dc(int n){int i;if(n<0)n=0;if(n>8192)n=8192;if(!n)return 0;double s=0;for(i=0;i<n;i++)s+=work[i];return(float)(s/(double)n);}
EXPORT("true_peak") float meter_true_peak(int n){int i;if(n<1)return 0;if(n>8192)n=8192;float p=absf(work[0]),prev=work[0];for(i=1;i<n;i++){float cur=work[i],a=absf(cur),b=absf((prev+cur)*.5f),c=absf(prev*.25f+cur*.75f),d=absf(prev*.75f+cur*.25f);if(a>p)p=a;if(b>p)p=b;if(c>p)p=c;if(d>p)p=d;prev=cur;}return p;}
EXPORT("true_peak_right") float meter_true_peak_right(int n){int i;if(n<1)return 0;if(n>8192)n=8192;float p=absf(work_right[0]),prev=work_right[0];for(i=1;i<n;i++){float cur=work_right[i],a=absf(cur),b=absf((prev+cur)*.5f),c=absf(prev*.25f+cur*.75f),d=absf(prev*.75f+cur*.25f);if(a>p)p=a;if(b>p)p=b;if(c>p)p=c;if(d>p)p=d;prev=cur;}return p;}
EXPORT("correlation") float meter_correlation(const float *l,const float *r,int n){int i;if(!l||!r||n<1)return 0;double ab=0,aa=0,bb=0;for(i=0;i<n;i++){ab+=(double)l[i]*r[i];aa+=(double)l[i]*l[i];bb+=(double)r[i]*r[i];}if(aa<=1e-20||bb<=1e-20)return 0;double den=aa*bb;return clampf((float)(ab/sqrt_approx(den)),-1,1);}
