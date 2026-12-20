package com.renzz.nexora

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Suara Nexora memakai TextToSpeech bawaan Android. */
class Voice(ctx: Context) {
    private var tts: TextToSpeech? = null

    @Volatile
    private var ready = false

    @Volatile
    private var latch: CountDownLatch? = null

    init {
        tts = TextToSpeech(ctx.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val t = tts
                if (t != null) {
                    val r = t.setLanguage(Locale("id", "ID"))
                    if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                        t.setLanguage(Locale.getDefault())
                    }
                    ready = true
                }
            }
        }
    }

    /** Membacakan teks dan menunggu sampai selesai. Mengembalikan false bila TTS tidak tersedia. */
    fun speakBlocking(text: String, rate: Float, pitch: Float, onWord: (Int, Int) -> Unit): Boolean {
        val t = tts ?: return false
        var waited = 0
        while (!ready && waited < 5000) {
            try {
                Thread.sleep(100)
            } catch (e: InterruptedException) {
                return false
            }
            waited += 100
        }
        if (!ready) return false

        val done = CountDownLatch(1)
        latch = done
        t.setSpeechRate(rate)
        t.setPitch(pitch)
        t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}

            override fun onDone(utteranceId: String?) {
                done.countDown()
            }

            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) {
                done.countDown()
            }

            override fun onError(utteranceId: String?, errorCode: Int) {
                done.countDown()
            }

            override fun onStop(utteranceId: String?, interrupted: Boolean) {
                done.countDown()
            }

            override fun onRangeStart(utteranceId: String?, start: Int, end: Int, frame: Int) {
                onWord(start, end)
            }
        })
        val id = "nx" + System.nanoTime()
        val res = t.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)
        if (res != TextToSpeech.SUCCESS) return false
        try {
            done.await(60, TimeUnit.SECONDS)
        } catch (e: InterruptedException) {
            return false
        }
        return true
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
