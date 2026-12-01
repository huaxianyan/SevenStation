package com.neko7ina.sevenstation.android

import android.os.Bundle
import androidx.activity.ComponentActivity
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

/** 两屏：还没连上就配对，连上了就是网页。转场用 NavMotion 里那套。 */
private sealed interface Screen {
    data object Pair : Screen
    data class Web(val target: WebTarget) : Screen
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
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
                            // 从网页回到配对页算「返回」，用另一套转场（前景走掉、背景回来）。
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
                            )
                        }
                    }
                }
            }
        }
    }
}
