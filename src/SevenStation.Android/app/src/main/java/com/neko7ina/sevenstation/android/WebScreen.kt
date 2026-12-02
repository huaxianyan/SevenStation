package com.neko7ina.sevenstation.android

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
) {
    var webView by remember { mutableStateOf<WebView?>(null) }
    var loading by remember { mutableStateOf(true) }
    var failure by remember { mutableStateOf<String?>(null) }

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

    Box(modifier = Modifier.fillMaxSize()) {
        AndroidView(
            modifier = Modifier
                .fillMaxSize()
                .safeDrawingPadding(),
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

                    webViewClient = object : WebViewClient() {
                        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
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
            Text(
                text = "打不开 ${target.baseUrl}\n$message",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier
                    .align(Alignment.Center)
                    .safeDrawingPadding(),
            )
        }
    }
}
