package com.neko7ina.sevenstation.android

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/**
 * The phone top bar, drawn natively. The page hides its own bar once [NativeBridge] is present,
 * so everything that used to be squeezed into one 50 px line lives in a menu here.
 *
 * Colours are taken from the palette in styles.css rather than the Material scheme: the page
 * owns the theme, and a bar in a different shade next to it looks broken.
 */
@Composable
fun NativeTopBar(state: HeaderState, onAction: (String) -> Unit) {
    var menu by remember { mutableStateOf(false) }

    val background = if (state.dark) Color(0xFF17181B) else Color(0xFFF7F7F9)
    val foreground = if (state.dark) Color(0xFFECEDF0) else Color(0xFF1A1A1D)
    val muted = if (state.dark) Color(0xFF9A9CA3) else Color(0xFF6B6C72)
    val border = if (state.dark) Color(0xFF2C2F35) else Color(0xFFE9E9EE)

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
            IconButton(onClick = { menu = true }) {
                Icon(Icons.Filled.MoreVert, contentDescription = "更多", tint = foreground)
            }
            DropdownMenu(
                expanded = menu,
                onDismissRequest = { menu = false },
                containerColor = background,
                border = BorderStroke(1.dp, border),
            ) {
                val colors = MenuDefaults.itemColors(textColor = foreground, disabledTextColor = muted)
                if (state.usage.isNotEmpty()) {
                    DropdownMenuItem(
                        text = { Text("上下文 ${state.usage}") },
                        onClick = {},
                        enabled = false,
                        colors = colors,
                    )
                    HorizontalDivider(color = border)
                }
                if (state.compact) {
                    DropdownMenuItem(
                        text = { Text("压缩上下文") },
                        onClick = {
                            menu = false
                            onAction("compact")
                        },
                        colors = colors,
                    )
                }
                if (state.files) {
                    DropdownMenuItem(
                        text = { Text("工作区文件") },
                        onClick = {
                            menu = false
                            onAction("files")
                        },
                        colors = colors,
                    )
                }
                if (state.terminal) {
                    DropdownMenuItem(
                        text = { Text("终端") },
                        onClick = {
                            menu = false
                            onAction("terminal")
                        },
                        colors = colors,
                    )
                }
                if (state.export) {
                    DropdownMenuItem(
                        text = { Text("导出为 Markdown") },
                        onClick = {
                            menu = false
                            onAction("export")
                        },
                        colors = colors,
                    )
                }
                DropdownMenuItem(
                    text = { Text("新建对话") },
                    onClick = {
                        menu = false
                        onAction("newSession")
                    },
                    colors = colors,
                )
            }
        }
        HorizontalDivider(color = border)
    }
}

/** Last path segment, shown under the title instead of a full breadcrumb. */
private fun baseName(path: String): String {
    val trimmed = path.trimEnd('/', '\\')
    val cut = trimmed.indexOfLast { it == '/' || it == '\\' }
    return if (cut >= 0) trimmed.substring(cut + 1) else trimmed
}
