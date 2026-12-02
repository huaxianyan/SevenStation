package com.neko7ina.sevenstation.android

import android.content.Context
import org.json.JSONObject

/**
 * Appearance is per device, so the phone keeps it here instead of in Core. The page adopts
 * this on load and mirrors changes back, keeping its own localStorage copy in sync.
 */
data class Appearance(
    val theme: String = "system",
    val palette: String = "paper",
    val fontBody: String = "m",
    val fontWork: String = "m",
    val fontUi: String = "m",
) {
    /** Same shape appearance.js reads, so the page can adopt it without translation. */
    fun toJson(): String = JSONObject().apply {
        put("theme", theme)
        put("palette", palette)
        put("fonts", JSONObject().apply {
            put("body", fontBody)
            put("work", fontWork)
            put("ui", fontUi)
        })
    }.toString()
}

class AppearanceStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    var value: Appearance
        get() = Appearance(
            theme = prefs.getString(KEY_THEME, null) ?: "system",
            palette = prefs.getString(KEY_PALETTE, null) ?: "paper",
            fontBody = prefs.getString(KEY_FONT_BODY, null) ?: "m",
            fontWork = prefs.getString(KEY_FONT_WORK, null) ?: "m",
            fontUi = prefs.getString(KEY_FONT_UI, null) ?: "m",
        )
        set(value) {
            prefs.edit()
                .putString(KEY_THEME, value.theme)
                .putString(KEY_PALETTE, value.palette)
                .putString(KEY_FONT_BODY, value.fontBody)
                .putString(KEY_FONT_WORK, value.fontWork)
                .putString(KEY_FONT_UI, value.fontUi)
                .apply()
        }

    private companion object {
        const val NAME = "sevenstation"
        const val KEY_THEME = "theme"
        const val KEY_PALETTE = "palette"
        const val KEY_FONT_BODY = "font.body"
        const val KEY_FONT_WORK = "font.work"
        const val KEY_FONT_UI = "font.ui"
    }
}
