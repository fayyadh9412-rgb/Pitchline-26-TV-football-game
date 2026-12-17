package com.pitchlinefc.tv;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.annotation.Nullable;
import androidx.annotation.RequiresApi;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.WebViewAssetLoader;

/**
 * Fullscreen Android TV host for Pitchline FC.
 * Serves the bundled Vite/Three.js build from assets/public/ via WebViewAssetLoader
 * and forwards Xiaomi Mi TV Stick remote key events directly into RemoteInputManager.
 */
public class MainActivity extends AppCompatActivity {
    private static final String ENTRY_URL = "https://appassets.androidplatform.net/assets/public/index.html";
    private static final int MAX_RENDER_RECOVERIES = 2;

    private WebView webView;
    private boolean pageReady = false;
    private int renderRecoveryCount = 0;

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Keep TV display awake during matches
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#0B0F16"));

        initWebView();
        enterImmersiveMode();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void initWebView() {
        pageReady = false;
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0B0F16"));
        // Keep LAYER_TYPE_NONE so manifest android:hardwareAccelerated="true" renders directly
        // without allocating an extra 8-32 MB offscreen FBO on 1 GB RAM Mi TV Stick GPUs.
        webView.setLayerType(View.LAYER_TYPE_NONE, null);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.requestFocus();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebViewClient(new WebViewClient() {
            @Nullable
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                return assetLoader.shouldInterceptRequest(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageReady = true;
                enterImmersiveMode();
            }

            @RequiresApi(api = Build.VERSION_CODES.O)
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (renderRecoveryCount >= MAX_RENDER_RECOVERIES) {
                    return false;
                }
                renderRecoveryCount++;
                pageReady = false;
                if (webView == view) {
                    View placeholder = new View(MainActivity.this);
                    placeholder.setBackgroundColor(Color.parseColor("#0B0F16"));
                    setContentView(placeholder);
                    webView.destroy();
                    webView = null;
                    initWebView();
                }
                return true;
            }
        });
        webView.setWebChromeClient(new WebChromeClient());

        setContentView(webView);
        webView.loadUrl(ENTRY_URL);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        String mapped = mapKeyCode(event.getKeyCode());
        if (mapped != null && webView != null && pageReady) {
            int action = event.getAction();
            if (action == KeyEvent.ACTION_DOWN || action == KeyEvent.ACTION_UP) {
                String actionStr = action == KeyEvent.ACTION_DOWN ? "down" : "up";
                boolean repeat = event.getRepeatCount() > 0;
                String js = "window.__onAndroidTvKey && window.__onAndroidTvKey('" + mapped + "','" + actionStr + "'," + repeat + ");";
                webView.evaluateJavascript(js, null);
                // Consume key so Android TV does not close the app on BACK during an active match
                // or trigger unwanted WebView spatial scroll rings.
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Nullable
    private String mapKeyCode(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP:
                return "DPAD_UP";
            case KeyEvent.KEYCODE_DPAD_DOWN:
                return "DPAD_DOWN";
            case KeyEvent.KEYCODE_DPAD_LEFT:
                return "DPAD_LEFT";
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                return "DPAD_RIGHT";
            case KeyEvent.KEYCODE_DPAD_CENTER:
                return "DPAD_CENTER";
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                return "ENTER";
            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_ESCAPE:
                return "BACK";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                return "MEDIA_PLAY_PAUSE";
            default:
                return null;
        }
    }

    @SuppressWarnings("deprecation")
    private void enterImmersiveMode() {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        );
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enterImmersiveMode();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
        enterImmersiveMode();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
