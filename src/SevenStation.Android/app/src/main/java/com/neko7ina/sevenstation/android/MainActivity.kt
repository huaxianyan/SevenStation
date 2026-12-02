package com.neko7ina.sevenstation.android

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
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

        val store = PairStore(this)

        setContent {
            SevenStationTheme {
                var screen by remember {
                    mutableStateOf<Screen>(
                        store.target?.let { Screen.Web(it) } ?: Screen.Pair,
                    )
                }
                var goingBack by remember { mutableStateOf(false) }

                Surface(modifier = Modifier.fillMaxSize()) {
                    AnimatedContent(
                        targetState = screen,
                        transitionSpec = {
                            // Going from the web page back to pairing counts as "back", so it uses the other transition (foreground leaves, background returns).
                            val back = goingBack || (initialState is Screen.Web && targetState is Screen.Pair)
                            if (back) NavMotion.back() else NavMotion.forward()
                        },
                        label = "screen",
                    ) { current ->
                        when (current) {
                            is Screen.Pair -> PairScreen(
                                initial = store.target,
                                onConnect = { target ->
                                    store.target = target
                                    goingBack = false
                                    screen = Screen.Web(target)
                                },
                            )

                            is Screen.Web -> WebScreen(
                                target = current.target,
                                onLeave = {
                                    goingBack = true
                                    screen = Screen.Pair
                                },
                                onReset = {
                                    store.target = null
                                    goingBack = true
                                    screen = Screen.Pair
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}
