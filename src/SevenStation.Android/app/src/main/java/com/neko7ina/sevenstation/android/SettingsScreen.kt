package com.neko7ina.sevenstation.android

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.background
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.core.content.FileProvider
import androidx.compose.ui.unit.dp

private val THEME_OPTIONS = listOf("system" to "跟随系统", "light" to "浅色", "dark" to "深色")
private val PALETTE_OPTIONS = listOf(
    Triple("paper", "纸白", "#9aa0aa"),
    Triple("sand", "暖砂", "#c08a55"),
    Triple("mist", "雾蓝", "#5a99dd"),
    Triple("pine", "松绿", "#4fa879"),
)
private val FONT_OPTIONS = listOf("s" to "小", "m" to "标准", "l" to "大", "xl" to "特大")
private val ENTER_OPTIONS = listOf("send" to "发送", "newline" to "换行")
private val FONT_REGIONS = listOf(
    Triple("body", "对话正文", "提问与回答的正文"),
    Triple("work", "过程区", "工作步骤、命令与输出"),
    Triple("ui", "界面", "侧栏、输入框与面板"),
)

/**
 * Means "connected" rather than decorating anything, so it stays out of the dynamic scheme: the
 * user has to be able to recognise the state whatever the wallpaper seed produces.
 */
private val StateConnected = Color(0xFF4FA879)

private const val REPO_URL = "https://github.com/huaxianyan/SevenStation"
private const val PI_URL = "https://github.com/earendil-works"
private const val EASYTIER_URL = "https://github.com/EasyTier/EasyTier"

private enum class Page { Root, Font, Tunnel, Status, About }

private sealed interface Sheet {
    data object Theme : Sheet
    data object Palette : Sheet
    data class Font(val region: String) : Sheet
    data object EnterKey : Sheet
}

