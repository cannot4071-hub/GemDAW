package com.mrgemstar.daw;
import android.app.*;import android.content.*;import android.net.Uri;import android.os.Bundle;import android.util.Base64;import android.webkit.*;import android.widget.Toast;
import android.media.*;import android.provider.Settings;import android.view.KeyEvent;
import java.io.*;import java.nio.*;
public class Main extends Activity {
  public void onWindowFocusChanged(boolean f){super.onWindowFocusChanged(f);if(f&&w!=null)w.requestFocus();}
  volatile boolean kbWanted; static final String KB=",./;[]=zsxdcvgbhnjmlqwertyuiop234567890";
  @JavascriptInterface public void kbWant(boolean b){kbWanted=b;}
  static String keyName(int c){
    if(c>=29&&c<=54)return String.valueOf((char)('a'+c-29));
    if(c>=7&&c<=16)return String.valueOf((char)('0'+c-7));
    switch(c){case 55:return ",";case 56:return ".";case 76:return "/";case 74:return ";";case 71:return "[";case 72:return "]";case 70:return "=";case 19:return "up";case 20:return "down";}
    return null;
  }
  // Hardware (OTG) keyboard: take the key before the WebView and hand it to the page as note on/off.
  public boolean dispatchKeyEvent(KeyEvent e){
    if(kbWanted&&w!=null&&!e.isCtrlPressed()&&!e.isAltPressed()&&!e.isMetaPressed()){
      String k=keyName(e.getKeyCode());
      if(k!=null&&(k.length()>1||KB.indexOf(k)>=0)){
        int a=e.getAction();
        if(a==KeyEvent.ACTION_DOWN||a==KeyEvent.ACTION_UP){
          if(e.getRepeatCount()==0){final String js="kbNative("+(a==KeyEvent.ACTION_DOWN)+",'"+k+"')";runOnUiThread(new Runnable(){public void run(){w.evaluateJavascript(js,null);}});}
          return true;}}}
    return super.dispatchKeyEvent(e);
  }
  WebView w; ValueCallback<Uri[]> files; byte[] pending; PermissionRequest mic; boolean fromFile;
  public void onCreate(Bundle b){
    super.onCreate(b); w=new WebView(this); setContentView(w);w.setFocusable(true);w.setFocusableInTouchMode(true);w.requestFocus();
    WebSettings s=w.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false); s.setUseWideViewPort(true); s.setLoadWithOverviewMode(false); s.setAllowFileAccess(false);
    w.addJavascriptInterface(this,"Android");
    w.setWebViewClient(new WebViewClient(){
      public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
        Uri u=r.getUrl(); if(!"app.local".equals(u.getHost()))return null;
        try{String p=u.getPath().substring(1);
        if(p.equals("decoded.wav"))return new WebResourceResponse("audio/wav",null,new FileInputStream(cache(p)));
        return new WebResourceResponse(p.endsWith(".wav")?"audio/wav":p.endsWith(".js")?"text/javascript":p.endsWith(".wasm")?"application/wasm":"text/html","utf-8",getAssets().open(p));}catch(IOException e){return null;}
      }
      public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
    });
    w.setWebChromeClient(new WebChromeClient(){
      public void onPermissionRequest(PermissionRequest r){
        if(checkSelfPermission("android.permission.RECORD_AUDIO")==0)r.grant(r.getResources());
        else{mic=r;requestPermissions(new String[]{"android.permission.RECORD_AUDIO"},1);}
      }
      public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams p){
        if(files!=null)files.onReceiveValue(null); files=cb;
        startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,p.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE),2); return true;
      }
    });
    w.loadUrl("https://app.local/index.html");
  }
  public void onRequestPermissionsResult(int c,String[] p,int[] g){
    if(mic==null)return; if(g.length>0&&g[0]==0)mic.grant(mic.getResources()); else mic.deny(); mic=null;
  }
  File cache(String n){return new File(getCacheDir(),n);}
  // Imported files arrive in chunks, then get decoded to WAV by the phone's codecs.
  @JavascriptInterface public String angleInfo(){boolean on=false,perm=false;try{ContentResolver r=getContentResolver();String p=Settings.Global.getString(r,"angle_gl_driver_selection_pkgs"),v=Settings.Global.getString(r,"angle_gl_driver_selection_values");
    if(p!=null&&v!=null){String[] a=p.split(","),b=v.split(",");for(int i=0;i<a.length&&i<b.length;i++)if(a[i].trim().equals(getPackageName())&&b[i].trim().equals("angle"))on=true;}
    perm=checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS")==android.content.pm.PackageManager.PERMISSION_GRANTED;}catch(Exception e){}
    return "{\"on\":"+on+",\"perm\":"+perm+",\"pkg\":\""+getPackageName()+"\",\"sdk\":"+android.os.Build.VERSION.SDK_INT+"}";}
  @JavascriptInterface public String setAngle(boolean on){try{ContentResolver r=getContentResolver();String pk=getPackageName(),p=Settings.Global.getString(r,"angle_gl_driver_selection_pkgs"),v=Settings.Global.getString(r,"angle_gl_driver_selection_values");
    java.util.ArrayList<String> A=new java.util.ArrayList<String>(),B=new java.util.ArrayList<String>();
    if(p!=null&&v!=null){String[] a=p.split(","),b=v.split(",");for(int i=0;i<a.length&&i<b.length;i++)if(a[i].trim().length()>0&&!a[i].trim().equals(pk)){A.add(a[i].trim());B.add(b[i].trim());}}
    if(on){A.add(pk);B.add("angle");}
    Settings.Global.putString(r,"angle_gl_driver_selection_pkgs",android.text.TextUtils.join(",",A));Settings.Global.putString(r,"angle_gl_driver_selection_values",android.text.TextUtils.join(",",B));return "ok";}
    catch(SecurityException e){return "noperm";}catch(Exception e){return "error";}}
  @JavascriptInterface public void restart(){runOnUiThread(new Runnable(){public void run(){try{Intent i=getPackageManager().getLaunchIntentForPackage(getPackageName());i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK);startActivity(i);}catch(Exception e){}
    finishAffinity();new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(new Runnable(){public void run(){android.os.Process.killProcess(android.os.Process.myPid());}},300);}});}
  @JavascriptInterface public boolean put(String data,boolean first){
    try(FileOutputStream o=new FileOutputStream(cache("import"),!first)){o.write(Base64.decode(data,Base64.DEFAULT));return true;}catch(IOException e){return false;}
  }
  @JavascriptInterface public boolean decode(){try{toWav(cache("import").getPath(),cache("decoded.wav"));return true;}catch(Exception e){clean();return false;}}
  @JavascriptInterface public void clean(){cache("import").delete();cache("decoded.wav").delete();}
  static void toWav(String in,File out)throws Exception{
    MediaExtractor x=new MediaExtractor(); MediaCodec c=null;
    try(RandomAccessFile o=new RandomAccessFile(out,"rw")){
      o.setLength(0); o.write(new byte[44]); x.setDataSource(in);
      MediaFormat f=null; String mime=null;
      for(int i=0;i<x.getTrackCount()&&f==null;i++){MediaFormat t=x.getTrackFormat(i);String m=t.getString(MediaFormat.KEY_MIME);
        if(m.startsWith("audio/")){f=t;mime=m;x.selectTrack(i);}}
      if(f==null)throw new IOException("No audio track");
      MediaFormat pcm=f;
      if(mime.equals("audio/raw")){
        ByteBuffer b=ByteBuffer.allocateDirect(1<<20); int n;
        while((n=x.readSampleData(b,0))>=0){byte[] a=new byte[n];b.position(0);b.get(a);o.write(a);b.clear();x.advance();}
      }else{
        c=MediaCodec.createDecoderByType(mime); c.configure(f,null,null,0); c.start();
        MediaCodec.BufferInfo info=new MediaCodec.BufferInfo(); boolean fed=false,done=false; int idle=0;
        while(!done){
          if(!fed){int i=c.dequeueInputBuffer(10000);
            if(i>=0){int n=x.readSampleData(c.getInputBuffer(i),0);
              if(n<0){c.queueInputBuffer(i,0,0,0,MediaCodec.BUFFER_FLAG_END_OF_STREAM);fed=true;}
              else{c.queueInputBuffer(i,0,n,x.getSampleTime(),0);x.advance();}}}
          int j=c.dequeueOutputBuffer(info,10000);
          if(j>=0){idle=0; pcm=c.getOutputFormat(j);
            ByteBuffer b=c.getOutputBuffer(j); b.limit(info.offset+info.size); b.position(info.offset);
            byte[] a=new byte[info.size]; b.get(a); o.write(a); c.releaseOutputBuffer(j,false);
            done=(info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;
          }else if(++idle>1000)throw new IOException("Decoder stalled");
        }
      }
      int n=(int)(o.length()-44); if(n<=0)throw new IOException("Empty");
      int rate=pcm.getInteger(MediaFormat.KEY_SAMPLE_RATE),ch=pcm.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
      int enc=pcm.containsKey("pcm-encoding")?pcm.getInteger("pcm-encoding"):2;
      int bits=enc==2?16:enc==3?8:enc==21?24:enc==4||enc==22?32:0; if(bits==0)throw new IOException("Unknown PCM format");
      ByteBuffer h=ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
      h.put("RIFF".getBytes()).putInt(36+n).put("WAVEfmt ".getBytes()).putInt(16).putShort((short)(enc==4?3:1)).putShort((short)ch)
       .putInt(rate).putInt(rate*ch*bits/8).putShort((short)(ch*bits/8)).putShort((short)bits).put("data".getBytes()).putInt(n);
      o.seek(0); o.write(h.array());
    }finally{if(c!=null)c.release();x.release();}
  }
  @JavascriptInterface public void save(final String name,String data){
    fromFile=false;pending=Base64.decode(data,Base64.DEFAULT);
    runOnUiThread(new Runnable(){public void run(){startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE,name),3);}});
  }
  // Large exports arrive in chunks and are saved straight from the cache file.
  @JavascriptInterface public boolean sPut(String d,boolean first){try(FileOutputStream o=new FileOutputStream(cache("save_out"),!first)){o.write(Base64.decode(d,Base64.DEFAULT));return true;}catch(Exception e){return false;}}
  @JavascriptInterface public void saveFile(final String name,final String mime){fromFile=true;
    runOnUiThread(new Runnable(){public void run(){startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE,name),3);}});}
  // Native encoders for M4A (AAC) and OGG (Opus): 16-bit PCM in, finished file in the save cache.
  @JavascriptInterface public boolean ePut(String d,boolean first){try(FileOutputStream o=new FileOutputStream(cache("enc_in"),!first)){o.write(Base64.decode(d,Base64.DEFAULT));return true;}catch(Exception e){return false;}}
  @JavascriptInterface public boolean canEnc(String k){try{boolean ogg=k.equals("ogg");if(ogg&&android.os.Build.VERSION.SDK_INT<29)return false;String m=ogg?"audio/opus":"audio/mp4a-latm";
    for(MediaCodecInfo i:new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos())if(i.isEncoder())for(String t:i.getSupportedTypes())if(t.equalsIgnoreCase(m))return true;}catch(Throwable e){}return false;}
  @JavascriptInterface public boolean encode(String k,int rate,int ch,int kbps){
    MediaCodec c=null;MediaMuxer mx=null;FileInputStream in=null;boolean started=false;int track=-1;File out=cache("save_out");
    try{boolean ogg=k.equals("ogg");String mime=ogg?"audio/opus":"audio/mp4a-latm";
      MediaFormat f=MediaFormat.createAudioFormat(mime,rate,ch);f.setInteger(MediaFormat.KEY_BIT_RATE,kbps*1000);f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE,1<<16);
      if(!ogg)f.setInteger(MediaFormat.KEY_AAC_PROFILE,MediaCodecInfo.CodecProfileLevel.AACObjectLC);
      c=MediaCodec.createEncoderByType(mime);c.configure(f,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);c.start();
      out.delete();mx=new MediaMuxer(out.getPath(),ogg?4:0);in=new FileInputStream(cache("enc_in"));
      byte[] buf=new byte[1<<15];MediaCodec.BufferInfo bi=new MediaCodec.BufferInfo();boolean eos=false,done=false;long pos=0;int idle=0,fs=2*ch;
      while(!done){
        if(!eos){int i=c.dequeueInputBuffer(10000);
          if(i>=0){ByteBuffer ib=c.getInputBuffer(i);ib.clear();int want=Math.min(buf.length,ib.capacity());want-=want%fs;int n=0,r;
            while(n<want&&(r=in.read(buf,n,want-n))>0)n+=r;n-=n%fs;long us=pos/fs*1000000L/rate;
            if(n<=0){c.queueInputBuffer(i,0,0,us,MediaCodec.BUFFER_FLAG_END_OF_STREAM);eos=true;}
            else{ib.put(buf,0,n);c.queueInputBuffer(i,0,n,us,0);pos+=n;}}}
        int j=c.dequeueOutputBuffer(bi,10000);
        if(j==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){track=mx.addTrack(c.getOutputFormat());mx.start();started=true;}
        else if(j>=0){idle=0;ByteBuffer ob=c.getOutputBuffer(j);if((bi.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)!=0)bi.size=0;
          if(bi.size>0&&started){ob.position(bi.offset);ob.limit(bi.offset+bi.size);mx.writeSampleData(track,ob,bi);}
          c.releaseOutputBuffer(j,false);done=(bi.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;}
        else if(eos&&++idle>3000)throw new IOException("Encoder stalled");}
      return started;
    }catch(Throwable e){out.delete();return false;}
    finally{try{if(in!=null)in.close();}catch(Exception e){}try{if(c!=null){c.stop();c.release();}}catch(Exception e){}try{if(mx!=null){if(started)mx.stop();mx.release();}}catch(Exception e){}cache("enc_in").delete();}
  }
  protected void onActivityResult(int q,int res,Intent d){
    Uri u=(res==RESULT_OK&&d!=null)?d.getData():null;
    if(q==2&&files!=null){Uri[] list=u==null?null:new Uri[]{u};
      if(res==RESULT_OK&&d!=null&&d.getClipData()!=null){ClipData c=d.getClipData();list=new Uri[c.getItemCount()];for(int i=0;i<list.length;i++)list[i]=c.getItemAt(i).getUri();}
      files.onReceiveValue(list);files=null;}
    if(q==3&&fromFile){fromFile=false;
      if(u!=null){try{InputStream i=new FileInputStream(cache("save_out"));OutputStream o=getContentResolver().openOutputStream(u);byte[] b=new byte[1<<16];int n;while((n=i.read(b))>0)o.write(b,0,n);o.close();i.close();Toast.makeText(this,"Saved",0).show();}
      catch(IOException e){Toast.makeText(this,"Could not save. Try another folder.",1).show();}}
      cache("save_out").delete();
    }else if(q==3&&u!=null&&pending!=null){
      try{OutputStream o=getContentResolver().openOutputStream(u);o.write(pending);o.close();Toast.makeText(this,"Saved",0).show();}
      catch(IOException e){Toast.makeText(this,"Could not save. Try another folder.",1).show();}
      pending=null;
    }
  }
  protected void onPause(){super.onPause();w.evaluateJavascript("stop()",null);}
}
