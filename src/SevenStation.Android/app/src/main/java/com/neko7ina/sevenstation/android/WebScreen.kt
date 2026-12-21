package com.neko7ina.sevenstation.android

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Configuration
import android.content.pm.PackageManager
import android.content.Intent
import android.graphics.Bitmap
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.net.Uri
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.ValueCallback
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.graphics.toArgb
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.foundation.isSystemInDarkTheme
import org.json.JSONObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The Core web UI. Seven Station lives in the page; on the phone this layer only puts it
 * into a WebView, guards the address boundary and hands the back key to the page own history.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebScreen(
    target: WebTarget,
    onReset: () -> Unit,
    /** First load finished, successfully or not: the native boot screen can step aside. */
    onSettled: () -> Unit = {},
) {
    var webView by remember { mutableStateOf<WebView?>(null) }
    var loading by remember { mutableStateOf(true) }
    var failure by remember { mutableStateOf<String?>(null) }
    var header by remember { mutableStateOf(HeaderState()) }
    var settingsOpen by remember { mutableStateOf(false) }

    // Android 17 gates every LAN connection behind ACCESS_LOCAL_NETWORK; without it a WebView load fails with net::ERR_LOCAL_NETWORK_PERMISSION_MISSING.
    val context = LocalContext.current

    val appearanceStore = remember { AppearanceStore(context) }
    var appearance by remember { mutableStateOf(appearanceStore.value) }
    val tunnelStore = remember { TunnelStore(context) }
    var tunnel by remember { mutableStateOf(tunnelStore.value) }

    // Failing to reach the home LAN is expected when away, so one attempt goes through the
    // tunnel; after that the state stays put to keep error dialogs from flapping.
    val scope = rememberCoroutineScope()
    var tunnelTried by remember { mutableStateOf(false) }
    var tunnelStarting by remember { mutableStateOf(false) }
    var tunnelError by remember { mutableStateOf<String?>(null) }
    // Once the page lives on loopback, a failure is the tunnel dying (network switch, sleep, peer
    // gone) rather than the LAN being out of reach, so it has to be restarted instead of retried.
    var usingTunnel by remember { mutableStateOf(false) }
    var lastTunnelRestart by remember { mutableStateOf(0L) }
    var settled by remember { mutableStateOf(false) }
    fun settle() {
        if (!settled) {
            settled = true
            onSettled()
        }
    }

    val asksLocalNetwork = Build.VERSION.SDK_INT >= 37
    val lacksLocalNetwork = asksLocalNetwork &&
        context.checkSelfPermission(Manifest.permission.ACCESS_LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED
    val permission =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) webView?.reload()
        }

    // The page opens a file picker for attachments. Both the launcher and the pending callback live
    // here rather than inside the WebView factory: that lambda is not a composable scope.
    var fileCallback by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    val filePicker = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val callback = fileCallback ?: return@rememberLauncherForActivityResult
        fileCallback = null
        callback.onReceiveValue(
            WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data),
        )
    }

    LaunchedEffect(Unit) {
        if (lacksLocalNetwork) permission.launch(Manifest.permission.ACCESS_LOCAL_NETWORK)
    }

    // Bar icons follow the page background: the page may be forced light or dark from settings,
    // so the system theme is not the right signal here.
    val barView = LocalView.current
    LaunchedEffect(header.bg) {
        val activity = context.findActivity() ?: return@LaunchedEffect
        val dark = isDarkColor(parseColor(header.bg, Color(0xFFF7F7F9)))
        WindowCompat.getInsetsController(activity.window, barView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    // Back closes the settings screen, then the drawer, then walks the web history, and finally
    // leaves the app: once paired, the pairing page is only reachable through "重新配对"
    // (targetSdk 36 no longer calls onBackPressed, so this takes the compatibility path).
    //
    // The drawer is asked about directly instead of reading a cached header field: the page is the
    // only owner of that state, and a stale value here sends the user straight out of the app.
    BackHandler(enabled = true) {
        val view = webView
        when {
            settingsOpen -> settingsOpen = false
            view == null -> context.findActivity()?.finish()
            else -> view.evaluateJavascript(CLOSE_DRAWER_JS) { result ->
                if (result != "true") {
                    if (view.canGoBack()) view.goBack() else context.findActivity()?.finish()
                }
            }
        }
    }

    // The LAN is the normal path, the tunnel the fallback. WebView's own timeout runs into minutes
    // and a VPN in front of it can hold the socket open indefinitely, so the clock has to be ours.
    val mainHandler = remember { Handler(Looper.getMainLooper()) }
    var watchdog by remember { mutableStateOf<Runnable?>(null) }

    // Set by the first decision: a same-subnet load may take the full 12 s, an away-from-home
    // attempt gets a short leash so the tunnel is not delayed by a doomed wait.
    var watchdogTimeout by remember { mutableStateOf(12_000) }

    /**
     * Brings up the easyTier tunnel and loads the page over loopback.
     *
     * [onError] runs when the tunnel itself refuses to start; the caller decides what to show,
     * because the interesting message differs between "LAN unreachable" and "no network at all".
     */
    fun startTunnel(onError: () -> Unit) {
        val config = tunnelStore.value
        tunnelTried = true
        tunnelStarting = true
        loading = true
        failure = null
        AppLog.i("page", "starting tunnel")
        scope.launch {
            val startError = withContext(Dispatchers.IO) {
                EasyTierTunnel.start(config)
            }
            tunnelStarting = false
            AppLog.i("page", "tunnel start result: ${startError ?: "ok"}")
            if (startError == null) {
                usingTunnel = true
                failure = null
                webView?.loadUrl(
                    EasyTierTunnel.localUrl + "/?token=" + Uri.encode(target.token),
                )
            } else {
                loading = false
                tunnelError = startError
                onError()
            }
        }
    }

    fun onLoadFailed(message: String?) {
        AppLog.i("page", "load failed: $message (tunnelTried=$tunnelTried usingTunnel=$usingTunnel)")
        loading = false
        val config = tunnelStore.value

        // One attempt at the tunnel only: if it fails too, the user needs to see why rather than
        // watch the screen fight itself.
        if (!tunnelTried && config.usable) {
            startTunnel { failure = message }
            return
        }

        // Restarting is throttled: a dead peer would otherwise turn every retry into another start.
        if (usingTunnel && config.usable) {
            val now = System.currentTimeMillis()
            if (now - lastTunnelRestart > 30_000) {
                lastTunnelRestart = now
                tunnelStarting = true
                loading = true
                failure = null
                scope.launch {
                    val startError = withContext(Dispatchers.IO) {
                        EasyTierTunnel.stop()
                        EasyTierTunnel.start(config)
                    }
                    tunnelStarting = false
                    if (startError == null) {
                        failure = null
                        webView?.reload()
                    } else {
                        loading = false
                        tunnelError = startError
                        failure = message
                    }
                }
                return
            }
        }

        failure = message
        settle()
    }

    fun clearWatchdog() {
        watchdog?.let { mainHandler.removeCallbacks(it) }
        watchdog = null
    }

    fun watchLoad(timeoutMs: Int = watchdogTimeout) {
        clearWatchdog()
        val runnable = Runnable {
            if (!loading || tunnelStarting) return@Runnable
            AppLog.i("page", "watchdog fired after ${timeoutMs}ms")
            // An address that never answers keeps the spinner up forever otherwise.
            webView?.stopLoading()
            onLoadFailed("当前网络没有响应（${timeoutMs / 1000} 秒）")
        }
        watchdog = runnable
        mainHandler.postDelayed(runnable, timeoutMs.toLong())
    }

    DisposableEffect(Unit) {
        onDispose {
            clearWatchdog()
            webView?.let { view ->
                (view.parent as? ViewGroup)?.removeView(view)
                view.destroy()
            }
            webView = null
            // The instance holds sockets and threads; leaving the screen means leaving the tunnel.
            EasyTierTunnel.stop()
        }
    }

    // The window itself is painted with the page colour: with edge-to-edge the status bar strip
    // shows whatever is behind it, and a Material surface there would not match the thread.
    // Keeps the WebView's own background in step with the page, so a repaint never exposes white.
    // The fallback is the theme surface: header.bg is empty until the page reports its colours,
    // and falling back to a light constant made the very first frame white in a dark theme.
    val surfaceFallback = MaterialTheme.colorScheme.surface
    val webBackground = parseColor(header.bg, surfaceFallback)
    LaunchedEffect(webBackground) {
        webView?.setBackgroundColor(webBackground.toArgb())
    }

    // The drawer and the top bar both drive the page through these two.
    val pageCall: (String) -> Unit = { action ->
        webView?.evaluateJavascript("window.__SSRun('$action')", null)
    }
    val evaluate: (String) -> Unit = { script ->
        webView?.evaluateJavascript(script, null)
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(parseColor(header.bg, Color(0xFFF7F7F9))),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .safeDrawingPadding(),
        ) {
            NativeTopBar(
                state = header,
                onAction = { action -> pageCall(action) },
            )

            Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { context ->
                        WebView(context).apply {
                            layoutParams = ViewGroup.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                ViewGroup.LayoutParams.MATCH_PARENT,
                            )
                            // The WebView paints white by default and shows through wherever the page
                            // is still repainting - a white flash on every conversation switch in a
                            // dark theme. Start from the page colour and keep it in step below.
                            setBackgroundColor(webBackground.toArgb())
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            settings.mediaPlaybackRequiresUserGesture = false
                            // Never let the page open a new window: the desktop shell got burned by this (Tauri ignores NewWindowRequested), so navigation stays in the same WebView.
                            settings.setSupportMultipleWindows(false)
                            settings.userAgentString = settings.userAgentString + " SevenStationAndroid/0.1.0"

                            // The page hides its own top bar once this object exists and reports header facts through it.
                            val bridge = NativeBridge(
                                // Loopback is legitimate too: the tunnel mode loads the page from it.
                                allowedHosts = setOf(target.host, EasyTierTunnel.LocalHost, EasyTierTunnel.tunnelHost),
                                onState = { state -> Handler(Looper.getMainLooper()).post { header = state } },
                                onOpenSettings = {
                                    Handler(Looper.getMainLooper()).post {
                                        // The drawer sits over the thread; settings take the whole screen,
                                        // so it must not stay open behind them.
                                        webView?.evaluateJavascript(
                                            "window.__SSRun && window.__SSRun('closeSidebar')",
                                            null,
                                        )
                                        settingsOpen = true
                                    }
                                },
                                onListCall = { payload ->
                                    Handler(Looper.getMainLooper()).post {
                                        webView?.evaluateJavascript(
                                            "window.__SSList && window.__SSList(" +
                                                org.json.JSONObject.quote(payload) + ")",
                                            null,
                                        )
                                    }
                                },
                            )
                            // Settings are native on the phone; the page adopts this before it renders.
                            bridge.appearanceProvider = { appearanceStore.json() }
                            addJavascriptInterface(bridge, "SSNative")

                            // The page opens a file picker for attachments; without a chrome client that
                            // click does nothing at all, which reads as a broken button.
                            webChromeClient = object : WebChromeClient() {
                                override fun onShowFileChooser(
                                    view: WebView,
                                    callback: ValueCallback<Array<Uri>>,
                                    params: FileChooserParams,
                                ): Boolean {
                                    // Two pickers cannot be open at once; the older one is dropped.
                                    fileCallback?.onReceiveValue(null)
                                    fileCallback = callback
                                    return runCatching {
                                        filePicker.launch(params.createIntent())
                                        true
                                    }.getOrElse {
                                        fileCallback = null
                                        false
                                    }
                                }
                            }

                            webViewClient = object : WebViewClient() {
                                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                                    bridge.notePageUrl(url)
                                    loading = true
                                    failure = null
                                    watchLoad()
                                }

                                override fun onPageFinished(view: WebView?, url: String?) {
                                    clearWatchdog()
                                    loading = false
                                    settle()
                                }

                                override fun onReceivedError(
                                    view: WebView?,
                                    request: WebResourceRequest?,
                                    error: android.webkit.WebResourceError?,
                                ) {
                                    // Only main-document failures are reported; a failing subresource does not affect the page.
                                    if (request?.isForMainFrame != true) return
                                    AppLog.i("page", "page error: ${error?.description} ${error?.errorCode}")
                                    clearWatchdog()
                                    onLoadFailed(error?.description?.toString())
                                }

                                override fun shouldOverrideUrlLoading(
                                    view: WebView,
                                    request: WebResourceRequest,
                                ): Boolean {
                                    val url = request.url
                                    val host = url.host ?: return true
                                    val scheme = url.scheme?.lowercase()
                                    // Staying inside the paired Core is the only thing this WebView is for;
                                    // everything else belongs to the system browser.
                                    if (scheme in setOf("http", "https") && WebTarget.isPrivateHost(host)) {
                                        return false
                                    }
                                    runCatching {
                                        context.startActivity(Intent(Intent.ACTION_VIEW, url))
                                    }
                                    return true
                                }
                            }

                            webView = this

                            // Decide before touching the network: on cellular the LAN address is
                            // almost never reachable, and waiting 12 s for it is pure delay. A mesh
                            // network that already reaches home shows up as a known route and still
                            // gets the direct path.
                            val decision = decide(
                                NetworkState.snapshot(context, target.host),
                                tunnelStore.value.usable,
                                tunnelStore.value.crossSubnet,
                            )
                            AppLog.i("page", "network: ${decision.note}")
                            watchdogTimeout = decision.watchdogMs

                            when (decision.route) {
                                Route.DIRECT -> {
                                    loadUrl(target.pageUrl)
                                    // onPageStarted only fires once the network answers, and an
                                    // unreachable address never gets that far; the clock has to
                                    // start here instead.
                                    watchLoad(decision.watchdogMs)
                                }

                                // Posted: this path flips Compose state (loading, failure), which
                                // must not happen while the view is being created.
                                Route.TUNNEL -> mainHandler.post {
                                    startTunnel { failure = tunnelError ?: "回家通道没起来" }
                                }

                                Route.OFFLINE -> mainHandler.post {
                                    loading = false
                                    failure = "手机当前没有网络，检查一下 Wi-Fi 或移动数据"
                                    settle()
                                }
                            }
                        }
                    },
                    update = { view -> if (webView !== view) webView = view },
                )

                if (loading) {
                    CircularProgressIndicator(modifier = Modifier.align(Alignment.Center))
                }

                failure?.let { message ->
                    val blocked = message.contains("LOCAL_NETWORK")
                    Column(
                        modifier = Modifier
                            .align(Alignment.Center)
                            .padding(horizontal = 32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(
                            text = "打不开 ${target.baseUrl}",
                            style = MaterialTheme.typography.titleMedium,
                        )
                        Text(
                            text = if (blocked) {
                                "连本地网络需要授权，点下面的按钮，允许之后就能连上。"
                            } else {
                                message
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                        tunnelError?.let { tunnelMessage ->
                            Text(
                                text = "回家通道也没连上：$tunnelMessage",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.error,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(top = 8.dp),
                            )
                        }
                        Row(modifier = Modifier.padding(top = 20.dp)) {
                            if (blocked) {
                                Button(onClick = { permission.launch(Manifest.permission.ACCESS_LOCAL_NETWORK) }) {
                                    Text("授权")
                                }
                            } else {
                                Button(onClick = { webView?.reload() }) {
                                    Text("重试")
                                }
                            }
                            TextButton(onClick = onReset, modifier = Modifier.padding(start = 8.dp)) {
                                Text("重新配对")
                            }
                        }
                    }
                }

                if (tunnelStarting) {
                    Column(
                        modifier = Modifier
                            .align(Alignment.Center)
                            .padding(horizontal = 32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text("正在建立回家通道", style = MaterialTheme.typography.titleMedium)
                        Text(
                            "局域网连不上，改走 EasyTier 隧道再试一次。",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                    }
                }
            }
        }

        // Same slide as the in-app pages; the settings screen replaces the web view entirely.
        AnimatedVisibility(
            visible = settingsOpen,
            enter = NavMotion.enter(),
            exit = NavMotion.popExit(),
        ) {
            // The page follows the app's own theme setting, so the native screen has to as well;
            // otherwise picking "浅色" lightens the thread while settings stays dark.
            val settingsDark = when (appearance.theme) {
                "light" -> false
                "dark" -> true
                else -> isSystemInDarkTheme()
            }
            SevenStationTheme(darkTheme = settingsDark, dynamicColor = appearance.dynamicColor) {
                SettingsScreen(
                    appearance = appearance,
                    tunnel = tunnel,
                    info = header,
                    onChange = { updated ->
                        appearance = updated
                        appearanceStore.value = updated
                        val literal = JSONObject.quote(appearanceJson(context, updated))
                        webView?.evaluateJavascript(
                            "window.__SSApplyAppearance && window.__SSApplyAppearance($literal)",
                            null,
                        )
                    },
                    onTunnelChange = { updated ->
                        tunnelStore.value = updated
                        tunnel = tunnelStore.value
                    },
                    onClose = { settingsOpen = false },
                )
            }
        }

        // Android draws the drawer, but the page still owns whether it is open: the native side
        // mirrors that flag and reports every action back, so there is one source of truth.
        AnimatedVisibility(
            visible = header.sidebar,
            enter = fadeIn(tween(160)),
            exit = fadeOut(tween(160)),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.32f))
                    .clickable { pageCall("closeSidebar") },
            )
        }

        AnimatedVisibility(
            visible = header.sidebar,
            enter = slideInHorizontally(tween(280)) { -it },
            exit = slideOutHorizontally(tween(280)) { -it },
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxHeight()
                    .width(312.dp),
                color = MaterialTheme.colorScheme.surfaceContainerLow,
                shape = RoundedCornerShape(topEnd = 16.dp, bottomEnd = 16.dp),
            ) {
                Box(
                    modifier = Modifier
                        .statusBarsPadding()
                        .navigationBarsPadding(),
                ) {
                    SidebarContent(
                        state = header,
                        onOpen = { id ->
                            pageCall("closeSidebar")
                            evaluate(listCallJs("open", id))
                        },
                        onNew = {
                            pageCall("closeSidebar")
                            evaluate(listCallJs("new"))
                        },
                        onDelete = { id ->
                            pageCall("closeSidebar")
                            evaluate(listCallJs("delete", id))
                        },
                        onRename = { id ->
                            pageCall("closeSidebar")
                            evaluate(listCallJs("rename", id))
                        },
                        onReload = { id ->
                            pageCall("closeSidebar")
                            evaluate(listCallJs("reload", id))
                        },
                        onSettings = {
                            // Settings take the whole screen; leaving the drawer open underneath it
                            // put one on top of the other instead of replacing it.
                            pageCall("closeSidebar")
                            settingsOpen = true
                        },
                    )
                }
            }
        }
    }
}