/**
 * Settings follow the usual Android shape: a short list of rows, each showing its current value,
 * opening either a sheet (theme, palette, font) or a page of its own (tunnel, status, about).
 * Read-only details live on their own pages instead of being spread across the root list.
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
    var page by remember { mutableStateOf(Page.Root) }
    var sheet by remember { mutableStateOf<Sheet?>(null) }

    // Inner pages consume back first; at the root the host's handler closes settings.
    BackHandler(enabled = page != Page.Root) { page = Page.Root }

    // Same transition as the rest of the app (PixelText's default): the covered page only travels
    // a quarter and scales back, the new one slides in whole.
    AnimatedContent(
        targetState = page,
        transitionSpec = {
            if (targetState.ordinal > initialState.ordinal) NavMotion.forward() else NavMotion.back()
        },
        label = "settings-page",
    ) { current ->
        when (current) {
            Page.Root -> RootPage(
                appearance = appearance,
                tunnel = tunnel,
                info = info,
                onTunnelChange = onTunnelChange,
                onChange = onChange,
                onOpen = { page = it },
                onSheet = { sheet = it },
                onClose = onClose,
            )
            Page.Font -> FontPage(appearance, onChange) { page = Page.Root }
            Page.Tunnel -> TunnelPage(tunnel, onTunnelChange) { page = Page.Root }
            Page.Status -> StatusPage(info) { page = Page.Root }
            Page.About -> AboutPage { page = Page.Root }
        }
    }

    sheet?.let { open ->
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { sheet = null },
            sheetState = sheetState,
            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
        ) {
            when (open) {
                Sheet.Theme -> PickerSheet(
                    title = "主题",
                    options = THEME_OPTIONS.map { (id, name) -> id to (name to null) },
                    selected = appearance.theme,
                ) {
                    onChange(appearance.copy(theme = it))
                    sheet = null
                }
                Sheet.Palette -> PickerSheet(
                    title = "配色",
                    options = PALETTE_OPTIONS.map { (id, name, dot) -> id to (name to dot) },
                    selected = appearance.palette,
                ) {
                    onChange(appearance.copy(palette = it))
                    sheet = null
                }
                is Sheet.Font -> PickerSheet(
                    title = FONT_REGIONS.first { it.first == open.region }.second,
                    options = FONT_OPTIONS.map { (step, label) -> step to (label to null) },
                    selected = appearance.fontOf(open.region),
                ) {
                    onChange(appearance.withFont(open.region, it))
                    sheet = null
                }
                Sheet.EnterKey -> PickerSheet(
                    title = "回车键",
                    options = ENTER_OPTIONS.map { (id, label) -> id to (label to null) },
                    selected = appearance.enterKey,
                ) {
                    onChange(appearance.copy(enterKey = it))
                    sheet = null
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RootPage(
    appearance: Appearance,
    tunnel: TunnelConfig,
    info: HeaderState,
    onTunnelChange: (TunnelConfig) -> Unit,
    onChange: (Appearance) -> Unit,
    onOpen: (Page) -> Unit,
    onSheet: (Sheet) -> Unit,
    onClose: () -> Unit,
) {
    val connected = info.address.isNotEmpty()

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
                .padding(bottom = 24.dp),
        ) {
            SectionLabel("外观")
            CardGroup {
                ValueRow("主题", THEME_OPTIONS, appearance.theme) { onSheet(Sheet.Theme) }
                ListItem(
                    modifier = Modifier.heightIn(min = 72.dp),
                    headlineContent = { Text("动态取色") },
                    supportingContent = {
                        Text(
                            if (appearance.dynamicColor) "跟随壁纸配色"
                            else "关闭时用固定蓝",
                        )
                    },
                    trailingContent = {
                        Switch(
                            checked = appearance.dynamicColor,
                            onCheckedChange = { onChange(appearance.copy(dynamicColor = it)) },
                        )
                    },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                )
                ValueRow(
                    title = "配色",
                    options = PALETTE_OPTIONS.map { Triple(it.first, it.second, it.third) },
                    current = appearance.palette,
                    dot = true,
                    enabled = !appearance.dynamicColor,
                    hint = if (appearance.dynamicColor) "由壁纸决定，关闭动态取色后可选" else null,
                ) { onSheet(Sheet.Palette) }
                ValueRow("字体大小", FONT_OPTIONS, appearance.fontUi) { onOpen(Page.Font) }
                ValueRow("回车键", ENTER_OPTIONS, appearance.enterKey) { onSheet(Sheet.EnterKey) }
            }

            SectionLabel("高级")
            CardGroup {
                ListItem(
                    headlineContent = { Text("回家通道") },
                    supportingContent = {
                        Text(if (tunnel.enabled) "EasyTier · 局域网连不上时才启用" else "未启用")
                    },
                    trailingContent = {
                        Switch(
                            checked = tunnel.enabled,
                            onCheckedChange = { onTunnelChange(tunnel.copy(enabled = it)) },
                        )
                    },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                    modifier = Modifier.heightIn(min = 72.dp).clickable { onOpen(Page.Tunnel) },
                )
                ListItem(
                    modifier = Modifier.heightIn(min = 72.dp),
                    headlineContent = { Text("跨网段直连") },
                    supportingContent = {
                        Text(
                            if (tunnel.crossSubnet) {
                                "不同网段也先试 5 秒直连"
                            } else {
                                "不是家里的 Wi-Fi 就直接走回家通道"
                            },
                        )
                    },
                    trailingContent = {
                        Switch(
                            checked = tunnel.crossSubnet,
                            onCheckedChange = { onTunnelChange(tunnel.copy(crossSubnet = it)) },
                        )
                    },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                )
            }

            SectionLabel("其他")
            CardGroup {
                ListItem(
                    headlineContent = { Text("状态") },
                    trailingContent = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                text = if (connected) "已连接" else "未连接",
                                style = MaterialTheme.typography.bodyMedium,
                                color = if (connected) {
                                    StateConnected
                                } else {
                                    MaterialTheme.colorScheme.onSurfaceVariant
                                },
                            )
                            Chevron()
                        }
                    },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                    modifier = Modifier.heightIn(min = 72.dp).clickable { onOpen(Page.Status) },
                )
                ValueRow("关于", emptyList<Pair<String, String>>(), "") { onOpen(Page.About) }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FontPage(appearance: Appearance, onChange: (Appearance) -> Unit, onBack: () -> Unit) {
    var sheetRegion by remember { mutableStateOf<String?>(null) }

    Scaffold(topBar = { PageBar("字体大小", onBack) }) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState()),
        ) {
            SectionLabel("分区")
            CardGroup {
                FONT_REGIONS.forEachIndexed { index, (id, name, hint) ->
                    ListItem(
                        headlineContent = { Text(name) },
                        supportingContent = { Text(hint) },
                        trailingContent = {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    text = FONT_OPTIONS.first { it.first == appearance.fontOf(id) }.second,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Chevron()
                            }
                        },
                        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                        modifier = Modifier.heightIn(min = 72.dp).clickable { sheetRegion = id },
                    )
                }
            }
        }
    }

    sheetRegion?.let { region ->
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { sheetRegion = null },
            sheetState = sheetState,
            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
        ) {
            PickerSheet(
                title = FONT_REGIONS.first { it.first == region }.second,
                options = FONT_OPTIONS.map { (step, label) -> step to (label to null) },
                selected = appearance.fontOf(region),
            ) {
                onChange(appearance.withFont(region, it))
                sheetRegion = null
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TunnelPage(tunnel: TunnelConfig, onChange: (TunnelConfig) -> Unit, onBack: () -> Unit) {
    var testing by remember { mutableStateOf(false) }
    var outcome by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    val scope = rememberCoroutineScope()

    Scaffold(topBar = { PageBar("回家通道", onBack) }) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState()),
        ) {
            CardGroup(Modifier.padding(top = 8.dp)) {
                ListItem(
                    modifier = Modifier.heightIn(min = 72.dp),
                    headlineContent = { Text("启用") },
                    supportingContent = { Text("局域网连不上时才启动 EasyTier，不接管系统流量") },
                    trailingContent = {
                        Switch(
                            checked = tunnel.enabled,
                            onCheckedChange = { onChange(tunnel.copy(enabled = it)) },
                        )
                    },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                )
                if (tunnel.enabled) {
                    ListItem(
                        modifier = Modifier.heightIn(min = 72.dp),
                        headlineContent = { Text("安全模式") },
                        supportingContent = { Text("用本机密钥对确认节点身份") },
                        trailingContent = {
                            Switch(
                                checked = tunnel.secureEnabled,
                                enabled = !tunnel.credentialMode,
                                onCheckedChange = { onChange(tunnel.copy(secureMode = it)) },
                            )
                        },
                        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                    )
                }
            }

            if (tunnel.enabled) {
                Column(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    TunnelField("网络名", tunnel.network) { onChange(tunnel.copy(network = it)) }
                    TunnelField("网络密钥", tunnel.secret, password = true) {
                        onChange(tunnel.copy(secret = it))
                    }
                    if (tunnel.secureEnabled) {
                        TunnelField(
                            "本机公钥",
                            tunnel.ownPublicKey,
                            readOnly = true,
                            placeholder = "打开安全模式后生成",
                        ) {}
                    }
                    // easyTier 2.6.4 --credential: implies secure mode and replaces the network secret.
                    TunnelField(
                        "凭据（可空）",
                        tunnel.credential,
                        password = true,
                        placeholder = "Base64 X25519 私钥",
                        hint = "填了按凭据节点入网，不用网络密钥",
                    ) {
                        onChange(tunnel.copy(credential = it))
                    }
                    TunnelField(
                        "凭据文件（可空）",
                        tunnel.credentialFile,
                        placeholder = "/data/user/0/.../credentials.json",
                        hint = "EasyTier credential_file：已信任节点的凭据存储",
                    ) {
                        onChange(tunnel.copy(credentialFile = it))
                    }
                    // easyTier needs a virtual address to identify this node; without one the peers
                    // list shows virtual_ipv4: null and nothing can be routed to us.
                    TunnelField(
                        "本机虚拟 IP",
                        tunnel.ipv4,
                        placeholder = "10.77.7.88",
                    ) {
                        onChange(tunnel.copy(ipv4 = it))
                    }
                    // Shown to peers and in easyTier's own admin UI; blank keeps the built-in name.
                    TunnelField(
                        "设备名称",
                        tunnel.name,
                        placeholder = "sevenstation-android",
                        hint = "留空时显示为 sevenstation-android",
                    ) {
                        onChange(tunnel.copy(name = it))
                    }
                    TunnelField("Core 虚拟地址", tunnel.host, placeholder = "10.126.126.1:8787") {
                        onChange(tunnel.copy(host = it))
                    }
                    TunnelField("中继 / 对端（可空）", tunnel.relay, placeholder = "tcp://主机:11010") {
                        onChange(tunnel.copy(relay = it))
                    }
                    if (!tunnel.usable) {
                        Text(
                            text = if (tunnel.credentialMode && !tunnel.credentialValid) {
                                "凭据不是有效的 Base64 X25519 私钥"
                            } else {
                                "填完网络名、网络密钥或凭据、Core 虚拟地址后才会启用"
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else if (tunnel.ipv4.isBlank()) {
                        Text(
                            text = "本机虚拟 IP 留空时 easyTier 不会给这个节点分配地址，多数情况下连不上",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.error,
                        )
                    }

                    // Manual proof that the tunnel works. The page walks the same path by itself
                    // (WebScreen falls back to it when the LAN is out of reach).
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Button(
                            enabled = tunnel.usable && !testing,
                            onClick = {
                                testing = true
                                outcome = null
                                scope.launch {
                                    val message = withContext(Dispatchers.IO) { testTunnel(tunnel) }
                                    outcome = message
                                    testing = false
                                }
                            },
                        ) {
                            Text(if (testing) "连接中…" else "测试连接")
                        }
                        if (testing) {
                            CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                        }
                    }

                    outcome?.let { (ok, text) ->
                        Text(
                            text = text,
                            style = MaterialTheme.typography.bodySmall,
                            color = if (ok) StateConnected else MaterialTheme.colorScheme.error,
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StatusPage(info: HeaderState, onBack: () -> Unit) {
    val connected = info.address.isNotEmpty()

    Scaffold(topBar = { PageBar("状态", onBack) }) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState()),
        ) {
            SectionLabel("连接")
            CardGroup {
                ListItem(
                    modifier = Modifier.heightIn(min = 72.dp),
                    headlineContent = { Text("状态") },
                    trailingContent = {
                        Text(
                            text = if (connected) "已连接" else "未连接",
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (connected) StateConnected else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                )
                InfoRow("地址", info.address.ifEmpty { "—" })
            }

            SectionLabel("Seven Station Core")
            CardGroup {
                InfoRow("版本", info.coreVersion.ifEmpty { "未知" })
                InfoRow("Agent", info.agent.ifEmpty { "未连接" })
            }

            SectionLabel("最近工作区")
            CardGroup {
                if (info.workspaces.isEmpty()) {
                    InfoRow("工作区", "还没有用过")
                } else {
                    info.workspaces.forEachIndexed { index, dir ->
                            ListItem(
                                modifier = Modifier.heightIn(min = 72.dp),
                            headlineContent = {
                                Text(dir, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            },
                            colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AboutPage(onBack: () -> Unit) {
    val context = LocalContext.current
    val version = remember {
        runCatching {
            context.packageManager.getPackageInfo(context.packageName, 0).versionName
        }.getOrNull().orEmpty()
    }
    val open: (String) -> Unit = { url ->
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }

    Scaffold(topBar = { PageBar("关于", onBack) }) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(bottom = 24.dp),
        ) {
            Column(modifier = Modifier.padding(start = 24.dp, top = 20.dp, bottom = 4.dp)) {
                Text("Seven Station", style = MaterialTheme.typography.headlineSmall)
                Text(
                    text = if (version.isEmpty()) "Android" else "$version · Android",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }

            SectionLabel("项目")
            CardGroup {
                LinkRow("仓库", "huaxianyan/SevenStation") { open(REPO_URL) }
                InfoRow("许可证", "GPL-3.0")
            }

            SectionLabel("致谢")
            CardGroup {
                LinkRow("Pi", "对话运行时") { open(PI_URL) }
                LinkRow("EasyTier", "组网") { open(EASYTIER_URL) }
            }

            // A release build cannot read its own logcat, so the only way to see what went wrong
            // on someone's phone is to have them hand the file back.
            SectionLabel("诊断")
            CardGroup {
                LinkRow("导出日志", "最近的连接与隧道记录") { exportLogs(context) }
            }
        }
    }
}

private fun exportLogs(context: Context) {
    runCatching {
        val file = AppLog.file() ?: return@runCatching
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, "Seven Station 日志")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(
            Intent.createChooser(intent, "导出日志").apply {
                // The chooser is what actually starts, and it drops the grant carried by the inner
                // intent unless it is repeated here.
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            },
        )
    }
}

@Composable
private fun PickerSheet(
    title: String,
    options: List<Pair<String, Pair<String, String?>>>,
    selected: String,
    onPick: (String) -> Unit,
) {
    Column(modifier = Modifier.padding(bottom = 24.dp)) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.padding(start = 24.dp, bottom = 8.dp),
        )
        options.forEach { (id, content) ->
            val (label, dot) = content
            ListItem(
                headlineContent = { Text(label) },
                leadingContent = if (dot != null) {
                    {
                        Box(
                            modifier = Modifier
                                .size(20.dp)
                                .clip(CircleShape)
                                .background(
                                    parseColor(dot, MaterialTheme.colorScheme.onSurfaceVariant),
                                ),
                        )
                    }
                } else {
                    null
                },
                trailingContent = { RadioButton(selected = selected == id, onClick = null) },
                colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                modifier = Modifier.heightIn(min = 72.dp).clickable { onPick(id) },
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PageBar(title: String, onBack: () -> Unit) {
    TopAppBar(
        title = { Text(title) },
        navigationIcon = {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回")
            }
        },
    )
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.primary,
        // 16dp matches ListItem's own content inset, so group titles line up with the rows below
        // them now that the rows no longer sit inside a card.
        modifier = Modifier.padding(start = 16.dp, top = 20.dp, bottom = 4.dp),
    )
}

@Composable
private fun CardGroup(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Column(modifier = modifier.fillMaxWidth()) { content() }
}

@Composable
private fun RowDivider() {
    HorizontalDivider(
        modifier = Modifier.padding(horizontal = 16.dp),
        color = MaterialTheme.colorScheme.outlineVariant,
    )
}

@Composable
private fun Chevron() {
    Icon(
        Icons.AutoMirrored.Filled.KeyboardArrowRight,
        contentDescription = null,
        tint = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

/**
 * A row whose trailing text is the current value of [options]; [current] is the id, not the label.
 */
