package fr.royaume.tierce;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * Le panneau de l'extension, dans une WebView.
 *
 * Les fichiers du panneau (panel.html, panel.css, panel.js, model.js) sont livrés dans
 * l'APK et servis sous l'origine du site. Le document a donc exactement la même origine
 * que les données qu'il lit : les fetch() et les feuilles de style du site passent sans
 * CORS ni modification du modèle.
 */
public class MainActivity extends Activity {
  private static final String TAG = "Tierce";
  private static final String SITE = "https://royaume-games.camilledugas.me";
  private static final String PANEL_PATH = "/.tierce/";
  private static final String PANEL_URL = SITE + PANEL_PATH + "panel.html";
  private static final int BACKGROUND = 0xFF0B1A10;

  private WebView web;

  @Override
  protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    getWindow().setBackgroundDrawable(new ColorDrawable(BACKGROUND));
    getWindow().setStatusBarColor(BACKGROUND);
    getWindow().setNavigationBarColor(BACKGROUND);

    web = new WebView(this);
    web.setBackgroundColor(BACKGROUND);
    WebSettings settings = web.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setUseWideViewPort(true);
    settings.setLoadWithOverviewMode(true);
    settings.setCacheMode(WebSettings.LOAD_DEFAULT);
    web.setWebViewClient(new PanelClient());
    setContentView(web);

    if (saved != null) web.restoreState(saved);
    else web.loadUrl(PANEL_URL);
  }

  @Override
  protected void onSaveInstanceState(Bundle out) {
    super.onSaveInstanceState(out);
    if (web != null) web.saveState(out);
  }

  @Override
  public void onBackPressed() {
    if (web != null && web.canGoBack()) web.goBack();
    else super.onBackPressed();
  }

  @Override
  protected void onDestroy() {
    if (web != null) {
      web.destroy();
      web = null;
    }
    super.onDestroy();
  }

  private class PanelClient extends WebViewClient {
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      String url = request.getUrl().toString();
      if (!url.startsWith(SITE + PANEL_PATH)) return null;
      String name = url.substring((SITE + PANEL_PATH).length());
      if (name.contains("?") || name.contains("#") || name.contains("..") || name.isEmpty()) {
        return notFound();
      }
      try {
        InputStream body = getAssets().open(name);
        return new WebResourceResponse(mime(name), "utf-8", 200, "OK", null, body);
      } catch (IOException error) {
        Log.w(TAG, "asset absent : " + name);
        return notFound();
      }
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      Uri uri = request.getUrl();
      String url = uri.toString();
      if (url.startsWith(SITE + PANEL_PATH)) return false;
      if ("https".equals(uri.getScheme())) {
        view.loadUrl(url);
        return true;
      }
      try {
        startActivity(new Intent(Intent.ACTION_VIEW, uri));
      } catch (Exception ignored) {
        // rien à ouvrir pour ce lien
      }
      return true;
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
      if (!request.isForMainFrame()) return;
      Log.w(TAG, "chargement impossible : " + error.getDescription());
      view.loadDataWithBaseURL(SITE + PANEL_PATH, offlinePage(), "text/html", "utf-8", null);
    }
  }

  private static WebResourceResponse notFound() {
    return new WebResourceResponse(
        "text/plain", "utf-8", 404, "Not Found", null,
        new ByteArrayInputStream("Introuvable".getBytes(StandardCharsets.UTF_8)));
  }

  private static String mime(String name) {
    String lower = name.toLowerCase();
    if (lower.endsWith(".html")) return "text/html";
    if (lower.endsWith(".js")) return "text/javascript";
    if (lower.endsWith(".css")) return "text/css";
    if (lower.endsWith(".svg")) return "image/svg+xml";
    if (lower.endsWith(".png")) return "image/png";
    return "application/octet-stream";
  }

  // Même habillage que le panneau : couleurs et police pixel du site.
  private static String offlinePage() {
    return "<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\">"
        + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
        + "<style>html,body{margin:0;height:100%;background:#0b1a10;color:#fff;"
        + "font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center}"
        + ".box{max-width:32rem;padding:24px;text-align:center}h1{font-size:1.4rem;margin:0 0 12px}"
        + "p{opacity:.75;margin:0 0 20px;line-height:1.5}"
        + "a{display:inline-block;padding:12px 20px;background:#fff;color:#0b1a10;"
        + "text-decoration:none;font-weight:700}</style></head><body><div class=\"box\">"
        + "<h1>Impossible de joindre le Royaume</h1>"
        + "<p>Le calcul du pronostic a besoin de royaume-games.camilledugas.me. "
        + "Vérifie la connexion puis réessaie.</p>"
        + "<a href=\"" + PANEL_URL + "\">Réessayer</a></div></body></html>";
  }
}
