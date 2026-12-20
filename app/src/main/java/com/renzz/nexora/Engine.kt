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
        var text: String,
        var count: Int,
        val score: Int,
        val ts: Long = System.currentTimeMillis()
    )

    private val brain = Brain(store)
    private val voice = Voice(ctx)
    private val items = ArrayList<Ev>()
    private val thanked = HashMap<String, Long>()
    private val greeted = HashSet<String>()
    private val likedAt = HashMap<String, Long>()
    private val followed = HashSet<String>()

    private val signal = Semaphore(0)

    @Volatile
    private var running = false

    @Volatile
    private var lastEnd = 0L

    @Volatile
    private var lastError = ""

    @Volatile
    private var lastErrAt = 0L

    @Volatile
    private var lastJoinSpeak = 0L

    @Volatile
    private var lastLikeSpeak = 0L
    private var worker: Thread? = null

    @Volatile
    private var gen = 0

    private fun emit(build: JSONObject.() -> Unit) {
        emitter(JSONObject().apply(build))
    }

    fun start() {
        if (running) return
        synchronized(greeted) { greeted.clear() }
        synchronized(likedAt) { likedAt.clear() }
        synchronized(followed) { followed.clear() }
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

    fun statusJson(): JSONObject = JSONObject()
        .put("antrean", synchronized(items) { items.size })
        .put("suaraSiap", voice.isReady)
        .put("bahasaIndonesiaOk", voice.langOk)
        .put("mesinSuara", voice.engineName)
        .put("errorTerakhir", lastError)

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
            else -> score >= 1 || t.length >= 6
        }
        if (!ok || t.length < 2 || !Regex("[\\p{L}\\p{N}]{2}").containsMatchIn(t)) return
        enqueue(Ev("comment", user, t, 1, score))
    }

    /** Pintu masuk semua kejadian dari halaman live TikTok. */
    fun onLiveEvent(kind: String, user: String, text: String, count: Int) {
        when (kind) {
            "chat" -> onComment(user, text)
            "gift" -> onGift(user, text, count)
            "join" -> onJoin(user)
            "like" -> onLike(user, count)
            "follow" -> onFollow(user)
            "share" -> emit { put("t", "share"); put("user", user) }
        }
    }

    private fun hasQueued(kind: String): Boolean = synchronized(items) { items.any { it.kind == kind } }

    private fun onJoin(user: String) {
        val u = user.trim()
        if (u.isEmpty()) return
        emit { put("t", "join"); put("user", u) }
        if (!store.all().optBoolean("greetJoins", true)) return
        val now = System.currentTimeMillis()
        if (now - lastJoinSpeak < 12000 && !hasQueued("join")) return
        synchronized(greeted) {
            if (greeted.contains(u)) return
            if (greeted.size > 600) greeted.clear()
            greeted.add(u)
        }
        enqueueBatch("join", u, 1)
    }

    private fun onLike(user: String, count: Int) {
        val u = user.trim()
        if (u.isEmpty()) return
        emit { put("t", "like"); put("user", u); put("count", count) }
        if (!store.all().optBoolean("thankLikes", true)) return
        val now = System.currentTimeMillis()
        if (now - lastLikeSpeak < 25000 && !hasQueued("like")) return
        synchronized(likedAt) {
            val last = likedAt[u]
            if (last != null && now - last < 90000) return
            if (likedAt.size > 600) likedAt.clear()
            likedAt[u] = now
        }
        enqueueBatch("like", u, 0)
    }

    private fun onFollow(user: String) {
        val u = user.trim()
        if (u.isEmpty()) return
        emit { put("t", "follow"); put("user", u) }
        if (!store.all().optBoolean("thankFollows", true)) return
        synchronized(followed) {
            if (followed.contains(u)) return
            followed.add(u)
        }
        enqueue(Ev("follow", u, "", 1, 8))
    }

    private fun enqueueBatch(kind: String, user: String, score: Int) {
        synchronized(items) {
            val ex = items.firstOrNull { it.kind == kind }
            if (ex != null) {
                val names = ex.text.split(", ")
                if (!names.contains(user) && names.size < 4) ex.text = ex.text + ", " + user
                return
            }
            items.add(Ev(kind, "", user, 1, score))
        }
        signal.release()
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
        if (Regex("\\b(sebut|sapa|panggil|bilang|ucapkan|sampaikan|katakan|nyanyi|ceritakan|jelaskan|tolong|coba|ayo|dong|salam)").containsMatchIn(l)) return 2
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
                val victim = items.filter { it.kind == "comment" || it.kind == "join" || it.kind == "like" }
                    .minWithOrNull(compareBy<Ev>({ it.score }, { it.ts })) ?: break
                items.remove(victim)
            }
        }
        signal.release()
    }

    private fun pick(): Ev? = synchronized(items) {
        val now = System.currentTimeMillis()
        items.removeAll {
            (it.kind == "comment" && now - it.ts > 30_000) || (it.kind == "gift" && now - it.ts > 90_000) ||
                ((it.kind == "join" || it.kind == "like") && now - it.ts > 40_000) || (it.kind == "follow" && now - it.ts > 90_000)
        }
        // sapaan & like ditunda ±4 detik agar bisa digabung
        val ready = items.filter { (it.kind != "join" && it.kind != "like") || now - it.ts >= 4000 }
        val chosen = ready.firstOrNull { it.kind == "manual" }
            ?: ready.firstOrNull { it.kind == "gift" }
            ?: ready.firstOrNull { it.kind == "follow" }
            ?: ready.maxWithOrNull(compareBy<Ev>({ it.score }, { it.ts }))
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
            "join" -> "[PENONTON BARU] ${e.text} baru bergabung ke live. Sapa mereka dengan hangat dan singkat, sebut namanya."
            "like" -> "[LIKE] ${e.text} menekan like. Ucapkan terima kasih singkat."
            "follow" -> "[FOLLOW] ${e.user} baru saja mengikuti. Ucapkan terima kasih dengan hangat."
            else -> e.text
        }
        val reply = try {
            Brain.clean(brain.reply(prompt))
        } catch (ex: Exception) {
            val msg = ex.message ?: "Gagal memanggil Gemini."
            lastError = msg
            lastErrAt = System.currentTimeMillis()
            emit { put("t", "error"); put("msg", "Nexora tidak bisa menjawab: $msg") }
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
        if (e.kind == "join") lastJoinSpeak = System.currentTimeMillis()
        if (e.kind == "like") lastLikeSpeak = System.currentTimeMillis()
        val ctxText = if (e.kind == "join") "Penonton baru: " + e.text
        else if (e.kind == "like") "Like dari " + e.text
        else if (e.kind == "follow") "Follow baru"
        else if (e.kind == "gift") "Gift ${e.text}" + (if (e.count > 1) " x${e.count}" else "") else e.text
        speak(reply, if (e.kind == "manual" || e.kind == "join" || e.kind == "like") "" else e.user, ctxText)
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
            val now = System.currentTimeMillis()
            if (now - lastErrAt > 30000) {
                lastErrAt = now
                val why = when {
                    voice.failed || !voice.isReady -> "Mesin suara HP belum siap. Pasang Google Speech Services lalu buka pengaturan suara HP."
                    !voice.langOk -> "Bahasa Indonesia belum ada di mesin suara. Unduh data suara Indonesia di pengaturan suara HP."
                    else -> "Suara gagal diputar. Cek volume media HP dan coba Tes suara di Pengaturan."
                }
                lastError = why
                emit { put("t", "error"); put("msg", why) }
            }
            try {
                Thread.sleep(900L + reply.length * 55L)
            } catch (_: InterruptedException) {
            }
        }
        emit { put("t", "endsay") }
        emit { put("t", "state"); put("v", "idle") }
    }
}
