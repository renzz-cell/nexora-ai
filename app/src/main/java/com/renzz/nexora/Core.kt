package com.renzz.nexora

import android.content.Context
import org.json.JSONObject
import java.util.concurrent.CopyOnWriteArrayList

/** Objek bersama: pengaturan + mesin live, dipakai MainActivity dan OverlayService. */
object Core {
    private var inited = false
    lateinit var store: Store
    lateinit var engine: Engine

    @Volatile
    var overlayRunning = false

    private val sinks = CopyOnWriteArrayList<(JSONObject) -> Unit>()

    @Synchronized
    fun init(ctx: Context) {
        if (inited) return
        inited = true
        val app = ctx.applicationContext
        store = Store(app)
        engine = Engine(app, store) { emit(it) }
    }

    fun addSink(s: (JSONObject) -> Unit) {
        sinks.add(s)
    }

    fun removeSink(s: (JSONObject) -> Unit) {
        sinks.remove(s)
    }

    fun emit(o: JSONObject) {
        for (s in sinks) {
            try {
                s(o)
            } catch (_: Exception) {
            }
        }
    }
}
