package com.agroaplic.pro;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.*;
import android.print.PrintManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.Manifest;
public class MainActivity extends Activity {
 WebView web;
 GeolocationPermissions.Callback pending; String origin;
 @Override public void onCreate(Bundle b){super.onCreate(b);
 web=new WebView(this);
 android.widget.FrameLayout root=new android.widget.FrameLayout(this);
 root.setBackgroundColor(0xff17382a);
 root.addView(web,new android.widget.FrameLayout.LayoutParams(-1,-1));
 getWindow().setStatusBarColor(0xff17382a);
 getWindow().setNavigationBarColor(0xff17382a);
 if(android.os.Build.VERSION.SDK_INT>=30){
 getWindow().setDecorFitsSystemWindows(false);
 root.setOnApplyWindowInsetsListener((v,insets)->{
 android.graphics.Insets bars=insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
 android.graphics.Insets ime=insets.getInsets(android.view.WindowInsets.Type.ime());
 v.setPadding(bars.left,bars.top,bars.right,Math.max(bars.bottom,ime.bottom));
 return android.view.WindowInsets.CONSUMED;
 });
 }else{root.setFitsSystemWindows(true);}
 setContentView(root);root.requestApplyInsets();
 WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setGeolocationEnabled(true);
 web.setWebViewClient(new WebViewClient());
 web.setWebChromeClient(new WebChromeClient(){
 @Override public void onGeolocationPermissionsShowPrompt(String o,GeolocationPermissions.Callback c){
 if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED){c.invoke(o,true,false);}else{pending=c;origin=o;requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION},1);}
 }});
 web.addJavascriptInterface(new Object(){@JavascriptInterface public void print(){runOnUiThread(()->{PrintManager p=(PrintManager)getSystemService(Context.PRINT_SERVICE);p.print("AgroAplic Pro",web.createPrintDocumentAdapter("AgroAplic Pro"),null);});}},"AndroidPrint");
 web.setWebViewClient(new WebViewClient(){@Override public void onPageFinished(WebView v,String url){v.evaluateJavascript("window.print=function(){AndroidPrint.print()};",null);}});
 web.loadUrl("file:///android_asset/index.html");
 }
 @Override public void onRequestPermissionsResult(int r,String[] p,int[] g){super.onRequestPermissionsResult(r,p,g);if(r==1&&pending!=null){boolean ok=false;for(int x:g)if(x==PackageManager.PERMISSION_GRANTED)ok=true;pending.invoke(origin,ok,false);pending=null;}}
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
}