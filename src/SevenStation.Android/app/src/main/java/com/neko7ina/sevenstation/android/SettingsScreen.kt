package com.neko7ina.sevenstation.android

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** Palette colours pulled from the page, so the native screen sits in the same theme as the thread. */
private data class SettingsColors(
    val bg: Color,
    val fg: Color,
    val muted: Color,
    val border: Color,
    val card: Color,
    val active: Color,
) {
    companion object {
        fun of(state: HeaderState) = SettingsColors(
            bg = parseColor(state.bg, Color(0xFFF7F7F9)),
            fg = parseColor(state.fg, Color(0xFF1A1A1D)),
            muted = parseColor(state.muted, Color(0xFF6B6C72)),
            border = parseColor(state.border, Color(0xFFE9E9EE)),
            card = parseColor(state.card, Color(0xFFFFFFFF)),
            active = parseColor(state.active, Color(0xFFECECEF)),
        )
    }
}

private val THEME_OPTIONS = listOf("system" to "跟随系统", "light" to "浅色", "dark" to "深色")
private val PALETTE_OPTIONS = listOf(
    Triple("paper", "纸白", "#9aa0aa"),
    Triple("sand", "暖砂", "#c08a55"),
    Triple("mist", "雾蓝", "#5a99dd"),
    Triple("pine", "松绿", "#4fa879"),
)
private val FONT_OPTIONS = listOf("s" to "小", "m" to "标准", "l" to "大", "xl" to "特大")
private val FONT_REGIONS = listOf(
    Triple("body", "对话正文", "提问与回答的正文"),
    Triple("work", "过程区", "工作步骤、命令与输出"),
    Triple("ui", "界面", "侧栏、输入框与面板"),
)

/**
 * Fully native settings for the phone. Theme, palette and font size belong to this device, so
 * they live in [AppearanceStore]; connection and agent details are read-only copies of what the
 * page already knows.
 */
@Composable
fun SettingsScreen(
    appearance: Appearance,
    tunnel: TunnelConfig,
    info: HeaderState,
    onChange: (Appearance) -> Unit,
    onTunnelChange: (TunnelConfig) -> Unit,
    onClose: () -> Unit,
) {
    val c = SettingsColors.of(info)

    Surface(color = c.bg, modifier = Modifier.fillMaxSize()) {
        // The surface covers the status bar strip; only the content avoids it.
        Column(
            modifier = Modifier
                .fillMaxSize()
                .safeDrawingPadding(),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp)
                    .padding(start = 4.dp, end = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = onClose) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回", tint = c.fg)
                }
                Text(
                    text = "设置",
                    style = MaterialTheme.typography.titleMedium,
                    color = c.fg,
                )
            }
            HorizontalDivider(color = c.border)

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                CardBox("外观", null, c) {
                    Text("主题", style = MaterialTheme.typography.labelMedium, color = c.muted)
                    Pills(THEME_OPTIONS, appearance.theme, c) { onChange(appearance.copy(theme = it)) }

                    Text("配色", style = MaterialTheme.typography.labelMedium, color = c.muted)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        PALETTE_OPTIONS.forEach { (id, name, dot) ->
                            val on = id == appearance.palette
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (on) c.active else Color.Transparent,
                                border = if (on) null else BorderStroke(1.dp, c.border),
                                modifier = Modifier
                                    .weight(1f)
                                    .clickable { onChange(appearance.copy(palette = id)) },
                            ) {
                                Column(
                                    modifier = Modifier.padding(vertical = 8.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(5.dp),
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(14.dp)
                                            .clip(CircleShape)
                                            .background(parseColor(dot, c.muted)),
                                    )
                                    Text(
                                        text = name,
                                        style = MaterialTheme.typography.labelMedium,
                                        color = if (on) c.fg else c.muted,
                                    )
                                }
                            }
                        }
                    }
                }

                CardBox("字体大小", "只影响这台设备上的显示", c) {
                    FONT_REGIONS.forEach { (id, name, hint) ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(name, style = MaterialTheme.typography.bodyMedium, color = c.fg)
                            Text(hint, style = MaterialTheme.typography.labelSmall, color = c.muted)
                        }
                        Pills(FONT_OPTIONS, appearance.fontOf(id), c) { onChange(appearance.withFont(id, it)) }
                    }
                }

                CardBox("连接", null, c) {
                    KvRow("地址", info.address.ifEmpty { "—" }, c)
                    KvRow("版本", info.coreVersion.ifEmpty { "未知" }, c)
                }

                CardBox("Agent", null, c) {
                    KvRow("状态", info.agent.ifEmpty { "还没连上 Seven Station Core" }, c)
                }

                CardBox("最近工作区", null, c) {
                    if (info.workspaces.isEmpty()) {
                        Text("还没有用过工作区", style = MaterialTheme.typography.bodySmall, color = c.muted)
                    } else {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            info.workspaces.forEach { dir ->
                                Text(
                                    text = dir,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = c.fg,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }

                CardBox("高级设置", "开着才生效，关掉完全不用", c) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "回家通道（EasyTier）",
                                style = MaterialTheme.typography.bodyMedium,
                                color = c.fg,
                            )
                            Text(
                                text = "局域网连不上时才启用，不接管系统流量",
                                style = MaterialTheme.typography.labelSmall,
                                color = c.muted,
                            )
                        }
                        Switch(
                            checked = tunnel.enabled,
                            onCheckedChange = { onTunnelChange(tunnel.copy(enabled = it)) },
                            colors = SwitchDefaults.colors(checkedTrackColor = c.fg),
                        )
                    }

                    if (tunnel.enabled) {
                        TunnelField("网络名", tunnel.network, c) { onTunnelChange(tunnel.copy(network = it)) }
                        TunnelField("网络密钥", tunnel.secret, c, password = true) {
                            onTunnelChange(tunnel.copy(secret = it))
                        }
                        TunnelField("Core 虚拟地址", tunnel.host, c, hint = "10.126.126.1:8787") {
                            onTunnelChange(tunnel.copy(host = it))
                        }
                        TunnelField("中继 / 对端（可空）", tunnel.relay, c, hint = "tcp://主机:11010") {
                            onTunnelChange(tunnel.copy(relay = it))
                        }
                        if (!tunnel.usable) {
                            Text(
                                text = "填完网络名、密钥与 Core 虚拟地址后才会启用",
                                style = MaterialTheme.typography.labelSmall,
                                color = c.muted,
                            )
                        }
                    }
                }
            }
        }
    }
}

