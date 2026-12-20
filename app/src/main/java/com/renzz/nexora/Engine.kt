package com.renzz.nexora

import android.content.Context
import org.json.JSONObject
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/**
 * Mesin live: menerima komentar & gift, memilih yang layak dijawab,
 * bertanya ke Gemini, lalu membacakan jawabannya.
 */
class Engine(ctx: Context, private val store: Store, private val emitter: (JSONObject) -> Unit) {

    private class Ev(
        val kind: String,
        val user: String,
        val text: String,
        var count: Int,
        val score: Int,
        val ts: Long = System.currentTimeMillis()
    )

    private val brain = Brain(store)
    private val voice = Voice(ctx)
    private val items = ArrayList<Ev>()
    private val thanked = HashMap<String, Long>()
    private val signal = Semaphore(0)

    @Volatile
    private var running = false

    @Volatile
    private var lastEnd = 0L
    private var worker: Thread? = null

    @Volatile
    private var gen = 0

    private fun emit(build: JSONObject.() -> Unit) {
        emitter(JSONObject().apply(build))
    }

    fun start() {
        if (running) return
        running = true
        val myGen = ++gen
        val th = Thread { loop(myGen) }
        th.isDaemon = true
        th.name = "nexora-engine"
        th.start()
        worker = th
    }

    fun stop() {
        running = false
        signal.release()
        voice.stop()
        synchronized(items) { items.clear() }
    }

    fun shutdown() {
        stop()
        voice.shutdown()
    }

    fun stopTalking() {
        voice.stop()
    }

    fun resetMemory() {
        brain.reset()
    }

    // ---------- masukan ----------

    fun onComment(user: String, text: String) {
        val t = text.trim()
        if (t.isEmpty()) return
        emit { put("t", "comment"); put("user", user); put("text", t) }
        val mode = store.all().optString("replyMode", "smart")
        val score = scoreOf(t)
        val ok = when (mode) {
            "all" -> true
            "mention" -> score >= 3
            else -> score >= 1 || t.length >= 24
        }
        if (!ok || t.length < 2) return
        enqueue(Ev("comment", user, t, 1, score))
    }

    fun onGift(user: String, gift: String, count: Int) {
        emit { put("t", "gift"); put("user", user); put("gift", gift); put("count", count) }
        if (!store.all().optBoolean("thankGifts", true)) return
        val key = "$user|$gift"
        val last = synchronized(thanked) { thanked[key] }
        if (last != null && System.currentTimeMillis() - last < 8000) return
        enqueue(Ev("gift", user, gift, count, 9))
    }

    fun ask(text: String) {
        val t = text.trim()
        if (t.isEmpty()) return
        enqueue(Ev("manual", "Host", t, 1, 99))
    }

    fun speakTest() {
        val th = Thread {
            speak("Halo, aku Nexora, asisten hologram yang dikembangkan oleh Renzz.", "", "")
        }
        th.isDaemon = true
        th.start()
    }

    private fun scoreOf(t: String): Int {
        val l = t.lowercase()
        if (l.contains("nexora") || l.contains("nexo ")) return 3
        if (l.contains("?") || Regex("^(apa|siapa|kenapa|gimana|bagaimana|kapan|dimana|di mana|berapa|bisa|boleh|apakah|kok|why|what|how|who|can|where|when)\\b").containsMatchIn(l)) return 2
        if (Regex("^(halo|hai|hi|hello|hey|p+|assalam|salam|selamat|pagi|siang|sore|malam|permisi)\\b").containsMatchIn(l)) return 1
        return 0
    }

    private fun enqueue(e: Ev) {
        val max = store.all().optInt("maxQueue", 6).coerceIn(2, 20)
        synchronized(items) {
            if (e.kind == "gift") {
                val ex = items.firstOrNull { it.kind == "gift" && it.user == e.user && it.text == e.text }
                if (ex != null) {
                    if (e.count > ex.count) ex.count = e.count
                    return
                }
            }
            items.add(e)
            while (items.size > max) {
                val victim = items.filter { it.kind == "comment" }
                    .minWithOrNull(compareBy<Ev>({ it.score }, { it.ts })) ?: break
                items.remove(victim)
            }
        }
        signal.release()
    }

    private fun pick(): Ev? = synchronized(items) {
        val now = System.currentTimeMillis()
        items.removeAll { (it.kind == "comment" && now - it.ts > 30_000) || (it.kind == "gift" && now - it.ts > 90_000) }
        val chosen = items.firstOrNull { it.kind == "manual" }
            ?: items.firstOrNull { it.kind == "gift" }
            ?: items.maxWithOrNull(compareBy<Ev>({ it.score }, { it.ts }))
        if (chosen != null) items.remove(chosen)
        chosen
    }

    // ---------- pemrosesan ----------

    private fun loop(myGen: Int) {
        while (running && myGen == gen) {
            val e = pick()
            if (e == null) {
                try {
                    signal.tryAcquire(700, TimeUnit.MILLISECONDS)
                } catch (_: InterruptedException) {
                }
                continue
            }
            if (e.kind != "manual") {
                val cd = store.all().optInt("cooldown", 3) * 1000L
                val wait = lastEnd + cd - System.currentTimeMillis()
                if (wait > 0) {
                    try {
                        Thread.sleep(wait)
                    } catch (_: InterruptedException) {
                    }
                }
            }
            if (!running || myGen != gen) break
            handle(e)
            lastEnd = System.currentTimeMillis()
        }
    }

    private fun handle(e: Ev) {
        emit { put("t", "state"); put("v", "thinking") }
        val prompt = when (e.kind) {
            "gift" -> "[GIFT] ${e.user} mengirim gift \"${e.text}\"" +
                (if (e.count > 1) " sebanyak ${e.count}x" else "") + ". Sambut dan ucapkan terima kasih."
            "comment" -> "[KOMENTAR dari ${e.user}] ${e.text}"
            else -> e.text
        }
        val reply = try {
            Brain.clean(brain.reply(prompt))
        } catch (ex: Exception) {
            val msg = ex.message ?: "Gagal memanggil Gemini."
            emit { put("t", "error"); put("msg", msg) }
            emit { put("t", "state"); put("v", "idle") }
            try {
                Thread.sleep(4000)
            } catch (_: InterruptedException) {
            }
            return
        }
        if (e.kind == "gift") synchronized(thanked) { thanked["${e.user}|${e.text}"] = System.currentTimeMillis() }
        if (reply.isBlank()) {
            emit { put("t", "state"); put("v", "idle") }
            return
        }
        val ctxText = if (e.kind == "gift") "Gift ${e.text}" + (if (e.count > 1) " x${e.count}" else "") else e.text
        speak(reply, if (e.kind == "manual") "" else e.user, ctxText)
    }

    private fun speak(reply: String, to: String, ctxText: String) {
        val s = store.all()
        emit { put("t", "say"); put("text", reply); put("to", to); put("ctx", ctxText.take(80)) }
        emit { put("t", "state"); put("v", "speaking") }
        val ok = voice.speakBlocking(
            reply,
            s.optDouble("voiceRate", 1.05).toFloat(),
            s.optDouble("voicePitch", 0.9).toFloat()
        ) { st, en ->
            emit { put("t", "word"); put("s", st); put("e", en) }
        }
        if (!ok) {
            try {
                Thread.sleep(900L + reply.length * 55L)
            } catch (_: InterruptedException) {
            }
        }
        emit { put("t", "endsay") }
        emit { put("t", "state"); put("v", "idle") }
    }
}
