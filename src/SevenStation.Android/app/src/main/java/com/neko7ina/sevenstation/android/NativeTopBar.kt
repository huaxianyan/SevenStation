package com.neko7ina.sevenstation.android

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup

/**
 * The phone top bar, drawn natively. The page hides its own bar once [NativeBridge] is present,
 * so everything that used to be squeezed into one 50 px line lives in a menu here.
 *
 * Colours come from the page's stylesheet: the page owns the theme, and a bar in a different
 * shade next to it looks broken.
 */
@Composable
fun NativeTopBar(state: HeaderState, onAction: (String) -> Unit) {
    var menu by remember { mutableStateOf(false) }

    val background = parseColor(state.bg, Color(0xFFF7F7F9))
    val foreground = parseColor(state.fg, Color(0xFF1A1A1D))
    val muted = parseColor(state.muted, Color(0xFF6B6C72))
    val border = parseColor(state.border, Color(0xFFE9E9EE))
    val card = parseColor(state.card, background)

    Column(modifier = Modifier.background(background)) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(56.dp)
                .padding(start = 4.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = { onAction("sidebar") }) {
                Icon(Icons.Filled.Menu, contentDescription = "会话列表", tint = foreground)
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = state.title,
                    style = MaterialTheme.typography.titleMedium,
                    color = foreground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (state.workspace.isNotEmpty()) {
                    Text(
                        text = baseName(state.workspace),
                        style = MaterialTheme.typography.labelSmall,
                        color = muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (state.busy) {
                CircularProgressIndicator(
                    modifier = Modifier
                        .padding(end = 8.dp)
                        .size(16.dp),
                    strokeWidth = 1.5.dp,
                    color = muted,
                )
            }
            // The menu anchors to this box, so it opens under the button instead of being shifted
            // left to fit; M3 draws the sheet itself.
            Box {
                IconButton(onClick = { menu = !menu }) {
                    Icon(Icons.Filled.MoreVert, contentDescription = "更多", tint = foreground)
                }
                DropdownMenu(
                    expanded = menu,
                    onDismissRequest = { menu = false },
                    // The panel colour equals the thread's own, so the menu needs the card colour
                    // plus a shadow to read as a separate surface.
                    containerColor = card,
                    shape = RoundedCornerShape(12.dp),
                    tonalElevation = 0.dp,
                    shadowElevation = 6.dp,
                ) {
                    if (state.usage.isNotEmpty()) {
                        DropdownMenuItem(
                            text = {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(state.usage, style = MaterialTheme.typography.labelMedium, color = muted)
                                }
                            },
                            onClick = {},
                            enabled = false,
                            colors = MenuDefaults.itemColors(
                                textColor = foreground,
                                disabledTextColor = muted,
                            ),
                        )
                        HorizontalDivider(color = border)
                    }
                    val pick: (String) -> Unit = { action ->
                        menu = false
                        onAction(action)
                    }
                    if (state.compact) {
                        MenuAction("压缩上下文", foreground) { pick("compact") }
                    }
                    if (state.files) {
                        MenuAction("工作区文件", foreground) { pick("files") }
                    }
                    if (state.terminal) {
                        MenuAction("终端", foreground) { pick("terminal") }
                    }
                    if (state.export) {
                        MenuAction("导出为 Markdown", foreground) { pick("export") }
                    }
                }
            }
        }
        HorizontalDivider(color = border)
    }
}

@Composable
private fun MenuAction(text: String, color: Color, onClick: () -> Unit) {
    DropdownMenuItem(
        text = { Text(text, style = MaterialTheme.typography.bodyMedium) },
        onClick = onClick,
        colors = MenuDefaults.itemColors(textColor = color),
    )
}

/** Colours arrive as CSS hex from the page; a missing one falls back to the light palette. */
internal fun parseColor(value: String, fallback: Color): Color =
    if (value.isEmpty()) {
        fallback
    } else {
        runCatching { Color(android.graphics.Color.parseColor(value)) }.getOrDefault(fallback)
    }

/** Last path segment, shown under the title instead of a full breadcrumb. */
private fun baseName(path: String): String {
    val trimmed = path.trimEnd('/', '\\')
    val cut = trimmed.indexOfLast { it == '/' || it == '\\' }
    return if (cut >= 0) trimmed.substring(cut + 1) else trimmed
}
