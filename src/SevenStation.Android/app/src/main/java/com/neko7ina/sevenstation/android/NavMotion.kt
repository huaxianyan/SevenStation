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
 * Page transition, parameters copied from PixelText `NavigationTransitions.kt` (its DEFAULT
 * set).
 *
 * The point is "opacity first, layered movement": the foreground slides in and out as a
 * whole, the background only travels a quarter and scales slightly, and the fade is short
 * and delayed on exit - so a gesture stopped halfway never leaves both pages washed out at
 * once.
 */
object NavMotion {
    /** Foreground slide: 300ms both ways, same curve. */
    private const val FOREGROUND_MS = 300

    /** Background (the covered / returning page) offset and scale: 260ms, shorter than the foreground. */
    private const val BACKGROUND_MS = 260

    /** Fade is only 90ms: it is there to catch the movement, not to be the main motion. */
    private const val FADE_IN_MS = 90
    private const val FADE_OUT_MS = 90

    /** Going forward the old page waits until the new one covers it, then fades. */
    private const val EXIT_FADE_DELAY_MS = 120

    /** Going back the current page slides away first and fades at the end. */
    private const val POP_EXIT_FADE_DELAY_MS = 210

    /** The background travels a quarter of the foreground. */
    private const val BACKGROUND_OFFSET = 4

    /** New page starts at 0.96: enough to read as depth, not enough to look like a shrink animation. */
    private const val FOREGROUND_ENTER_SCALE = 0.96f

    /** Old page drops to 0.92; going back it returns from that value to 1. */
    private const val BACKGROUND_SCALE = 0.92f

    /** Going back the current page recedes a bit further. */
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

    /** Both transitions packaged for AnimatedContent. */
    fun forward() = enter() togetherWith exit()
    fun back() = popEnter() togetherWith popExit()
}