private fun Appearance.fontOf(region: String): String = when (region) {
    "body" -> fontBody
    "work" -> fontWork
    else -> fontUi
}

private fun Appearance.withFont(region: String, step: String): Appearance = when (region) {
    "body" -> copy(fontBody = step)
    "work" -> copy(fontWork = step)
    else -> copy(fontUi = step)
}

@Composable
private fun TunnelField(
    label: String,
    value: String,
    c: SettingsColors,
    password: Boolean = false,
    hint: String = "",
    onChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        singleLine = true,
        label = { Text(label, style = MaterialTheme.typography.labelSmall) },
        placeholder = {
            if (hint.isNotEmpty()) {
                Text(hint, style = MaterialTheme.typography.bodySmall, color = c.muted)
            }
        },
        textStyle = MaterialTheme.typography.bodyMedium,
        visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
        colors = OutlinedTextFieldDefaults.colors(
            focusedTextColor = c.fg,
            unfocusedTextColor = c.fg,
            focusedBorderColor = c.muted,
            unfocusedBorderColor = c.border,
            focusedLabelColor = c.muted,
            unfocusedLabelColor = c.muted,
            cursorColor = c.fg,
        ),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun CardBox(
    title: String,
    subtitle: String?,
    c: SettingsColors,
    content: @Composable () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(c.card)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = c.fg)
            if (subtitle != null) {
                Text(subtitle, style = MaterialTheme.typography.labelSmall, color = c.muted)
            }
        }
        content()
    }
}

@Composable
private fun Pills(
    options: List<Pair<String, String>>,
    selected: String,
    c: SettingsColors,
    onPick: (String) -> Unit,
) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        options.forEach { (id, name) ->
            val on = id == selected
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = if (on) c.active else Color.Transparent,
                border = if (on) null else BorderStroke(1.dp, c.border),
                modifier = Modifier
                    .weight(1f)
                    .clickable { onPick(id) },
            ) {
                Box(
                    modifier = Modifier.padding(vertical = 9.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = name,
                        style = MaterialTheme.typography.labelLarge,
                        color = if (on) c.fg else c.muted,
                    )
                }
            }
        }
    }
}

@Composable
private fun KvRow(key: String, value: String, c: SettingsColors) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(key, style = MaterialTheme.typography.bodyMedium, color = c.muted)
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            color = c.fg,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(start = 12.dp),
        )
    }
}
