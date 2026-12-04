package com.neko7ina.sevenstation.android

import android.graphics.Color
import android.content.res.Configuration
import android.os.Build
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
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import androidx.compose.ui.Modifier

/** Two screens: pairing before connecting, the web page after. Transitions come from NavMotion. */
private sealed interface Screen {
    data object Pair : Screen
    data class Web(val target: WebTarget) : Screen
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Both strips stay transparent so the page colour, which paints the whole window, shows through.
        // The icon colour has to follow the app's own theme, not the system one: with the app set to
        // dark while the system is light, the default detection picks dark icons and they disappear
        // against the dark boot screen.
        val appearance = AppearanceStore(this)
        fun appDark(): Boolean = when (appearance.value.theme) {
            "light" -> false
            "dark" -> true
            else -> (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        }
        var darkNow = appDark()
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT) { darkNow },
            navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT) { darkNow },
        )
        super.onCreate(savedInstanceState)

        // Left at its default, the system paints its own translucent scrim behind the navigation
        // bar whenever it considers the window light - a pale strip under a dark launch screen.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }

        AppLog.init(this)
        val store = PairStore(this)

        setContent {
            // The boot and pairing screens follow the app's own theme setting, the same way the
            // settings screen does; the system theme only decides when it is set to "system".
            val appearanceStore = remember { appearance }
            val darkTheme = when (appearanceStore.value.theme) {
                "light" -> false
                "dark" -> true
                else -> isSystemInDarkTheme()
            }

            // The strips were set up before the composition existed. Set the icon colour here as well
            // so the boot and pairing screens are covered: those screens follow the app's theme
            // setting, while the default detection only looks at the system one, which left dark
            // status bar icons on a dark boot screen where they cannot be seen.
            val barView = LocalView.current
            LaunchedEffect(darkTheme) {
                WindowCompat.getInsetsController(window, barView).apply {
                    isAppearanceLightStatusBars = !darkTheme
                    isAppearanceLightNavigationBars = !darkTheme
                }
            }

            SevenStationTheme(darkTheme = darkTheme, dynamicColor = appearanceStore.value.dynamicColor) {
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
