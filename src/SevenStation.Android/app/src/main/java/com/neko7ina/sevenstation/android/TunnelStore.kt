package com.neko7ina.sevenstation.android

import android.content.Context

/**
 * The easyTier tunnel is opt-in: a home LAN is enough most of the time, and the tunnel only earns
 * its keep when that fails. Configuration is per device and never leaves the phone — the network
 * name and secret belong to the user's own easyTier network, not to Seven Station Core.
 */
data class TunnelConfig(
    val enabled: Boolean = false,
    val network: String = "",
    val secret: String = "",
    val ipv4: String = "",
    val host: String = "",
    val relay: String = "",
    /**
     * What this device calls itself inside the easyTier network. Blank keeps the old fixed name, so
     * existing installs are unaffected and nobody has to fill it in.
     */
    val name: String = "",
    /**
     * Try a direct load even when the current Wi-Fi is not on the Core's subnet. Only worth turning
     * on when a cross-subnet route or a mesh network (ZeroTier, EasyTier) already reaches home.
     */
    val crossSubnet: Boolean = false,
) {
    /** Only worth starting when the switch is on and the three required fields are filled in. */
    val usable: Boolean
        get() = enabled && network.isNotBlank() && secret.isNotBlank() && host.isNotBlank()
}

class TunnelStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    var value: TunnelConfig
        get() = TunnelConfig(
            enabled = prefs.getBoolean(KEY_ENABLED, false),
            network = prefs.getString(KEY_NETWORK, null) ?: "",
            secret = prefs.getString(KEY_SECRET, null) ?: "",
            ipv4 = prefs.getString(KEY_IPV4, null) ?: "",
            host = prefs.getString(KEY_HOST, null) ?: "",
            relay = prefs.getString(KEY_RELAY, null) ?: "",
            name = prefs.getString(KEY_NAME, null) ?: "",
            crossSubnet = prefs.getBoolean(KEY_CROSS_SUBNET, false),
        )
        set(value) {
            prefs.edit()
                .putBoolean(KEY_ENABLED, value.enabled)
                .putString(KEY_NETWORK, value.network)
                .putString(KEY_SECRET, value.secret)
                .putString(KEY_IPV4, value.ipv4)
                .putString(KEY_HOST, value.host)
                .putString(KEY_RELAY, value.relay)
                .putString(KEY_NAME, value.name)
                .putBoolean(KEY_CROSS_SUBNET, value.crossSubnet)
                .apply()
        }

    private companion object {
        const val NAME = "sevenstation"
        const val KEY_ENABLED = "tunnel.enabled"
        const val KEY_NETWORK = "tunnel.network"
        const val KEY_SECRET = "tunnel.secret"
        const val KEY_IPV4 = "tunnel.ipv4"
        const val KEY_HOST = "tunnel.host"
        const val KEY_RELAY = "tunnel.relay"
        const val KEY_NAME = "tunnel.name"
        const val KEY_CROSS_SUBNET = "tunnel.crossSubnet"
    }
}
