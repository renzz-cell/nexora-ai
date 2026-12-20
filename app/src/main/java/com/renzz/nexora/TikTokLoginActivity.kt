package com.renzz.nexora

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/** Layar login TikTok. Sesi tersimpan di cookie WebView dan dipakai LiveLink. */
class TikTokLoginActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var store: Store
    private var profileTried = false
    private var pagesAfterProfile = 0
    private var finishing = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)

        val col = LinearLayout(this)
        col.orientation = LinearLayout.VERTICAL
        col.setBackgroundColor(Color.parseColor("#02080C"))

        val bar = LinearLayout(this)
        bar.orientation = LinearLayout.HORIZONTAL
        bar.gravity = Gravity.CENTER_VERTICAL
        bar.setPadding(dp(16), dp(10), dp(10), dp(10))

        val title = TextView(this)
        title.text = "Login TikTok"
        title.setTextColor(Color.parseColor("#E6FDFF"))
        title.textSize = 18f
        title.typeface = Typeface.DEFAULT_BOLD
        bar.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))

        val done = Button(this)
        done.text = "Selesai"
        done.setTextColor(Color.parseColor("#02080C"))
        done.setBackgroundColor(Color.parseColor("#6DF4FF"))
        done.setOnClickListener { finishLogin() }
        bar.addView(done, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44)))
        col.addView(bar)

        web = WebView(this)
        web.setBackgroundColor(Color.BLACK)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            userAgentString =
                "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"
        }
        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(web, true)
        web.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                if (view == null || finishing) return
                if (!Cookies.loggedIn()) return
                if (!profileTried) {
                    profileTried = true
                    view.loadUrl("https://www.tiktok.com/profile")
                    return
                }
                pagesAfterProfile++
                val m = Regex("tiktok\\.com/@([^/?#]+)").find(url ?: "")
                if (m != null) {
                    if (store.all().optString("tiktokUser").isBlank()) {
                        store.put("tiktokUser", m.groupValues[1])
                    }
                    finishLogin()
                } else if (pagesAfterProfile >= 2) {
                    finishLogin()
                }
            }
        }
        col.addView(web, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(col)
        web.loadUrl("https://www.tiktok.com/login")
    }

    private fun finishLogin() {
        if (finishing) return
        finishing = true
        CookieManager.getInstance().flush()
        setResult(if (Cookies.loggedIn()) RESULT_OK else RESULT_CANCELED)
        finish()
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    override fun onDestroy() {
        try {
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
        } catch (_: Exception) {
        }
        super.onDestroy()
    }
}
