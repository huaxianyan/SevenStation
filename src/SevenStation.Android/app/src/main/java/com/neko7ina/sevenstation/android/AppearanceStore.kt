package com.neko7ina.sevenstation.android

import android.content.Context
import android.content.res.Configuration
import org.json.JSONObject

/**
 * Appearance is per device, so the phone keeps it here instead of in Core. The page adopts
 * this on load and mirrors changes back, keeping its own localStorage copy in sync.
 */
data class Appearance(
    val theme: String = "system",
    val palette: String = "paper",
    val bubble: String = "tint",
    val fontBody: String = "m",
    val fontWork: String = "m",
    val fontUi: String = "m",
    val dynamicColor: Boolean = true,
    val enterKey: String = "send",
) {
    /**
     * Same shape appearance.js reads, so the page can adopt it without translation. [colors] only
     * carries values when dynamic colour is on - the page cannot derive them without the wallpaper.
     */
    fun toJson(colors: Map<String, String>? = null): String = JSONObject().apply {
        put("theme", theme)
        put("palette", palette)
        put("bubble", bubble)
        put("dynamicColor", dynamicColor)
        put("enterKey", enterKey)
        if (colors != null) put("colors", JSONObject(colors.toMap()))
        put("fonts", JSONObject().apply {
            put("body", fontBody)
            put("work", fontWork)
            put("ui", fontUi)
        })
    }.toString()
}

class AppearanceStore(context: Context) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    var value: Appearance
        get() = Appearance(
            theme = prefs.getString(KEY_THEME, null) ?: "system",
            palette = prefs.getString(KEY_PALETTE, null) ?: "paper",
            bubble = prefs.getString(KEY_BUBBLE, null) ?: "tint",
            fontBody = prefs.getString(KEY_FONT_BODY, null) ?: "m",
            fontWork = prefs.getString(KEY_FONT_WORK, null) ?: "m",
            fontUi = prefs.getString(KEY_FONT_UI, null) ?: "m",
            dynamicColor = prefs.getBoolean(KEY_DYNAMIC, true),
            enterKey = prefs.getString(KEY_ENTER, null) ?: "send",
        )
        set(value) {
            prefs.edit()
                .putString(KEY_THEME, value.theme)
                .putString(KEY_PALETTE, value.palette)
                .putString(KEY_BUBBLE, value.bubble)
                .putString(KEY_FONT_BODY, value.fontBody)
                .putString(KEY_FONT_WORK, value.fontWork)
                .putString(KEY_FONT_UI, value.fontUi)
                .putBoolean(KEY_DYNAMIC, value.dynamicColor)
                .putString(KEY_ENTER, value.enterKey)
                .apply()
        }

    /** Resolved light/dark, so the native screens and the page use the same one. */
    fun isDark(): Boolean = when (value.theme) {
        "light" -> false
        "dark" -> true
        else -> (appContext.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
    }

    /** Full state for the page, including the wallpaper-derived accent when dynamic colour is on. */
    fun json(): String {
        val current = value
        val colors = if (current.dynamicColor) {
            accentColors(appContext, isDark(), true)
        } else {
            null
        }
        return current.toJson(colors)
    }

    /** True when the system can supply a wallpaper palette at all (Android 12+). */
    fun dynamicColorSupported(): Boolean =
        android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S

    private companion object {
        const val NAME = "sevenstation"
        const val KEY_THEME = "theme"
        const val KEY_PALETTE = "palette"
        const val KEY_BUBBLE = "bubble"
        const val KEY_FONT_BODY = "font.body"
        const val KEY_FONT_WORK = "font.work"
        const val KEY_FONT_UI = "font.ui"
        const val KEY_DYNAMIC = "dynamicColor"
        const val KEY_ENTER = "enterKey"
    }
}
