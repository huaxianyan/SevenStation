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
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat

/**
 * What the app shows while it is still getting somewhere: reaching Core on the LAN, falling back
 * to the tunnel, loading the page. Native on purpose - the web page cannot report anything before
 * it exists, so without this the first seconds are a blank window with a spinner in the middle.
 */
@Composable
fun BootScreen(modifier: Modifier = Modifier) {
    val logo = rememberLauncherLogo()

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
    ) {
        if (logo != null) {
            Image(
                bitmap = logo,
                contentDescription = null,
                contentScale = ContentScale.Fit,
                // An adaptive icon keeps a third of its box as padding, so the visible mark is
                // smaller than this number suggests.
                modifier = Modifier
                    .align(Alignment.Center)
                    .size(120.dp),
            )
        }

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

/** The launcher icon is an adaptive icon, which is a Drawable rather than a Painter. */
@Composable
private fun rememberLauncherLogo(): ImageBitmap? {
    val context = LocalContext.current
    return remember {
        runCatching {
            val drawable = ContextCompat.getDrawable(context, R.mipmap.ic_launcher)
                ?: return@runCatching null
            val size = 288
            val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            drawable.setBounds(0, 0, size, size)
            drawable.draw(Canvas(bitmap))
            bitmap.asImageBitmap()
        }.getOrNull()
    }
}