@Composable
private fun ValueRow(
    title: String,
    options: List<Pair<String, String>>,
    current: String,
    onClick: () -> Unit,
) = ValueRow(
    title = title,
    options = options.map { Triple(it.first, it.second, null) },
    current = current,
    dot = false,
    onClick = onClick,
)

@Composable
private fun ValueRow(
    title: String,
    options: List<Triple<String, String, String?>>,
    current: String,
    dot: Boolean = false,
    enabled: Boolean = true,
    hint: String? = null,
    onClick: () -> Unit,
) {
    val picked = options.firstOrNull { it.first == current }
    val dotColor = picked?.third
    ListItem(
        headlineContent = { Text(title) },
        supportingContent = if (hint != null) {
            { Text(hint) }
        } else {
            null
        },
        leadingContent = if (dot && dotColor != null) {
            {
                Box(
                    modifier = Modifier
                        .size(16.dp)
                        .clip(CircleShape)
                        .background(
                            parseColor(dotColor, MaterialTheme.colorScheme.onSurfaceVariant),
                        ),
                )
            }
        } else {
            null
        },
        trailingContent = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (picked != null) {
                    Text(
                        text = picked.second,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Chevron()
            }
        },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = Modifier
            .alpha(if (enabled) 1f else 0.38f)
            .clickable(enabled = enabled, onClick = onClick),
    )
}

