package com.renzz.nexora

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread

class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var ui: WebView
    private lateinit var live: LiveLink
    private var closeBtn: TextView? = null
    private var tiktokShown = false
    private var dead = false

    private val store: Store get() = Core.store
    private val engine: Engine get() = Core.engine

    private val sink: (JSONObject) -> Unit = { o ->
        if (!dead) {
            val js = "window.NX&&NX.event(" + o.toString() + ")"
            runOnUiThread { if (!dead) ui.evaluateJavascript(js, null) }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Core.init(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        root = FrameLayout(this)
        root.setBackgroundColor(Color.parseColor("#02080C"))
        setContentView(root)

        live = LiveLink(
            this, root,
            onEvent = { k, u, t, c -> engine.onLiveEvent(k, u, t, c) },
            onStatus = { s, m -> emit(JSONObject().put("t", "live").put("v", s).put("msg", m)) }
        )

        ui = WebView(this)
        ui.setBackgroundColor(Color.parseColor("#02080C"))
        with(ui.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = true
            mediaPlaybackRequiresUserGesture = false
            textZoom = 100
        }
        ui.overScrollMode = View.OVER_SCROLL_NEVER
        ui.addJavascriptInterface(Api(), "Android")
        ui.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage?): Boolean {
                Log.d("NexoraUI", "${m?.message()} (${m?.lineNumber()})")
                return true
            }
        }
        ui.webViewClient = object : WebViewClient() {
            override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                runOnUiThread { recreate() }
                return true
            }
        }
        root.addView(
            ui,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
        Core.addSink(sink)
        ui.loadUrl("file:///android_asset/ui/index.html")
    }

    private fun emit(o: JSONObject) {
        Core.emit(o)
    }

    private fun err(msg: String) = JSONObject().put("t", "error").put("msg", msg)

    private fun emitLogin() {
        emit(
            JSONObject().put("t", "login").put("v", Cookies.loggedIn())
                .put("user", store.all().optString("tiktokUser"))
        )
    }

    private fun showTikTok(show: Boolean) {
        tiktokShown = show
        ui.visibility = if (show) View.INVISIBLE else View.VISIBLE
        if (show) {
            if (closeBtn == null) {
                val b = TextView(this)
                b.text = "Kembali ke Nexora"
                b.setTextColor(Color.parseColor("#02080C"))
                b.setBackgroundColor(Color.parseColor("#6DF4FF"))
                b.textSize = 15f
                b.gravity = Gravity.CENTER
                val p = (14 * resources.displayMetrics.density).toInt()
                b.setPadding(p * 2, p, p * 2, p)
                b.setOnClickListener { showTikTok(false) }
                val lp = FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                lp.gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
                lp.bottomMargin = p * 2
                root.addView(b, lp)
                closeBtn = b
            }
            closeBtn?.visibility = View.VISIBLE
        } else {
            closeBtn?.visibility = View.GONE
        }
    }

    inner class Api {
        @JavascriptInterface
        fun getSettings(): String {
            val o = store.all()
            o.put("ttLogged", Cookies.loggedIn())
            o.put("ver", "1.1.0")
            o.put("overlay", Core.overlayRunning)
            return o.toString()
        }

        @JavascriptInterface
        fun saveSettings(json: String) {
            try {
                store.save(JSONObject(json))
            } catch (_: Exception) {
            }
        }

        @JavascriptInterface
        fun testKey() {
            thread {
                try {
                    val r = Brain(store).test()
                    emit(JSONObject().put("t", "keytest").put("ok", true).put("msg", Brain.clean(r)))
                } catch (e: Exception) {
                    emit(JSONObject().put("t", "keytest").put("ok", false).put("msg", e.message ?: "Gagal."))
                }
            }
        }

        @JavascriptInterface
        fun listModels() {
            thread {
                try {
                    val arr = JSONArray()
                    for (m in Brain(store).listModels()) arr.put(m)
                    emit(JSONObject().put("t", "models").put("list", arr))
                } catch (e: Exception) {
                    emit(err(e.message ?: "Gagal mengambil daftar model."))
                }
            }
        }

        @JavascriptInterface
        fun openLogin() {
            runOnUiThread { startActivityForResult(Intent(this@MainActivity, TikTokLoginActivity::class.java), 7) }
        }

        @JavascriptInterface
        fun logoutTikTok() {
            runOnUiThread {
                live.disconnect()
                Cookies.clear()
                emit(JSONObject().put("t", "live").put("v", "off").put("msg", ""))
                emitLogin()
            }
        }

        @JavascriptInterface
        fun connectLive() {
            runOnUiThread {
                if (Core.overlayRunning) {
                    emit(err("Mode overlay sedang aktif. Tutup overlay dulu."))
                    emit(JSONObject().put("t", "live").put("v", "off").put("msg", ""))
                    return@runOnUiThread
                }
                val s = store.all()
                if (s.optString("apiKey").isBlank()) {
                    emit(err("Isi API key Google AI Studio dulu di Pengaturan."))
                    emit(JSONObject().put("t", "live").put("v", "off").put("msg", ""))
                    return@runOnUiThread
                }
                engine.start()
                live.connect(s.optString("tiktokUser"), s.optString("chatSelector"), s.optString("giftSelector"))
            }
        }

        @JavascriptInterface
        fun disconnectLive() {
            runOnUiThread {
                live.disconnect()
                emit(JSONObject().put("t", "live").put("v", "off").put("msg", ""))
            }
        }

        @JavascriptInterface
        fun startOverlay() {
            runOnUiThread {
                if (!Settings.canDrawOverlays(this@MainActivity)) {
                    emit(err("Izinkan Nexora tampil di atas aplikasi lain, lalu tekan Mode overlay lagi."))
                    startActivity(
                        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
                    )
                    return@runOnUiThread
                }
                val s = store.all()
                if (s.optString("apiKey").isBlank()) {
                    emit(err("Isi API key Google AI Studio dulu di Pengaturan."))
                    return@runOnUiThread
                }
                if (s.optString("tiktokUser").isBlank()) {
                    emit(err("Isi username TikTok yang akan live dulu."))
                    return@runOnUiThread
                }
                if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                ) {
                    requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 11)
                }
                live.disconnect()
                emit(JSONObject().put("t", "live").put("v", "off").put("msg", ""))
                startForegroundService(Intent(this@MainActivity, OverlayService::class.java))
                moveTaskToBack(true)
            }
        }

        @JavascriptInterface
        fun stopOverlay() {
            runOnUiThread { stopService(Intent(this@MainActivity, OverlayService::class.java)) }
        }

        @JavascriptInterface
        fun ask(text: String) {
            if (store.all().optString("apiKey").isBlank()) {
                emit(err("Isi API key Google AI Studio dulu di Pengaturan."))
                return
            }
            engine.start()
            engine.ask(text)
        }

        @JavascriptInterface
        fun speakTest() {
            engine.speakTest()
        }

        @JavascriptInterface
        fun stopTalking() {
            engine.stopTalking()
        }

        @JavascriptInterface
        fun clearMemory() {
            engine.resetMemory()
        }

        @JavascriptInterface
        fun getDiag(): String {
            val o = try {
                if (live.isActive && live.lastDiag.isNotEmpty()) JSONObject(live.lastDiag) else JSONObject()
            } catch (e: Exception) {
                JSONObject()
            }
            o.put("nexora", engine.statusJson())
            return o.toString()
        }

        @JavascriptInterface
        fun openTtsSettings() {
            runOnUiThread {
                try {
                    startActivity(Intent("com.android.settings.TTS_SETTINGS"))
                } catch (e: Exception) {
                    try {
                        startActivity(Intent(Settings.ACTION_SETTINGS))
                    } catch (_: Exception) {
                    }
                }
            }
        }

        @JavascriptInterface
        fun showTikTok(show: Boolean) {
            runOnUiThread { this@MainActivity.showTikTok(show && live.isActive) }
        }

        @JavascriptInterface
        fun openUrl(url: String) {
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {
                }
            }
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 7) emitLogin()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (tiktokShown) {
            showTikTok(false)
            return
        }
        ui.evaluateJavascript("(window.NX&&NX.back&&NX.back())===true") { r ->
            if (r != "true") super.onBackPressed()
        }
    }

    override fun onDestroy() {
        dead = true
        Core.removeSink(sink)
        live.disconnect()
        if (!Core.overlayRunning) engine.stop()
        try {
            root.removeView(ui)
            ui.destroy()
        } catch (_: Exception) {
        }
        super.onDestroy()
    }
}
