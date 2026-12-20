package com.renzz.nexora

import android.content.Context
import android.media.AudioAttributes
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** Suara Nexora memakai TextToSpeech Android (mesin Google bila ada, lalu bawaan HP). */
class Voice(ctx: Context) {
    private val app = ctx.applicationContext
    private var tts: TextToSpeech? = null

    @Volatile
    var isReady = false
        private set

    @Volatile
    var langOk = true
        private set

    @Volatile
    var failed = false
        private set

    @Volatile
    var engineName = ""
        private set

    @Volatile
    private var latch: CountDownLatch? = null

    init {
        create(true)
    }

    private fun googleInstalled(): Boolean = try {
        app.packageManager.getPackageInfo("com.google.android.tts", 0)
        true
    } catch (e: Exception) {
        false
    }

    private fun create(preferGoogle: Boolean) {
        val useGoogle = preferGoogle && googleInstalled()
        var holder: TextToSpeech? = null
        val listener = TextToSpeech.OnInitListener { status ->
            val t = holder
            if (status == TextToSpeech.SUCCESS && t != null) {
                try {
                    t.setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                } catch (_: Exception) {
                }
                val r = t.setLanguage(Locale("id", "ID"))
                if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                    langOk = false
                    t.setLanguage(Locale.getDefault())
                } else {
                    langOk = true
                }
                engineName = if (useGoogle) "com.google.android.tts" else (t.defaultEngine ?: "")
                tts = t
                isReady = true
            } else if (useGoogle) {
                try {
                    t?.shutdown()
                } catch (_: Exception) {
                }
                create(false)
            } else {
                failed = true
            }
        }
        holder = if (useGoogle) TextToSpeech(app, listener, "com.google.android.tts") else TextToSpeech(app, listener)
    }

    /** Membacakan teks dan menunggu selesai. Mengembalikan true hanya bila suara benar-benar diputar. */
    fun speakBlocking(text: String, rate: Float, pitch: Float, onWord: (Int, Int) -> Unit): Boolean {
        var waited = 0
        while (!isReady && !failed && waited < 6000) {
            try {
                Thread.sleep(100)
            } catch (e: InterruptedException) {
                return false
            }
            waited += 100
        }
        val t = tts
        if (!isReady || t == null) return false

        val done = CountDownLatch(1)
        latch = done
        val started = AtomicBoolean(false)
        val err = AtomicBoolean(false)
        t.setSpeechRate(rate)
        t.setPitch(pitch)
        t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {
                started.set(true)
            }

            override fun onDone(utteranceId: String?) {
                done.countDown()
            }

            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) {
                err.set(true)
                done.countDown()
            }

            override fun onError(utteranceId: String?, errorCode: Int) {
                err.set(true)
                done.countDown()
            }

            override fun onStop(utteranceId: String?, interrupted: Boolean) {
                done.countDown()
            }

            override fun onRangeStart(utteranceId: String?, start: Int, end: Int, frame: Int) {
                started.set(true)
                onWord(start, end)
            }
        })
        val res = t.speak(text, TextToSpeech.QUEUE_FLUSH, null, "nx" + System.nanoTime())
        if (res != TextToSpeech.SUCCESS) return false

        val maxMs = minOf(45000L, 8000L + text.length * 130L)
        val t0 = System.currentTimeMillis()
        try {
            while (!done.await(400, TimeUnit.MILLISECONDS)) {
                val el = System.currentTimeMillis() - t0
                if ((!started.get() && el > 6000) || el > maxMs) {
                    t.stop()
                    break
                }
            }
        } catch (e: InterruptedException) {
            return false
        }
        return started.get() && !err.get()
    }

    fun stop() {
        tts?.stop()
        latch?.countDown()
    }

    fun shutdown() {
        stop()
        tts?.shutdown()
        tts = null
    }
}
