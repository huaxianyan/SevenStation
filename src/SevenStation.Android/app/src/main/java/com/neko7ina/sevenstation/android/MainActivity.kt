package com.neko7ina.sevenstation.android

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier

/** Two screens: pairing before connecting, the web page after. Transitions come from NavMotion. */
private sealed interface Screen {
    data object Pair : Screen
    data class Web(val target: WebTarget) : Screen
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Both strips stay transparent so the page colour, which paints the whole window, shows through.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)

        AppLog.init(this)
        val store = PairStore(this)

        setContent {
            SevenStationTheme {
                var screen by remember {
                    mutableStateOf<Screen>(
                        store.target?.let { Screen.Web(it) } ?: Screen.Pair,
                    )
                }
                // Nothing useful is on screen until Core answers, so the native boot screen covers
                // the WebView while it connects (and falls back to the tunnel if it has to).
                var booting by remember { mutableStateOf(store.target != null) }

                Surface(modifier = Modifier.fillMaxSize()) {
                    Box(modifier = Modifier.fillMaxSize()) {
                        AnimatedContent(
                            targetState = screen,
                            transitionSpec = {
                                // Re-pairing is not navigation inside the app: the page is gone, so
                                // both sides move as whole pages. The covered-page shrink used
                                // between pages looked like two screens stacked on top of each other.
                                if (initialState is Screen.Web && targetState is Screen.Pair) {
                                    NavMotion.enter() togetherWith NavMotion.popExit()
                                } else {
                                    NavMotion.forward()
                                }
                            },
                            label = "screen",
                        ) { current ->
                            when (current) {
                                is Screen.Pair -> PairScreen(
                                    initial = store.target,
                                    onConnect = { target ->
                                        store.target = target
                                        screen = Screen.Web(target)
                                    },
                                )

                                is Screen.Web -> WebScreen(
                                    target = current.target,
                                    onReset = {
                                        store.target = null
                                        screen = Screen.Pair
                                    },
                                    onSettled = { booting = false },
                                )
                            }
                        }

                        AnimatedVisibility(
                            visible = booting,
                            enter = EnterTransition.None,
                            exit = fadeOut(tween(240)) + scaleOut(tween(240), targetScale = 1.04f),
                        ) {
                            BootScreen()
                        }
                    }
                }
            }
        }
    }
}
