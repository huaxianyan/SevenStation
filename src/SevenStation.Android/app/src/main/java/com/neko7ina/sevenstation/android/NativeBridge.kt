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
    /* The drawer lives in the page, so the back button needs to be told when it is open. */
    val sidebar: Boolean = false,
    val files: Boolean = false,
    val terminal: Boolean = false,
    val export: Boolean = false,
    val compact: Boolean = false,
    val address: String = "",
    val coreVersion: String = "",
    val agent: String = "",
    val workspaces: List<String> = emptyList(),
    /* Actual colours from the page's stylesheet, so the bar and the settings screen follow the palette in use. */
    val bg: String = "",
    val fg: String = "",
    val muted: String = "",
    val border: String = "",
    val card: String = "",
    val active: String = "",
    /* Drawer contents; empty while the page has not sent any yet. */
    val conversations: List<ConversationItem> = emptyList(),
    val currentId: String = "",
    val total: Int = 0,
)

/**
 * One row of the drawer. The page owns the conversations, so these are a read-only mirror: every
 * action goes back through [NativeBridge.listCall] instead of being applied here.
 */
data class ConversationItem(
    val id: String,
    val title: String,
    val workspace: String,
    val updatedAt: Long,
    val working: Boolean,
    val ready: Boolean,
)

/**
 * The page talks to Compose through one injected object. Only the paired Core host may push
 * state: the WebView can navigate, and anything else loading in it must not drive native UI.
 */
class NativeBridge(
    private val allowedHosts: Set<String>,
    private val onState: (HeaderState) -> Unit,
    private val onOpenSettings: () -> Unit,
    private val onListCall: (String) -> Unit,
) {
    // Written from onPageStarted on the main thread, read from the JS bridge thread.
    @Volatile
    private var pageHost: String? = null

    fun notePageUrl(url: String?) {
        pageHost = url?.let { runCatching { Uri.parse(it).host }.getOrNull() }
    }

    /**
     * Set by the host: returns the current appearance as JSON. Reads SharedPreferences, not
     * Compose state, because the JS bridge thread calls this outside the main thread.
     */
    @Volatile
    var appearanceProvider: (() -> String)? = null

    @JavascriptInterface
    fun readAppearance(): String = appearanceProvider?.invoke() ?: ""

    @JavascriptInterface
    fun syncState(payload: String) {
        if (pageHost !in allowedHosts) return
        val state = parse(payload) ?: return
        onState(state)
    }

    @JavascriptInterface
    fun openSettings() {
        if (pageHost !in allowedHosts) return
        onOpenSettings()
    }

    /**
     * A drawer action, forwarded to the page as JSON. The page owns the conversation list and all
     * the dialogs around it, so the native drawer never mutates anything on its own.
     */
    @JavascriptInterface
    fun listCall(payload: String) {
        if (pageHost !in allowedHosts) return
        onListCall(payload)
    }

    private fun parse(payload: String): HeaderState? = runCatching {
        val json = JSONObject(payload)
        HeaderState(
            title = json.optString("title").ifEmpty { "新对话" },
            workspace = json.optString("cwd"),
            busy = json.optBoolean("busy"),
            usage = json.optString("usage"),
            sidebar = json.optBoolean("sidebar"),
            files = json.optBoolean("files"),
            terminal = json.optBoolean("terminal"),
            export = json.optBoolean("export"),
            compact = json.optBoolean("compact"),
            address = json.optString("address"),
            coreVersion = json.optString("version"),
            agent = json.optString("agent"),
            workspaces = json.optJSONArray("workspaces")?.let { array ->
                (0 until array.length()).mapNotNull { array.optString(it).ifEmpty { null } }
            } ?: emptyList(),
            bg = json.optString("bg"),
            fg = json.optString("fg"),
            muted = json.optString("muted"),
            border = json.optString("border"),
            card = json.optString("card"),
            active = json.optString("active"),
            currentId = json.optString("currentId"),
            total = json.optInt("total"),
            conversations = json.optJSONArray("conversations")?.let { array ->
                (0 until array.length()).mapNotNull { index ->
                    val item = array.optJSONObject(index) ?: return@mapNotNull null
                    val id = item.optString("id")
                    if (id.isEmpty()) return@mapNotNull null
                    ConversationItem(
                        id = id,
                        title = item.optString("title").ifEmpty { "新对话" },
                        workspace = item.optString("cwd"),
                        updatedAt = item.optLong("at"),
                        working = item.optBoolean("working"),
                        ready = item.optBoolean("ready"),
                    )
                }
            } ?: emptyList(),
        )
    }.getOrNull()
}
