package com.neko7ina.sevenstation.android

import android.content.Context
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext

/**
 * Brand blue, used when dynamic colour is off or unavailable (API < 31).
 *
 * The page keeps the same blue in styles.css; when dynamic colour is on the shell sends it the
 * wallpaper-derived values instead, so both halves of the screen agree either way.
 */
private val BrandBlue = Color(0xFF2563C9)
private val BrandBlueDark = Color(0xFF7FB0F0)

private val BrandLightScheme = lightColorScheme(
    primary = BrandBlue,
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFD7E4FB),
    onPrimaryContainer = Color(0xFF0A2540),
    secondary = Color(0xFF4A5A9C),
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Color(0xFFDCE8F8),
    onSecondaryContainer = Color(0xFF10233A),
    tertiary = Color(0xFF3A6A9E),
    onTertiary = Color(0xFFFFFFFF),
    tertiaryContainer = Color(0xFFD5E4F7),
    onTertiaryContainer = Color(0xFF0B2438),
    error = Color(0xFFB3261E),
    onError = Color(0xFFFFFFFF),
    errorContainer = Color(0xFFF9DEDC),
    onErrorContainer = Color(0xFF410E0B),
    background = Color(0xFFFDFCFF),
    onBackground = Color(0xFF191C20),
    surface = Color(0xFFFDFCFF),
    onSurface = Color(0xFF191C20),
    surfaceVariant = Color(0xFFE0E2EC),
    onSurfaceVariant = Color(0xFF43474E),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFF8F9FD),
    surfaceContainer = Color(0xFFF2F3FA),
    surfaceContainerHigh = Color(0xFFECEEF6),
    surfaceContainerHighest = Color(0xFFE6E8F1),
    outline = Color(0xFF73777F),
    outlineVariant = Color(0xFFC3C7CF),
)

private val BrandDarkScheme = darkColorScheme(
    primary = BrandBlueDark,
    onPrimary = Color(0xFF002F6B),
    primaryContainer = Color(0xFF1E3A5F),
    onPrimaryContainer = Color(0xFFD7E4FB),
    secondary = Color(0xFFB0BAE0),
    onSecondary = Color(0xFF1F2B50),
    secondaryContainer = Color(0xFF2A3D55),
    onSecondaryContainer = Color(0xFFDCE8F8),
    tertiary = Color(0xFF9EC4E8),
    onTertiary = Color(0xFF0B2438),
    tertiaryContainer = Color(0xFF23405C),
    onTertiaryContainer = Color(0xFFD5E4F7),
    error = Color(0xFFF2B8B5),
    onError = Color(0xFF601410),
    errorContainer = Color(0xFF8C1D18),
    onErrorContainer = Color(0xFFF9DEDC),
    background = Color(0xFF101418),
    onBackground = Color(0xFFE1E3E8),
    surface = Color(0xFF101418),
    onSurface = Color(0xFFE1E3E8),
    surfaceVariant = Color(0xFF43474E),
    onSurfaceVariant = Color(0xFFC3C7CF),
    surfaceContainerLowest = Color(0xFF0B0E12),
    surfaceContainerLow = Color(0xFF171C22),
    surfaceContainer = Color(0xFF1B2027),
    surfaceContainerHigh = Color(0xFF252B33),
    surfaceContainerHighest = Color(0xFF30363E),
    outline = Color(0xFF8D9199),
    outlineVariant = Color(0xFF43474E),
)

/** Dynamic colour needs the wallpaper, so it only exists from Android 12 up. */
private fun canUseDynamicColor(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

@Composable
fun SevenStationTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    dynamicColor: Boolean = true,
    content: @Composable () -> Unit,
) {
    val context = LocalContext.current
    val colorScheme = when {
        dynamicColor && canUseDynamicColor() ->
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        darkTheme -> BrandDarkScheme
        else -> BrandLightScheme
    }

    MaterialExpressiveTheme(
        colorScheme = colorScheme,
        content = content,
    )
}

/**
 * The accent set the page needs, as CSS hex. The page cannot compute dynamic colour itself -
 * it has no access to the wallpaper - so the native side hands these over with the rest of the
 * appearance state. With dynamic colour off the brand blue comes back and the page simply keeps
 * whatever its stylesheet already defines.
 */
internal fun accentColors(context: Context, dark: Boolean, dynamicColor: Boolean): Map<String, String> {
    val scheme = when {
        dynamicColor && canUseDynamicColor() ->
            if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        dark -> BrandDarkScheme
        else -> BrandLightScheme
    }
    fun hex(color: Color): String = String.format("#%06X", 0xFFFFFF and color.toArgb())

    return linkedMapOf(
        "accent" to hex(scheme.primary),
        "onAccent" to hex(scheme.onPrimary),
        "accentSoft" to hex(scheme.primaryContainer),
        "focus" to hex(scheme.primary),
        "upd" to hex(scheme.primary),
    )
}
