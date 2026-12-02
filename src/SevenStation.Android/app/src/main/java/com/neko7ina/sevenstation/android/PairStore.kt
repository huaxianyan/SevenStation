package com.neko7ina.sevenstation.android

import android.content.Context

/**
 * Remember which Core is connected. A phone has one connection, no device list needed.
 *
 * The token is a credential, so it lives only in the app sandbox SharedPreferences.
 */
class PairStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    var target: WebTarget?
        get() {
            val base = prefs.getString(KEY_BASE, null) ?: return null
            val token = prefs.getString(KEY_TOKEN, null) ?: return null
            if (base.isEmpty() || token.isEmpty()) return null
            return WebTarget(base, token)
        }
        set(value) {
            val editor = prefs.edit()
            if (value == null) {
                editor.remove(KEY_BASE).remove(KEY_TOKEN)
            } else {
                editor.putString(KEY_BASE, value.baseUrl).putString(KEY_TOKEN, value.token)
            }
            editor.apply()
        }

    private companion object {
        const val NAME = "sevenstation"
        const val KEY_BASE = "core.base"
        const val KEY_TOKEN = "core.token"
    }
}
