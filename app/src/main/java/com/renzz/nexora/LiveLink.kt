package com.renzz.nexora

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject

/**
 * Membuka halaman live TikTok di WebView (memakai sesi login) lalu membaca
 * komentar & gift dari halaman itu lewat skrip assets/tiktok/inject.js.
 * WebView ini diletakkan di belakang UI utama.
 */
class LiveLink(
    private val ctx: Context,
    private val host: FrameLayout,
    private val onEvent: (String, String, String, Int) -> Unit,
    private val onStatus: (String, String) -> Unit
) {
    private var web: WebView? = null
    private val main = Handler(Looper.getMainLooper())
    private var timeout: Runnable? = null

    @Volatile
    private var connected = false

    @Volatile
    var lastDiag: String = ""
        private set

    val isActive: Boolean get() = web != null

    @SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface")
    fun connect(user: String, chatSel: String, giftSel: String) {
        disconnect()
        val handle = user.trim().removePrefix("@").trim()
        if (handle.isEmpty()) {
            onStatus("error", "Isi username TikTok di Pengaturan dulu.")
            return
        }
        connected = false
        val cfg = JSONObject().put("chat", chatSel.trim()).put("gift", giftSel.trim()).toString()
        val script = try {
            "window.__NX_CFG=" + cfg + ";" +
                ctx.assets.open("tiktok/inject.js").bufferedReader().use { it.readText() }
        } catch (e: Exception) {
            onStatus("error", "Skrip pembaca live tidak ditemukan.")
            return
        }

        val w = WebView(ctx)
        w.setBackgroundColor(Color.BLACK)
        with(w.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            userAgentString = DESKTOP_UA
            mediaPlaybackRequiresUserGesture = true
            useWideViewPort = true
            loadWithOverviewMode = true
        }
        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(w, true)
        w.addJavascriptInterface(Bridge(), "NexoraTT")
        w.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                view?.evaluateJavascript(VIEWPORT_JS, null)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                view?.evaluateJavascript(VIEWPORT_JS, null)
                view?.evaluateJavascript(script, null)
            }

            override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                onStatus("error", "Halaman TikTok berhenti. Tekan Mulai live lagi.")
                main.post { disconnect() }
                return true
            }
        }
        host.addView(
            w, 0,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
        web = w
        onStatus("connecting", "Membuka live @$handle...")
        w.loadUrl("https://www.tiktok.com/@$handle/live")

        val t = Runnable {
            if (!connected) {
                onStatus(
                    "error",
                    "Chat live belum terdeteksi. Pastikan akun @$handle sedang live dan kamu sudah login TikTok. Cek lewat tombol Lihat halaman live."
                )
            }
        }
        timeout = t
        main.postDelayed(t, 40000)
    }

    fun disconnect() {
        timeout?.let { main.removeCallbacks(it) }
        timeout = null
        connected = false
        web?.let {
            try {
                host.removeView(it)
                it.stopLoading()
                it.destroy()
            } catch (_: Exception) {
            }
        }
        web = null
    }

    inner class Bridge {
        @JavascriptInterface
        fun event(kind: String, user: String, text: String, count: Int) {
            onEvent(kind, user, text, count)
        }

        @JavascriptInterface
        fun chat(user: String, text: String) {
            onEvent("chat", user, text, 1)
        }

        @JavascriptInterface
        fun gift(user: String, gift: String, count: Int) {
            onEvent("gift", user, gift, count)
        }

        @JavascriptInterface
        fun diag(json: String) {
            lastDiag = json
        }

        @JavascriptInterface
        fun status(s: String, msg: String) {
            main.post {
                if (s == "connected") {
                    connected = true
                    timeout?.let { main.removeCallbacks(it) }
                }
                onStatus(s, msg)
            }
        }
    }

    companion object {
        const val DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"

        // Paksa tata letak desktop (lebar 1280) supaya kolom chat live muncul di HP.
        const val VIEWPORT_JS =
            "(function(){var m=document.querySelector('meta[name=viewport]');if(!m){m=document.createElement('meta');m.name='viewport';(document.head||document.documentElement).appendChild(m);}m.setAttribute('content','width=1280');})();"
    }
}
