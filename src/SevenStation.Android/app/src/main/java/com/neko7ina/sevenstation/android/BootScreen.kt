package com.neko7ina.sevenstation.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp

import androidx.core.content.ContextCompat
import kotlin.math.roundToInt

/**
 * What the app shows while it is still getting somewhere: reaching Core on the LAN, falling back
 * to the tunnel, loading the page. Native on purpose - the web page cannot report anything before
 * it exists, so without this the first seconds are a blank window with a spinner in the middle.
 */
@Composable
fun BootScreen(modifier: Modifier = Modifier) {
    // The mark is drawn straight from the mipmap instead of being rasterised into a bitmap first.
    // The old path asked for 120dp x density x 2 pixels, which on a 3x phone is 720 while the
    // largest ic_launcher_foreground asset is 432 - so the logo was upscaled and soft. Drawing the
    // drawable lets Android pick the right density bucket and only ever scales down.
    val background = MaterialTheme.colorScheme.background
    val mark = if (background.luminance() > 0.5f) Color.Black else Color.White

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(background),
    ) {
        Image(
            painter = painterResource(R.mipmap.ic_launcher_foreground),
            contentDescription = null,
            colorFilter = ColorFilter.tint(mark),
            // 120dp is 360px on a 3x phone, under the 432px xxxhdpi asset, so the mark is only ever
            // scaled down. The asset keeps a third of its box as adaptive-icon padding, which puts
            // the visible mark at roughly 80dp.
            modifier = Modifier
                .align(Alignment.Center)
                .size(120.dp),
        )

        CircularProgressIndicator(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .safeDrawingPadding()
                .padding(bottom = 88.dp)
                .size(28.dp),
            strokeWidth = 2.dp,
        )
    }
}
