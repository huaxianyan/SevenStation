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
    /** EasyTier secure mode: Noise/X25519 authentication in addition to the network secret. */
    val secureMode: Boolean = false,
    /**
     * EasyTier `--credential`: a base64 X25519 private key. When present the node joins as a
     * credential node (no network_secret), as `--credential` implies on EasyTier 2.6.4.
     */
    val credential: String = "",
    /** EasyTier `--credential-file`: where its credential manager trusts peer keys. */
    val credentialFile: String = "",
    /** This device's own secure-mode keypair (base64); generated once and persisted. */
    val securePrivateKey: String = "",
    val securePublicKey: String = "",
) {
    val credentialMode: Boolean get() = credential.isNotBlank()
    val secureEnabled: Boolean get() = secureMode || credentialMode
    val credentialValid: Boolean get() = !credentialMode || X25519.isPrivateKey(credential.trim())
    val needsOwnKey: Boolean get() = secureMode && !credentialMode

    /** The public key the user registers with the network: derived for a credential, stored otherwise. */
    val ownPublicKey: String
        get() = if (credentialMode) X25519.publicKeyOf(credential.trim()).orEmpty() else securePublicKey

    /**
     * Only worth starting when the switch is on and the required fields are filled in. A
     * credential node needs no secret, but its credential has to be a real 32-byte base64 key.
     */
    val usable: Boolean
        get() = enabled && network.isNotBlank() && (secret.isNotBlank() || credentialMode) &&
            host.isNotBlank() && credentialValid
}

class TunnelStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    var value: TunnelConfig
        get() {
            val stored = TunnelConfig(
                enabled = prefs.getBoolean(KEY_ENABLED, false),
                network = prefs.getString(KEY_NETWORK, null) ?: "",
                secret = prefs.getString(KEY_SECRET, null) ?: "",
                ipv4 = prefs.getString(KEY_IPV4, null) ?: "",
                host = prefs.getString(KEY_HOST, null) ?: "",
                relay = prefs.getString(KEY_RELAY, null) ?: "",
                name = prefs.getString(KEY_NAME, null) ?: "",
                crossSubnet = prefs.getBoolean(KEY_CROSS_SUBNET, false),
                secureMode = prefs.getBoolean(KEY_SECURE_MODE, false),
                credential = prefs.getString(KEY_CREDENTIAL, null) ?: "",
                credentialFile = prefs.getString(KEY_CREDENTIAL_FILE, null) ?: "",
                securePrivateKey = prefs.getString(KEY_SECURE_PRIVATE, null) ?: "",
                securePublicKey = prefs.getString(KEY_SECURE_PUBLIC, null) ?: "",
            )
            val ensured = ensureSecureKeys(stored)
            if (ensured != stored) write(ensured)
            return ensured
        }
        set(value) = write(ensureSecureKeys(value))

    private fun write(value: TunnelConfig) {
        prefs.edit()
            .putBoolean(KEY_ENABLED, value.enabled)
            .putString(KEY_NETWORK, value.network)
            .putString(KEY_SECRET, value.secret)
            .putString(KEY_IPV4, value.ipv4)
            .putString(KEY_HOST, value.host)
            .putString(KEY_RELAY, value.relay)
            .putString(KEY_NAME, value.name)
            .putBoolean(KEY_CROSS_SUBNET, value.crossSubnet)
            .putBoolean(KEY_SECURE_MODE, value.secureMode)
            .putString(KEY_CREDENTIAL, value.credential)
            .putString(KEY_CREDENTIAL_FILE, value.credentialFile)
            .putString(KEY_SECURE_PRIVATE, value.securePrivateKey)
            .putString(KEY_SECURE_PUBLIC, value.securePublicKey)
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
        const val KEY_SECURE_MODE = "tunnel.secureMode"
        const val KEY_CREDENTIAL = "tunnel.credential"
        const val KEY_CREDENTIAL_FILE = "tunnel.credentialFile"
        const val KEY_SECURE_PRIVATE = "tunnel.securePrivate"
        const val KEY_SECURE_PUBLIC = "tunnel.securePublic"
    }
}

/**
 * Keeps the device keypair stable across restarts and rebuilds: once generated it is reused;
 * a stored private key always wins over a missing or mismatched public key.
 */
internal fun ensureSecureKeys(config: TunnelConfig): TunnelConfig {
    if (!config.needsOwnKey) return config
    if (X25519.isPrivateKey(config.securePrivateKey)) {
        val publicKey = X25519.publicKeyOf(config.securePrivateKey)!!
        return if (publicKey == config.securePublicKey) config else config.copy(securePublicKey = publicKey)
    }
    val (privateKey, publicKey) = X25519.generate()
    return config.copy(securePrivateKey = privateKey, securePublicKey = publicKey)
}
