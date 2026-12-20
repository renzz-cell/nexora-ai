package com.renzz.nexora

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

/**
 * Mode overlay: hologram Nexora mengambang di atas aplikasi lain (mis. TikTok),
 * tetap membaca komentar/gift dan menjawab walau Nexora ada di latar belakang.
 */
class OverlayService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private var wm: WindowManager? = null
    private var panel: LinearLayout? = null
    private var lp: WindowManager.LayoutParams? = null
    private var ui: WebView? = null
    private var live: LiveLink? = null
    private var sink: ((JSONObject) -> Unit)? = null
    private var sizeIdx = 1
    private var started = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        Core.init(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        startFg()
        if (panel == null) build()
        return START_NOT_STICKY
    }

    private fun startFg() {
        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel(CH, "Nexora", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        val stop = PendingIntent.getService(
            this, 1, Intent(this, OverlayService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE
        )
        val n = Notification.Builder(this, CH)
            .setContentTitle("Nexora aktif")
            .setContentText("Hologram tampil di atas aplikasi lain")
            .setSmallIcon(R.drawable.ic_stat_nexora)
            .setContentIntent(open)
            .addAction(
                Notification.Action.Builder(
                    Icon.createWithResource(this, R.drawable.ic_stat_nexora), "Tutup", stop
                ).build()
            )
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NID, n)
        }
    }

    private fun dp(v: Float): Int = (v * resources.displayMetrics.density).toInt()

    private fun chip(label: String): TextView {
        val t = TextView(this)
        t.text = label
        t.setTextColor(Color.parseColor("#6DF4FF"))
        t.textSize = 12.5f
        t.gravity = Gravity.CENTER
        t.setPadding(dp(10f), 0, dp(10f), 0)
        return t
    }

    @SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility", "AddJavascriptInterface")
    private fun build() {
        val manager = getSystemService(WINDOW_SERVICE) as WindowManager
        wm = manager
        val metrics = resources.displayMetrics

        val panelView = LinearLayout(this)
        panelView.orientation = LinearLayout.VERTICAL
        val bg = GradientDrawable()
        bg.setColor(Color.parseColor("#02080C"))
        bg.cornerRadius = dp(16f).toFloat()
        bg.setStroke(dp(1.5f), Color.parseColor("#556DF4FF"))
        panelView.background = bg
        panelView.clipToOutline = true
        panelView.outlineProvider = ViewOutlineProvider.BACKGROUND

        // bilah atas: geser, sambung ulang, ukuran, tutup
        val bar = LinearLayout(this)
        bar.orientation = LinearLayout.HORIZONTAL
        bar.gravity = Gravity.CENTER_VERTICAL
        bar.setBackgroundColor(Color.parseColor("#0A2A38"))
        bar.setPadding(dp(12f), 0, dp(2f), 0)
        val title = TextView(this)
        title.text = "Nexora - tahan untuk geser"
        title.setTextColor(Color.parseColor("#9FE7F2"))
        title.textSize = 11.5f
        title.maxLines = 1
        bar.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
        val liveChip = chip("Live")
        val sizeChip = chip("Ukuran")
        val closeChip = chip("Tutup")
        for (c in listOf(liveChip, sizeChip, closeChip)) {
            bar.addView(c, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT))
        }
        panelView.addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(32f)))

        val host = FrameLayout(this)
        panelView.addView(host, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        val w = WebView(this)
        w.setBackgroundColor(Color.parseColor("#02080C"))
        with(w.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = true
            mediaPlaybackRequiresUserGesture = false
            textZoom = 100
        }
        w.addJavascriptInterface(OvApi(), "Android")
        w.webChromeClient = WebChromeClient()
        w.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                if (!started) {
                    started = true
                    startLive()
                }
            }
        }
        host.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        ui = w

        live = LiveLink(
            this, host,
            onEvent = { k, u, t, c -> Core.engine.onLiveEvent(k, u, t, c) },
            onStatus = { s, m -> Core.emit(JSONObject().put("t", "live").put("v", s).put("msg", m)) }
        )

        val flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
            WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
        val p = WindowManager.LayoutParams(
            10, 10, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, flags, PixelFormat.TRANSLUCENT
        )
        p.gravity = Gravity.TOP or Gravity.START
        lp = p
        panel = panelView
        applySize(true)
        manager.addView(panelView, p)

        // geser jendela lewat bilah atas
        var sx = 0f
        var sy = 0f
        var ox = 0
        var oy = 0
        bar.setOnTouchListener { _, e ->
            val q = lp
            if (q != null) {
                when (e.action) {
                    MotionEvent.ACTION_DOWN -> {
                        sx = e.rawX
                        sy = e.rawY
                        ox = q.x
                        oy = q.y
                    }
                    MotionEvent.ACTION_MOVE -> {
                        q.x = ox + (e.rawX - sx).toInt()
                        q.y = oy + (e.rawY - sy).toInt()
                        try {
                            wm?.updateViewLayout(panelView, q)
                        } catch (_: Exception) {
                        }
                    }
                }
            }
            true
        }
        liveChip.setOnClickListener {
            val l = live
            if (l != null && l.isActive) {
                l.disconnect()
                Core.emit(JSONObject().put("t", "live").put("v", "off").put("msg", ""))
            } else {
                startLive()
            }
        }
        sizeChip.setOnClickListener {
            sizeIdx = (sizeIdx + 1) % 3
            applySize(false)
        }
        closeChip.setOnClickListener { stopSelf() }

        val sk: (JSONObject) -> Unit = { o ->
            val js = "window.NX&&NX.event(" + o.toString() + ")"
            main.post { ui?.evaluateJavascript(js, null) }
        }
        sink = sk
        Core.addSink(sk)
        Core.overlayRunning = true
        Core.emit(JSONObject().put("t", "overlay").put("v", true))
        w.loadUrl("file:///android_asset/ui/index.html?overlay=1")
        if (metrics.widthPixels <= 0) stopSelf()
    }

    private fun applySize(first: Boolean) {
        val p = lp ?: return
        val m = resources.displayMetrics
        val sizes = floatArrayOf(0.62f, 0.8f, 0.96f)
        val wpx = (m.widthPixels * sizes[sizeIdx]).toInt()
        val hpx = minOf((wpx * 1.55f).toInt(), (m.heightPixels * 0.82f).toInt())
        p.width = wpx
        p.height = hpx
        if (first) {
            p.x = (m.widthPixels - wpx) / 2
            p.y = (m.heightPixels * 0.06f).toInt()
        } else {
            val pv = panel ?: return
            try {
                wm?.updateViewLayout(pv, p)
            } catch (_: Exception) {
            }
        }
    }

    private fun startLive() {
        val l = live ?: return
        val s = Core.store.all()
        Core.engine.start()
        l.connect(s.optString("tiktokUser"), s.optString("chatSelector"), s.optString("giftSelector"))
    }

    inner class OvApi {
        @JavascriptInterface
        fun getSettings(): String {
            val o = Core.store.all()
            o.put("ttLogged", Cookies.loggedIn())
            o.put("ver", "overlay")
            o.put("overlay", true)
            return o.toString()
        }

        @JavascriptInterface
        fun saveSettings(json: String) {
        }

        @JavascriptInterface
        fun connectLive() {
            main.post { startLive() }
        }

        @JavascriptInterface
        fun disconnectLive() {
            main.post {
                live?.disconnect()
                Core.emit(JSONObject().put("t", "live").put("v", "off").put("msg", ""))
            }
        }

        @JavascriptInterface
        fun openUrl(url: String) {
        }
    }

    override fun onDestroy() {
        sink?.let { Core.removeSink(it) }
        sink = null
        live?.disconnect()
        live = null
        try {
            panel?.let { wm?.removeView(it) }
        } catch (_: Exception) {
        }
        try {
            ui?.destroy()
        } catch (_: Exception) {
        }
        panel = null
        ui = null
        Core.overlayRunning = false
        Core.engine.stop()
        Core.emit(JSONObject().put("t", "overlay").put("v", false))
        Core.emit(JSONObject().put("t", "live").put("v", "off").put("msg", ""))
        super.onDestroy()
    }

    companion object {
        const val ACTION_STOP = "com.renzz.nexora.STOP_OVERLAY"
        private const val CH = "nexora_overlay"
        private const val NID = 21
    }
}
