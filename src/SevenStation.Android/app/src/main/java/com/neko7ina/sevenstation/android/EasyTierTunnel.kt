package com.neko7ina.sevenstation.android

import com.easytier.jni.EasyTierJNI
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Runs one easyTier network instance in no-TUN mode and exposes Core through a local port.
 *
 * No-TUN is deliberate: a TUN device would need VpnService on Android, which takes the system's
 * only VPN slot and routes everything, while this app only ever talks to its own Core. Without TUN
 * the node cannot start connections of its own, so `port_forward` is what makes the remote Core
 * reachable — 127.0.0.1:8790 → <Core virtual address>.
 */
object EasyTierTunnel {
    const val LocalHost = "127.0.0.1"
    const val LocalPort = 8790

    private const val InstanceName = "sevenstation"
    private const val InstanceId = "6f0b1c1e-8f9a-4c3d-9d21-6a1e2f7c4b10"

    private val running = AtomicBoolean(false)

    /** Local address the WebView should load while the tunnel carries traffic. */
    val localUrl: String get() = "http://$LocalHost:$LocalPort"

    val isRunning: Boolean get() = running.get()

    /**
     * Builds the TOML easyTier expects. Kept as a pure function so the shape can be asserted
     * without starting anything.
     */
    fun configOf(config: TunnelConfig): String {
        val selfAddress = if (config.ipv4.isBlank()) "" else "ipv4 = \"${config.ipv4.trim()}\"\n"
        val peers = if (config.relay.isBlank()) {
            ""
        } else {
            """

            [[peer]]
            uri = "${config.relay.trim()}"
            """.trimEnd()
        }

        return """
            hostname = "sevenstation-android"
            instance_name = "$InstanceName"
            instance_id = "$InstanceId"
            $selfAddress
            [network_identity]
            network_name = "${config.network.trim()}"
            network_secret = "${config.secret.trim()}"

            [[port_forward]]
            bind_addr = "127.0.0.1:$LocalPort"
            dst_addr = "${config.host.trim()}"
            proto = "tcp"

            [flags]
            no_tun = true$peers
        """.trimIndent()
    }

    /**
     * Starts the instance. Blocking (the JNI call sets up sockets and talks to peers), so callers
     * must be on a background thread.
     */
    fun start(config: TunnelConfig): String? {
        if (!config.usable) {
            return "网络名、密钥与 Core 虚拟地址都要填"
        }

        return try {
            // A stale instance from a previous attempt would keep the port bound.
            runCatching { EasyTierJNI.stopAllInstances() }

            val code = EasyTierJNI.runNetworkInstance(configOf(config))
            if (code != 0) {
                return EasyTierJNI.getLastError() ?: "启动失败（返回 $code）"
            }

            running.set(true)
            null
        } catch (error: Throwable) {
            EasyTierJNI.getLastError() ?: (error.message ?: error.javaClass.simpleName)
        }
    }

    fun stop() {
        runCatching { EasyTierJNI.stopAllInstances() }
        running.set(false)
    }

    /** One line of peer information for the settings screen; empty when nothing is running. */
    fun summary(): String {
        if (!running.get()) {
            return ""
        }

        return runCatching { EasyTierJNI.collectNetworkInfos(8) }
            .getOrNull()
            ?.takeIf { it.isNotBlank() }
            ?: ""
    }
}
