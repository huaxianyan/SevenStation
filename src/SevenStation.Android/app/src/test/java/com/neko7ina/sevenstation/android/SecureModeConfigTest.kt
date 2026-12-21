package com.neko7ina.sevenstation.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

/**
 * The TOML easyTier 2.6.4 reads for secure mode. `[secure_mode]` sits on the top-level Config
 * (`secure_mode: Option<SecureModeConfig>`, fields enabled / local_private_key / local_public_key),
 * `credential_file` is a top-level PathBuf; a credential node (no network_secret) joins as
 * `NetworkIdentity::new_credential`.
 */
class SecureModeConfigTest {
    private fun unhex(value: String): ByteArray =
        ByteArray(value.length / 2) { i -> value.substring(i * 2, i * 2 + 2).toInt(16).toByte() }

    private fun b64(hex: String): String = Base64.getEncoder().encodeToString(unhex(hex))

    private val alicePrivate = b64("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a")
    private val alicePublic = b64("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a")

    private fun base(): TunnelConfig = TunnelConfig(
        enabled = true,
        network = "numeron",
        secret = "s3cret",
        ipv4 = "10.77.7.88",
        host = "10.77.7.1:11010",
        relay = "tcp://relay.example:11010",
    )

    @Test
    fun secretOnlyKeepsOldConfigWithoutSecureMode() {
        val toml = EasyTierTunnel.configOf(base())
        assertTrue(toml.contains("[network_identity]"))
        assertTrue(toml.contains("network_name = \"numeron\""))
        assertTrue(toml.contains("network_secret = \"s3cret\""))
        assertFalse(toml.contains("secure_mode"))
        assertFalse(toml.contains("credential_file"))
        assertTrue(toml.contains("ipv4 = \"10.77.7.88/24\""))
        assertTrue(toml.contains("[[port_forward]]"))
        assertTrue(toml.contains("no_tun = true"))
        assertTrue(toml.contains("[[peer]]"))
    }

    @Test
    fun secureModeWritesTheWholeX25519Pair() {
        val toml = EasyTierTunnel.configOf(
            base().copy(secureMode = true, securePrivateKey = alicePrivate, securePublicKey = alicePublic),
        )
        assertTrue(
            toml.contains(
                "[secure_mode]\nenabled = true\n" +
                    "local_private_key = \"$alicePrivate\"\n" +
                    "local_public_key = \"$alicePublic\"",
            ),
        )
        // The secret network keeps its network_secret; secure mode is in addition to it.
        assertTrue(toml.contains("network_secret = \"s3cret\""))
    }

    @Test
    fun secureModeDerivesMissingPublicKeyFromPrivateKey() {
        val toml = EasyTierTunnel.configOf(base().copy(secureMode = true, securePrivateKey = alicePrivate))
        assertTrue(toml.contains("local_public_key = \"$alicePublic\""))
    }

    @Test
    fun credentialModeDropsNetworkSecretAndUsesTheKey() {
        val config = base().copy(credential = alicePrivate)
        val toml = EasyTierTunnel.configOf(config)
        assertFalse(toml.contains("network_secret"))
        assertTrue(toml.contains("network_name = \"numeron\""))
        assertTrue(toml.contains("[secure_mode]\nenabled = true"))
        assertTrue(toml.contains("local_private_key = \"$alicePrivate\""))
        assertTrue(toml.contains("local_public_key = \"$alicePublic\""))
        assertTrue(config.usable)
    }

    @Test
    fun credentialFileIsATopLevelKeyBeforeAnyTable() {
        val path = "C:\\data\\credentials.json"
        val toml = EasyTierTunnel.configOf(base().copy(credentialFile = path))
        val expected = "credential_file = \"C:\\\\data\\\\credentials.json\""
        assertTrue(toml.contains(expected))
        assertTrue(toml.indexOf(expected) < toml.indexOf("[network_identity]"))
    }

