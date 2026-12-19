/* GemDAW RC73 deterministic MIDI editing math; UI retains ownership of note data. */
#define EXPORT(n) __attribute__((export_name(n)))
static unsigned int rng=0x6d2b79f5u;
static float clampf(float x,float a,float b){return x<a?a:(x>b?b:x);}
EXPORT("seed") void midi_seed(unsigned int s){rng=s?s:0x6d2b79f5u;}
EXPORT("random01") float midi_random01(void){rng^=rng<<13;rng^=rng>>17;rng^=rng<<5;return(float)(rng&0x00ffffffu)/16777215.0f;}
EXPORT("jitter") float midi_jitter(float amount){return(midi_random01()*2.0f-1.0f)*clampf(amount,0,64);}
EXPORT("quantize") float midi_quantize(float pos,float grid,float strength){if(grid<0.0001f)return pos;float q=(float)((int)(pos/grid+0.5f))*grid;return pos+(q-pos)*clampf(strength,0,1);}
EXPORT("swing") float midi_swing(float step,float amount){int i=(int)step;if(i&1)return clampf(amount,0,100)*.01f;return 0;}
EXPORT("nearest_scale") int midi_nearest_scale(int note,int root,unsigned int mask){int pc=(note-root)%12;if(pc<0)pc+=12;if(mask&(1u<<pc))return note;int d;for(d=1;d<=6;d++){int lo=(pc-d+12)%12,hi=(pc+d)%12;if(mask&(1u<<lo))return note-d;if(mask&(1u<<hi))return note+d;}return note;}