@Composable
private fun InfoRow(title: String, value: String) {
    ListItem(
        modifier = Modifier.heightIn(min = 72.dp),
        headlineContent = { Text(title) },
        trailingContent = {
            Text(
                text = value,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
    )
}

@Composable
private fun LinkRow(title: String, supporting: String, onClick: () -> Unit) {
    ListItem(
        headlineContent = { Text(title) },
        supportingContent = { Text(supporting) },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = Modifier.heightIn(min = 72.dp).clickable(onClick = onClick),
    )
}

@Composable
private fun TunnelField(
    label: String,
    value: String,
    password: Boolean = false,
    readOnly: Boolean = false,
    placeholder: String = "",
    hint: String = "",
    onChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = value,
        onValueChange = if (readOnly) ({}) else onChange,
        readOnly = readOnly,
        singleLine = true,
        label = { Text(label) },
        placeholder = {
            if (placeholder.isNotEmpty()) {
                Text(placeholder, style = MaterialTheme.typography.bodySmall)
            }
        },
        // Material only shows the placeholder while the field has focus, so an empty optional field
        // looks like it has nothing to say. The hint states the fallback that applies instead.
        supportingText = if (hint.isNotEmpty()) {
            { Text(hint, style = MaterialTheme.typography.bodySmall) }
        } else {
            null
        },
        visualTransformation = if (password) {
            PasswordVisualTransformation()
        } else {
            VisualTransformation.None
        },
        modifier = Modifier.fillMaxWidth(),
    )
}

/**
 * Starts easyTier and asks Core through the forwarded port. Runs off the main thread.
 * A 404 means the tunnel itself works but the installed Core predates /api/ping.
 */
private fun testTunnel(config: TunnelConfig): Pair<Boolean, String> {
    val failure = EasyTierTunnel.start(config)
    if (failure != null) {
        return false to "隧道起不来：$failure"
    }

    // Peers need a moment; keep trying before calling it broken.
    var lastError = ""
    repeat(10) {
        try {
            val connection = URL(EasyTierTunnel.localUrl + "/api/ping").openConnection() as HttpURLConnection
            connection.connectTimeout = 2000
            connection.readTimeout = 2000
            val code = connection.responseCode
            val body = if (code < 400) connection.inputStream.bufferedReader().readText() else ""

            if (code == HttpURLConnection.HTTP_OK) {
                val version = Regex(""""version"\s*:\s*"([^"]*)"""").find(body)?.groupValues?.get(1)
                return true to "隧道已连通" + (version?.let { "，Core $it" } ?: "")
            }

            if (code == HttpURLConnection.HTTP_NOT_FOUND) {
                return true to "隧道已连通（这个 Core 版本没有 /api/ping）"
            }

            lastError = "Core 返回 $code"
        } catch (error: Throwable) {
            lastError = error.message ?: error.javaClass.simpleName
        }
        Thread.sleep(1000)
    }

    val peers = EasyTierTunnel.summary().trim()
    return false to buildString {
        append("隧道起来了但连不到 Core：$lastError")
        // Peer information separates "the tunnel never reached anyone" from "the network is up
        // but the Core address is wrong", which look identical from the HTTP side.
        if (peers.isNotEmpty()) {
            append("\n对端：")
            append(if (peers.length > 300) peers.take(300) + "…" else peers)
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
