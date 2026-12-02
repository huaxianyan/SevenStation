package com.neko7ina.sevenstation.android

import android.net.Uri
import android.webkit.JavascriptInterface
import org.json.JSONObject

/**
 * What the native top bar needs from the page. The page stays the owner of the thread; it
 * reports these facts on every header/composer change and Compose draws them.
 */
data class HeaderState(
    val title: String = "新对话",
    val workspace: String = "",
    val busy: Boolean = false,
    val usage: String = "",
    val files: Boolean = false,
    val terminal: Boolean = false,
    val export: Boolean = false,
    val compact: Boolean = false,
    /* Actual colours from the page's stylesheet, so the bar follows the palette and theme in use. */
    val bg: String = "",
    val fg: String = "",
    val muted: String = "",
    val border: String = "",
)

/**
 * The page talks to Compose through one injected object. Only the paired Core host may push
 * state: the WebView can navigate, and anything else loading in it must not drive native UI.
 */
class NativeBridge(
    private val allowedHost: String,
    private val onState: (HeaderState) -> Unit,
) {
    // Written from onPageStarted on the main thread, read from the JS bridge thread.
    @Volatile
    private var pageHost: String? = null

    fun notePageUrl(url: String?) {
        pageHost = url?.let { runCatching { Uri.parse(it).host }.getOrNull() }
    }

    @JavascriptInterface
    fun syncState(payload: String) {
        if (pageHost != allowedHost) return
        val state = parse(payload) ?: return
        onState(state)
    }

    private fun parse(payload: String): HeaderState? = runCatching {
        val json = JSONObject(payload)
        HeaderState(
            title = json.optString("title").ifEmpty { "新对话" },
            workspace = json.optString("cwd"),
            busy = json.optBoolean("busy"),
            usage = json.optString("usage"),
            files = json.optBoolean("files"),
            terminal = json.optBoolean("terminal"),
            export = json.optBoolean("export"),
            compact = json.optBoolean("compact"),
            bg = json.optString("bg"),
            fg = json.optString("fg"),
            muted = json.optString("muted"),
            border = json.optString("border"),
        )
    }.getOrNull()
}
