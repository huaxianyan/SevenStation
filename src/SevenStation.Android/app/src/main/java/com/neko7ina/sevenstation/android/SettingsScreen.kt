package com.neko7ina.sevenstation.android

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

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
 * Native settings, built from plain Material 3 components: this screen is its own surface and
 * takes its colours from the dynamic scheme, not from the page behind it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    appearance: Appearance,
    tunnel: TunnelConfig,
    info: HeaderState,
    onChange: (Appearance) -> Unit,
    onTunnelChange: (TunnelConfig) -> Unit,
    onClose: () -> Unit,
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("设置") },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Group("外观") {
                Label("主题")
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    THEME_OPTIONS.forEach { (id, name) ->
                        FilterChip(
                            selected = appearance.theme == id,
                            onClick = { onChange(appearance.copy(theme = id)) },
                            label = { Text(name) },
                        )
                    }
                }

                Label("配色")
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    PALETTE_OPTIONS.forEach { (id, name, dot) ->
                        FilterChip(
                            selected = appearance.palette == id,
                            onClick = { onChange(appearance.copy(palette = id)) },
                            label = { Text(name) },
                            leadingIcon = {
                                Box(
                                    modifier = Modifier
                                        .size(14.dp)
                                        .clip(CircleShape)
                                        .background(
                                            parseColor(dot, MaterialTheme.colorScheme.onSurfaceVariant),
                                        ),
                                )
                            },
                        )
                    }
                }
            }

            Group("字体大小") {
                FONT_REGIONS.forEach { (id, name, hint) ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(name, style = MaterialTheme.typography.bodyMedium)
                        Text(
                            text = hint,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        FONT_OPTIONS.forEach { (step, label) ->
                            FilterChip(
                                selected = appearance.fontOf(id) == step,
                                onClick = { onChange(appearance.withFont(id, step)) },
                                label = { Text(label) },
                            )
                        }
                    }
                }
            }

            Group("连接") {
                KvRow("地址", info.address.ifEmpty { "—" })
                KvRow("版本", info.coreVersion.ifEmpty { "未知" })
            }

            Group("Agent") {
                KvRow("状态", info.agent.ifEmpty { "还没连上 Seven Station Core" })
            }

            Group("最近工作区") {
                if (info.workspaces.isEmpty()) {
                    Text(
                        text = "还没有用过工作区",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                } else {
                    info.workspaces.forEach { dir ->
                        Text(
                            text = dir,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }

            Group("高级设置") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("回家通道（EasyTier）", style = MaterialTheme.typography.bodyLarge)
                        Text(
                            text = "局域网连不上时才启用",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(
                        checked = tunnel.enabled,
                        onCheckedChange = { onTunnelChange(tunnel.copy(enabled = it)) },
                    )
                }

                if (tunnel.enabled) {
                    TunnelField("网络名", tunnel.network) {
                        onTunnelChange(tunnel.copy(network = it))
                    }
                    TunnelField("网络密钥", tunnel.secret, password = true) {
                        onTunnelChange(tunnel.copy(secret = it))
                    }
                    TunnelField("Core 虚拟地址", tunnel.host, placeholder = "10.126.126.1:8787") {
                        onTunnelChange(tunnel.copy(host = it))
                    }
                    TunnelField("中继 / 对端", tunnel.relay, placeholder = "tcp://主机:11010，可空") {
                        onTunnelChange(tunnel.copy(relay = it))
                    }
                    if (!tunnel.usable) {
                        Text(
                            text = "填完网络名、密钥与 Core 虚拟地址后才会启用",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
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
private fun Group(title: String, content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surfaceContainer,
        ),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            content()
        }
    }
}

@Composable
private fun Label(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun KvRow(key: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = key,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(text = value, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun TunnelField(
    label: String,
    value: String,
    password: Boolean = false,
    placeholder: String = "",
    onChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        singleLine = true,
        label = { Text(label) },
        placeholder = {
            if (placeholder.isNotEmpty()) {
                Text(placeholder, style = MaterialTheme.typography.bodySmall)
            }
        },
        visualTransformation = if (password) {
            PasswordVisualTransformation()
        } else {
            androidx.compose.ui.text.input.VisualTransformation.None
        },
        modifier = Modifier.fillMaxWidth(),
    )
}
