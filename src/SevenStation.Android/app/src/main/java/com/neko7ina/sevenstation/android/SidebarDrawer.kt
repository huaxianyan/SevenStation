package com.neko7ina.sevenstation.android

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/* Finished turns keep a fixed green: it has to read as "done" at a glance, so it stays out of the
 * wallpaper palette the rest of the drawer follows. */
private val ReadyGreen = Color(0xFF4FA879)

private val ClockFormat = SimpleDateFormat("HH:mm", Locale.getDefault())

/**
 * The drawer's contents. Everything here is a mirror of the list the page pushed; opening, creating
 * and deleting all report back so the page keeps ownership of conversations.
 */
@Composable
fun SidebarContent(
    state: HeaderState,
    onOpen: (String) -> Unit,
    onNew: () -> Unit,
    onDelete: (String) -> Unit,
    onRename: (String) -> Unit,
    onReload: (String) -> Unit,
    onSettings: () -> Unit,
) {
    var searching by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }

    val visible = remember(state.conversations, query) {
        val typed = query.trim()
        if (typed.isEmpty()) {
            state.conversations
        } else {
            state.conversations.filter { item ->
                item.title.contains(typed, ignoreCase = true) ||
                    item.workspace.contains(typed, ignoreCase = true)
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 12.dp, end = 6.dp, top = 10.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // The mark alone, with no plate behind it. Its colour follows the drawer background's own
            // brightness, so it stays legible in both themes - white on a dark drawer, black on a light
            // one - instead of depending on whichever palette happens to be active.
            val drawerBackground = MaterialTheme.colorScheme.surfaceContainerLow
            Image(
                painter = painterResource(R.mipmap.ic_launcher_foreground),
                contentDescription = null,
                colorFilter = ColorFilter.tint(
                    if (drawerBackground.luminance() > 0.5f) Color.Black else Color.White,
                ),
                modifier = Modifier.size(36.dp),
            )
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Seven Station",
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (state.total > 0) {
                    Text(
                        text = "${state.total} 个对话",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                    )
                }
            }
            IconButton(
                onClick = {
                    searching = false
                    query = ""
                    onNew()
                },
            ) {
                Icon(Icons.Filled.Add, contentDescription = "新建对话")
            }
        }

        if (searching) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 4.dp),
                placeholder = { Text("搜索会话") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = {}),
                shape = RoundedCornerShape(20.dp),
                trailingIcon = {
                    if (query.isNotEmpty()) {
                        Text(
                            text = "清除",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier
                                .clickable { query = "" }
                                .padding(horizontal = 8.dp),
                        )
                    }
                },
            )
        }

        if (visible.isEmpty()) {
            Text(
                text = if (query.isNotBlank()) "没有匹配的对话" else "还没有对话",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 16.dp),
            )
            Spacer(Modifier.weight(1f))
        } else {
            val groups = remember(visible) { groupByDay(visible) }
            LazyColumn(modifier = Modifier.weight(1f)) {
                groups.forEach { (label, items) ->
                    item(key = "label-$label") {
                        Text(
                            text = label,
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 4.dp),
                        )
                    }
                    items(items, key = { it.id }) { conversation ->
                        ConversationRow(
                            conversation = conversation,
                            selected = conversation.id == state.currentId,
                            onOpen = { onOpen(conversation.id) },
                            onDelete = { onDelete(conversation.id) },
                            onRename = { onRename(conversation.id) },
                            onReload = { onReload(conversation.id) },
                        )
                    }
                }
            }
        }

        HorizontalDivider(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
            color = MaterialTheme.colorScheme.outlineVariant,
        )
        FlatRow(
            label = "搜索会话",
            icon = { Icon(Icons.Filled.Search, contentDescription = null) },
        ) {
            searching = !searching
            if (!searching) query = ""
        }
        FlatRow(
            label = "设置",
            icon = { Icon(Icons.Filled.Settings, contentDescription = null) },
        ) { onSettings() }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ConversationRow(
    conversation: ConversationItem,
    selected: Boolean,
    onOpen: () -> Unit,
    onDelete: () -> Unit,
    onRename: () -> Unit,
    onReload: () -> Unit,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val container = if (selected) {
        MaterialTheme.colorScheme.secondaryContainer
    } else {
        Color.Transparent
    }
    val titleColor = if (selected) {
        MaterialTheme.colorScheme.onSecondaryContainer
    } else {
        MaterialTheme.colorScheme.onSurface
    }

    Box {
        // Long press opens the row menu; a plain tap still just opens the conversation.
        DropdownMenu(
            expanded = menuOpen,
            onDismissRequest = { menuOpen = false },
        ) {
            DropdownMenuItem(
                text = { Text("刷新") },
                onClick = {
                    menuOpen = false
                    onReload()
                },
            )
            DropdownMenuItem(
                text = { Text("重命名") },
                onClick = {
                    menuOpen = false
                    onRename()
                },
            )
            DropdownMenuItem(
                text = { Text("删除") },
                onClick = {
                    menuOpen = false
                    onDelete()
                },
            )
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 1.dp)
                .clip(RoundedCornerShape(24.dp))
                .background(container)
                .combinedClickable(
                    onClick = onOpen,
                    onLongClick = { menuOpen = true },
                )
                .padding(start = 16.dp, end = 16.dp, top = 9.dp, bottom = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = conversation.title,
                style = MaterialTheme.typography.bodyMedium,
                color = titleColor,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val meta = listOf(
                baseName(conversation.workspace),
                timeLabel(conversation.updatedAt),
            ).filter { it.isNotEmpty() }.joinToString(" · ")
            if (meta.isNotEmpty()) {
                Text(
                    text = meta,
                    style = MaterialTheme.typography.labelSmall,
                    color = if (selected) {
                        MaterialTheme.colorScheme.onSecondaryContainer
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
            Spacer(Modifier.width(10.dp))
            StatusMark(conversation)
        }
    }
}

@Composable
private fun StatusMark(conversation: ConversationItem) {
    when {
        conversation.working -> CircularProgressIndicator(
            modifier = Modifier.size(12.dp),
            strokeWidth = 1.5.dp,
            color = MaterialTheme.colorScheme.primary,
        )
        conversation.ready -> Box(
            modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(ReadyGreen),
        )
        else -> Box(
            modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.outlineVariant),
        )
    }
}

@Composable
private fun FlatRow(
    label: String,
    icon: (@Composable () -> Unit)? = null,
    onClick: () -> Unit,
) {
    ListItem(
        headlineContent = { Text(label, style = MaterialTheme.typography.bodyMedium) },
        leadingContent = icon,
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = Modifier
            .padding(horizontal = 8.dp, vertical = 1.dp)
            .clip(RoundedCornerShape(24.dp))
            .clickable(onClick = onClick),
    )
}

/** Whole days back from today, so the grouping matches the page's own labels. */
private fun groupByDay(items: List<ConversationItem>): List<Pair<String, List<ConversationItem>>> {
    val start = Calendar.getInstance().apply {
        set(Calendar.HOUR_OF_DAY, 0)
        set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
    }.timeInMillis

    val order = listOf("今天", "昨天", "本周", "更早")
    val groups = LinkedHashMap<String, MutableList<ConversationItem>>()

    for (item in items) {
        val at = item.updatedAt
        val label = when {
            at >= start -> "今天"
            at >= start - 86_400_000L -> "昨天"
            at >= start - 7 * 86_400_000L -> "本周"
            else -> "更早"
        }
        groups.getOrPut(label) { mutableListOf() }.add(item)
    }

    return order.mapNotNull { label -> groups[label]?.let { label to it } }
}

private fun timeLabel(at: Long): String {
    if (at <= 0L) return ""
    val start = Calendar.getInstance().apply {
        set(Calendar.HOUR_OF_DAY, 0)
        set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    return when {
        at >= start -> ClockFormat.format(Date(at))
        at >= start - 86_400_000L -> "昨天"
        at >= start - 7 * 86_400_000L -> ClockFormat.format(Date(at))
        else -> SimpleDateFormat("M月d日", Locale.getDefault()).format(Date(at))
    }
}

private fun baseName(path: String): String {
    if (path.isEmpty()) return ""
    val trimmed = path.trimEnd('\\', '/')
    val cut = trimmed.lastIndexOfAny(charArrayOf('\\', '/'))
    return if (cut >= 0) trimmed.substring(cut + 1) else trimmed
}
