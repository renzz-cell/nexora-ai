package com.renzz.nexora

import android.content.Context
import android.webkit.CookieManager
import org.json.JSONObject

/** Penyimpanan pengaturan (private di memori aplikasi). */
class Store(ctx: Context) {
    private val sp = ctx.applicationContext.getSharedPreferences("nexora", Context.MODE_PRIVATE)

    private val defaults: JSONObject = JSONObject()
        .put("apiKey", "")
        .put("model", "gemini-3.5-flash-lite")
        .put("tiktokUser", "")
        .put("voiceRate", 1.05)
        .put("voicePitch", 0.9)
        .put("persona", "")
        .put("replyMode", "smart")
        .put("cooldown", 3)
        .put("thankGifts", true)
        .put("autoLive", false)
        .put("greetJoins", true)
        .put("thankLikes", true)
        .put("thankFollows", true)
        .put("maxQueue", 6)
        .put("quality", 2)
        .put("chatSelector", "")
        .put("giftSelector", "")

    @Synchronized
    fun all(): JSONObject {
        val cur = try {
            JSONObject(sp.getString("settings", "{}") ?: "{}")
        } catch (e: Exception) {
            JSONObject()
        }
        val out = JSONObject(defaults.toString())
        for (k in cur.keys()) out.put(k, cur.get(k))
        return out
    }

    @Synchronized
    fun save(json: JSONObject) {
        val cur = all()
        for (k in json.keys()) {
            if (defaults.has(k)) cur.put(k, json.get(k))
        }
        sp.edit().putString("settings", cur.toString()).apply()
    }

    @Synchronized
    fun put(key: String, value: Any) {
        val cur = all()
        cur.put(key, value)
        sp.edit().putString("settings", cur.toString()).apply()
    }
}

object Cookies {
    fun loggedIn(): Boolean {
        val c = CookieManager.getInstance().getCookie("https://www.tiktok.com") ?: return false
        return c.contains("sessionid=")
    }

    fun clear() {
        val cm = CookieManager.getInstance()
        cm.removeAllCookies(null)
        cm.flush()
    }
}
