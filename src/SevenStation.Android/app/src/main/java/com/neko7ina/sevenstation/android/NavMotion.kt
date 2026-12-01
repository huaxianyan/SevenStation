package com.neko7ina.sevenstation.android

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith

/**
 * 页面转场，参数照搬 PixelText 的 `NavigationTransitions.kt`（它的 DEFAULT 那套）。
 *
 * 要点是「不透明优先、分层位移」：前景整幅滑入滑出，背景只走四分之一并轻微缩放，
 * 淡化只做很短一段、而且退出时延后——这样手势停在中段时不会两页同时发白。
 */
object NavMotion {
    /** 前景滑动：进出都 300ms，曲线一致。 */
    private const val FOREGROUND_MS = 300

    /** 背景（被盖住 / 回来的那页）位移与缩放：260ms，比前景短一截。 */
    private const val BACKGROUND_MS = 260

    /** 淡化只做 90ms：淡化是用来「接住」位移的，不是主要动作。 */
    private const val FADE_IN_MS = 90
    private const val FADE_OUT_MS = 90

    /** 前进时旧页等新页盖上来再淡出。 */
    private const val EXIT_FADE_DELAY_MS = 120

    /** 返回时当前页先滑走，末尾才淡出。 */
    private const val POP_EXIT_FADE_DELAY_MS = 210

    /** 背景只走前景的 1/4。 */
    private const val BACKGROUND_OFFSET = 4

    /** 新页从 0.96 起：够看出层次，又不至于当成缩小动画。 */
    private const val FOREGROUND_ENTER_SCALE = 0.96f

    /** 旧页退到 0.92，返回时它从这个值回到 1。 */
    private const val BACKGROUND_SCALE = 0.92f

    /** 返回时当前页退得更远一点。 */
    private const val FOREGROUND_POP_EXIT_SCALE = 0.90f

    private val easing = FastOutSlowInEasing

    fun enter(): androidx.compose.animation.EnterTransition =
        slideInHorizontally(tween(FOREGROUND_MS, easing = easing)) { it } +
            fadeIn(tween(FADE_IN_MS)) +
            scaleIn(tween(FOREGROUND_MS, easing = easing), initialScale = FOREGROUND_ENTER_SCALE)

    fun exit(): androidx.compose.animation.ExitTransition =
        slideOutHorizontally(tween(BACKGROUND_MS, easing = easing)) { -it / BACKGROUND_OFFSET } +
            fadeOut(tween(FADE_OUT_MS, delayMillis = EXIT_FADE_DELAY_MS)) +
            scaleOut(tween(BACKGROUND_MS, easing = easing), targetScale = BACKGROUND_SCALE)

    fun popEnter(): androidx.compose.animation.EnterTransition =
        slideInHorizontally(tween(BACKGROUND_MS, easing = easing)) { -it / BACKGROUND_OFFSET } +
            fadeIn(tween(FADE_IN_MS)) +
            scaleIn(tween(BACKGROUND_MS, easing = easing), initialScale = BACKGROUND_SCALE)

    fun popExit(): androidx.compose.animation.ExitTransition =
        slideOutHorizontally(tween(FOREGROUND_MS, easing = easing)) { it } +
            fadeOut(tween(FADE_OUT_MS, delayMillis = POP_EXIT_FADE_DELAY_MS)) +
            scaleOut(tween(FOREGROUND_MS, easing = easing), targetScale = FOREGROUND_POP_EXIT_SCALE)

    /** 前进 / 返回两套转场打包，交给 AnimatedContent。 */
    fun forward() = enter() togetherWith exit()
    fun back() = popEnter() togetherWith popExit()
}