    @Test
    fun invalidCredentialIsNotUsable() {
        val config = base().copy(secret = "", credential = "not a base64 key")
        assertFalse(config.credentialValid)
        assertFalse(config.usable)

        val ok = base().copy(secret = "", credential = alicePrivate)
        assertTrue(ok.credentialValid)
        assertTrue(ok.usable)
    }

    @Test
    fun secretStillRequiredWhenNoCredential() {
        assertTrue(base().copy(secret = "").usable.not())
        assertTrue(base().copy(enabled = false).usable.not())
        assertTrue(base().copy(host = "").usable.not())
    }

    @Test
    fun legacyConfigIsUnchanged() {
        val expected = """
            hostname = "sevenstation-android"
            instance_name = "sevenstation"
            instance_id = "6f0b1c1e-8f9a-4c3d-9d21-6a1e2f7c4b10"

            [network_identity]
            network_name = "numeron"
            network_secret = "s3cret"

            [[port_forward]]
            bind_addr = "127.0.0.1:8790"
            dst_addr = "10.77.7.1:11010"
            proto = "tcp"

            [flags]
            no_tun = true
        """.trimIndent()
        assertEquals(
            expected,
            EasyTierTunnel.configOf(TunnelConfig(network = "numeron", secret = "s3cret", host = "10.77.7.1:11010")),
        )
    }

    @Test
    fun legacyIpv4AndRelayAreUnchanged() {
        val expected = """
            hostname = "sevenstation-android"
            instance_name = "sevenstation"
            instance_id = "6f0b1c1e-8f9a-4c3d-9d21-6a1e2f7c4b10"
            ipv4 = "10.77.7.88/24"

            [network_identity]
            network_name = "numeron"
            network_secret = "s3cret"

            [[port_forward]]
            bind_addr = "127.0.0.1:8790"
            dst_addr = "10.77.7.1:11010"
            proto = "tcp"

            [flags]
            no_tun = true

            [[peer]]
            uri = "tcp://relay.example:11010"
        """.trimIndent()
        assertEquals(
            expected,
            EasyTierTunnel.configOf(
                TunnelConfig(
                    network = "numeron", secret = "s3cret", ipv4 = "10.77.7.88",
                    host = "10.77.7.1:11010", relay = "tcp://relay.example:11010",
                ),
            ),
        )
    }

    @Test
    fun ownKeyIsGeneratedOnceAndStable() {
        val first = ensureSecureKeys(base().copy(secureMode = true))
        assertTrue(X25519.isPrivateKey(first.securePrivateKey))
        assertEquals(X25519.publicKeyOf(first.securePrivateKey), first.securePublicKey)
        assertTrue(first.usable)
        assertEquals(first, ensureSecureKeys(first))
        val second = ensureSecureKeys(base().copy(secureMode = true))
        assertNotEquals(first.securePrivateKey, second.securePrivateKey)
    }

    @Test
    fun storedPrivateKeyRepairsMissingOrMismatchedPublicKey() {
        val missing = ensureSecureKeys(
            base().copy(secureMode = true, securePrivateKey = alicePrivate, securePublicKey = ""),
        )
        assertEquals(alicePublic, missing.securePublicKey)
        assertEquals(alicePrivate, missing.securePrivateKey)
        val wrong = ensureSecureKeys(
            base().copy(secureMode = true, securePrivateKey = alicePrivate, securePublicKey = "bad"),
        )
        assertEquals(alicePublic, wrong.securePublicKey)
    }

    @Test
    fun credentialModeNeedsNoOwnKey() {
        val config = base().copy(credential = alicePrivate)
        assertEquals(config, ensureSecureKeys(config))
    }

    @Test
    fun generatedKeyPairIsPersistedShape() {
        val (privateKey, publicKey) = X25519.generate()
        assertEquals(publicKey, X25519.publicKeyOf(privateKey))
        val config = base().copy(secureMode = true, securePrivateKey = privateKey, securePublicKey = publicKey)
        assertEquals(publicKey, config.ownPublicKey)
        assertTrue(EasyTierTunnel.configOf(config).contains("local_private_key = \"$privateKey\""))
    }
}
