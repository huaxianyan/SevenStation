package com.neko7ina.sevenstation.android

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView

/**
 * The Core web UI. Seven Station lives in the page; on the phone this layer only puts it
 * into a WebView, guards the address boundary and hands the back key to the page own history.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebScreen(
    target: WebTarget,
    onLeave: () -> Unit,
    onReset: () -> Unit,
) {
    var webView by remember { mutableStateOf<WebView?>(null) }
    var loading by remember { mutableStateOf(true) }
    var failure by remember { mutableStateOf<String?>(null) }
    var header by remember { mutableStateOf(HeaderState()) }

    // Android 17 gates every LAN connection behind ACCESS_LOCAL_NETWORK; without it a WebView load fails with net::ERR_LOCAL_NETWORK_PERMISSION_MISSING.
    val context = LocalContext.current
    val asksLocalNetwork = Build.VERSION.SDK_INT >= 37
    val lacksLocalNetwork = asksLocalNetwork &&
        context.checkSelfPermission(Manifest.permission.ACCESS_LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED
    val permission =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) webView?.reload()
        }

    LaunchedEffect(Unit) {
        if (lacksLocalNetwork) permission.launch(Manifest.permission.ACCESS_LOCAL_NETWORK)
    }

    // Back goes through the web history first, then returns to the pairing page (targetSdk 36 no longer calls onBackPressed, so this takes the compatibility path).
    BackHandler(enabled = true) {
        val view = webView
        if (view != null && view.canGoBack()) view.goBack() else onLeave()
    }

    DisposableEffect(Unit) {
        onDispose {
            webView?.let { view ->
                (view.parent as? ViewGroup)?.removeView(view)
                view.destroy()
            }
            webView = null
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .safeDrawingPadding(),
    ) {
        NativeTopBar(
            state = header,
            onAction = { action ->
                webView?.evaluateJavascript("window.__SSRun('" + action + "')", null)
            },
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
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.mediaPlaybackRequiresUserGesture = false
                        // Never let the page open a new window: the desktop shell got burned by this (Tauri ignores NewWindowRequested), so navigation stays in the same WebView.
                        settings.setSupportMultipleWindows(false)
                        settings.userAgentString = settings.userAgentString + " SevenStationAndroid/0.1.0"

                        // The page hides its own top bar once this object exists and reports header facts through it.
                        val bridge = NativeBridge(target.host) { state ->
                            Handler(Looper.getMainLooper()).post { header = state }
                        }
                        addJavascriptInterface(bridge, "SSNative")

                        webViewClient = object : WebViewClient() {
                            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                                bridge.notePageUrl(url)
                                loading = true
                                failure = null
                            }

                            override fun onPageFinished(view: WebView?, url: String?) {
                                loading = false
                            }

                            override fun onReceivedError(
                                view: WebView?,
                                request: WebResourceRequest?,
                                error: android.webkit.WebResourceError?,
                            ) {
                                // Only main-document failures are reported; a failing subresource does not affect the page.
                                if (request?.isForMainFrame == true) {
                                    loading = false
                                    failure = error?.description?.toString()
                                }
                            }

                            override fun shouldOverrideUrlLoading(
                                view: WebView,
                                request: WebResourceRequest,
                            ): Boolean {
                                val host = request.url.host ?: return true
                                // Only private networks are allowed; anything that is not http(s) goes back to the system.
                                return !WebTarget.isPrivateHost(host)
                            }
                        }

                        loadUrl(target.pageUrl)
                        webView = this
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
        }
    }
}
