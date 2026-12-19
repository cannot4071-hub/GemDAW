/* GemDAW RC73 non-destructive audio inspection and block-processing helpers. */
#define EXPORT(n) __attribute__((export_name(n)))
static float work[262144];
static float absf(float x){return x<0.0f?-x:x;}
static float clampf(float x,float a,float b){return x<a?a:(x>b?b:x);}
static double sqrt_approx(double q){if(q<=0.0)return 0.0;double x=q>1.0?q:1.0;int i;for(i=0;i<80;i++){double y=.5*(x+q/x);if(y==x)return y;x=y;}return x;}
EXPORT("data") float *audio_data(void){return work;}
EXPORT("capacity") int audio_capacity(void){return 262144;}
EXPORT("peak") float audio_peak(int n){int i;if(n<0)n=0;if(n>262144)n=262144;float p=0;for(i=0;i<n;i++){float a=absf(work[i]);if(a>p)p=a;}return p;}
EXPORT("rms") float audio_rms(int n){int i;if(n<0)n=0;if(n>262144)n=262144;if(!n)return 0;double s=0;for(i=0;i<n;i++)s+=(double)work[i]*work[i];double q=s/n;return(float)sqrt_approx(q);}
EXPORT("dc") float audio_dc(int n){int i;if(n<0)n=0;if(n>262144)n=262144;if(!n)return 0;double s=0;for(i=0;i<n;i++)s+=work[i];return(float)(s/n);}
EXPORT("trim_start") int audio_trim_start(int n,float threshold){int i;if(n<0)n=0;if(n>262144)n=262144;threshold=clampf(threshold,0,1);for(i=0;i<n;i++)if(absf(work[i])>=threshold)return i;return 0;}
EXPORT("trim_end") int audio_trim_end(int n,float threshold){int i;if(n<0)n=0;if(n>262144)n=262144;threshold=clampf(threshold,0,1);for(i=n-1;i>=0;i--)if(absf(work[i])>=threshold)return i+1;return n;}
EXPORT("normalize_gain") float audio_normalize_gain(int n,float target,float max_gain){float p=audio_peak(n);if(p<1e-9f)return 1;return clampf(target/p,0.01f,max_gain);}
EXPORT("remove_dc") float audio_remove_dc(int n){int i;float m=audio_dc(n);for(i=0;i<n&&i<262144;i++)work[i]-=m;return m;}
EXPORT("fade") void audio_fade(int n,int fade_in,int fade_out){int i;if(n<0)n=0;if(n>262144)n=262144;fade_in=fade_in<0?0:(fade_in>n?n:fade_in);fade_out=fade_out<0?0:(fade_out>n?n:fade_out);for(i=0;i<n;i++){float g=1;if(fade_in>0&&i<fade_in)g=(float)i/(float)fade_in;if(fade_out>0&&i>=n-fade_out){float q=(float)(n-1-i)/(float)fade_out;if(q<g)g=q;}work[i]*=clampf(g,0,1);}}