/**
 * Drawer actions travel through the page, which owns conversations and the dialogs around them.
 */
internal fun listCallJs(op: String, id: String? = null): String {
    val payload = org.json.JSONObject().apply {
        put("op", op)
        if (id != null) put("id", id)
    }
    return "window.__SSList && window.__SSList(" + org.json.JSONObject.quote(payload.toString()) + ")"
}

/** Walks theme wrappers up to the hosting activity. */
internal fun android.content.Context.findActivity(): android.app.Activity? {
    var current: android.content.Context = this
    while (current is android.content.ContextWrapper) {
        if (current is android.app.Activity) return current
        current = current.baseContext
    }
    return null
}

internal fun isDarkColor(color: Color): Boolean =
    0.299f * color.red + 0.587f * color.green + 0.114f * color.blue < 0.5f

/**
 * Closes the web drawer if it is open and reports whether it was: back must not leave the app
 * while a drawer is covering the thread.
 */
private const val CLOSE_DRAWER_JS =
    "(function(){var w=document.getElementById('app');if(!w)return false;" +
        "var open=!w.classList.contains('sidebar-collapsed');" +
        "if(open&&window.__SSRun)window.__SSRun('closeSidebar');return open;})()"

/**
 * Appearance state as the page expects it. Dynamic colour values come from the wallpaper, so they
 * have to be resolved here rather than in the page; with dynamic colour off the page keeps its own
 * stylesheet blue and nothing is sent.
 */
internal fun appearanceJson(context: Context, appearance: Appearance): String {
    val dark = when (appearance.theme) {
        "light" -> false
        "dark" -> true
        else -> (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
    }
    val colors = if (appearance.dynamicColor) accentColors(context, dark, true) else null
    return appearance.toJson(colors)
}
