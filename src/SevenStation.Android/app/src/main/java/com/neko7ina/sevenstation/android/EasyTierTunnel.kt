package com.neko7ina.sevenstation.android

import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.HttpURLConnection
import java.net.URL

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
    private const val DefaultHostname = "sevenstation-android"
    private const val InstanceId = "6f0b1c1e-8f9a-4c3d-9d21-6a1e2f7c4b10"

    private val running = AtomicBoolean(false)

    /**
     * Address the WebView should load while the tunnel carries traffic. Loopback would be the
     * obvious choice, but WebView's network stack resets those connects on this device while a
     * plain socket to the same port works, so the phone's own LAN address is used instead.
     */
    val localUrl: String
        get() = "http://$LocalHost:$LocalPort"

    /** Host the tunnel listens on from the page's point of view; also a trusted bridge origin. */
    val tunnelHost: String get() = interfaceAddress()

    private fun interfaceAddress(): String = runCatching {
        NetworkInterface.getNetworkInterfaces().toList()
            .flatMap { it.inetAddresses.toList() }
            .filterIsInstance<Inet4Address>()
            .firstOrNull { !it.isLoopbackAddress && it.isSiteLocalAddress }
            ?.hostAddress
    }.getOrNull() ?: LocalHost

    val isRunning: Boolean get() = running.get()

    /**
     * Builds the TOML easyTier expects. Kept as a pure function so the shape can be asserted
     * without starting anything.
     */
    /**
     * easyTier shows this name to peers and in its own admin UI. Quotes and newlines would break the
     * TOML string, so they are dropped rather than escaped.
     */
    internal fun hostnameOf(config: TunnelConfig): String {
        val typed = config.name.trim().replace("\"", "").replace("\n", "").replace("\r", "")
        return typed.ifEmpty { DefaultHostname }
    }

    fun configOf(config: TunnelConfig): String {
        // A bare address is what easyTier itself accepts (the server config writes ipv4 = "10.77.7.1"),
        // so the user only ever types the address; the prefix of the network Core lives on is added
        // here because a /32 would describe this one host only.
        val selfAddress = if (config.ipv4.isBlank()) {
            ""
        } else {
            val address = config.ipv4.trim()
            val withPrefix = if (address.contains('/')) address else "$address/24"
            "ipv4 = \"$withPrefix\"\n"
        }
        val peers = if (config.relay.isBlank()) {
            ""
        } else {
            """

            [[peer]]
            uri = "${config.relay.trim()}"
            """.trimEnd()
        }

        return """
            hostname = "${hostnameOf(config)}"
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
                val reason = EasyTierJNI.getLastError() ?: "启动失败（返回 $code）"
                AppLog.w("tunnel", "instance failed: $reason")
                return reason
            }

            // An open port is not the same as a working tunnel: until the peer connection is up the
            // forward accepts and drops every connection, which the page sees as a reset. Wait for
            // Core to actually answer.
            if (!waitForCore()) {
                AppLog.w("tunnel", "Core 不应答（${config.host}）")
                return "隧道起来了，但一直连不到 Core（${config.host}）"
            }

            AppLog.i("tunnel", "up, Core 应答 ${config.host}")
            running.set(true)
            null
        } catch (error: Throwable) {
            EasyTierJNI.getLastError() ?: (error.message ?: error.javaClass.simpleName)
        }
    }

    private fun waitForCore(timeoutMs: Long = 25_000): Boolean {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            // A 404 still proves the whole path works; older Core builds lack /api/ping.
            val answered = runCatching {
                val connection = URL("http://$LocalHost:$LocalPort/api/ping")
                    .openConnection() as HttpURLConnection
                connection.connectTimeout = 1500
                connection.readTimeout = 1500
                try {
                    connection.responseCode in 200..404
                } finally {
                    connection.disconnect()
                }
            }.getOrDefault(false)
            if (answered) return true
            Thread.sleep(500)
        }
        return false
    }

    fun stop() {
        if (running.get()) AppLog.i("tunnel", "stopped")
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
