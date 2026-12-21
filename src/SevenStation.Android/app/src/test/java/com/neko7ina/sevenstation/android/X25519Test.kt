package com.neko7ina.sevenstation.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

/** RFC 7748 vectors; easyTier's Noise secure mode uses the same X25519 key encoding. */
class X25519Test {
    private fun hex(bytes: ByteArray): String =
        bytes.joinToString("") { "%02x".format(it.toInt() and 0xff) }

    private fun unhex(value: String): ByteArray =
        ByteArray(value.length / 2) { i -> value.substring(i * 2, i * 2 + 2).toInt(16).toByte() }

    @Test
    fun rfc7748ScalarMultVector() {
        val k = unhex("a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4")
        val u = unhex("e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c")
        assertEquals(
            "c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552",
            hex(X25519.scalarMult(k, u)),
        )
    }

    @Test
    fun rfc7748AlicePublicKey() {
        val privateKey = Base64.getEncoder().encodeToString(
            unhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"),
        )
        val expected = Base64.getEncoder().encodeToString(
            unhex("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"),
        )
        assertEquals(expected, X25519.publicKeyOf(privateKey))
    }

    @Test
    fun generatedPairIsConsistentAndRandom() {
        val (firstPrivate, firstPublic) = X25519.generate()
        val (secondPrivate, secondPublic) = X25519.generate()
        assertTrue(X25519.isPrivateKey(firstPrivate))
        assertEquals(32, Base64.getDecoder().decode(firstPrivate).size)
        assertEquals(32, Base64.getDecoder().decode(firstPublic).size)
        assertEquals(firstPublic, X25519.publicKeyOf(firstPrivate))
        assertNotEquals(firstPrivate, secondPrivate)
        assertNotEquals(firstPublic, secondPublic)
    }

    @Test
    fun rejectsMalformedKeys() {
        assertNull(X25519.publicKeyOf(""))
        assertNull(X25519.publicKeyOf("not base64 !!"))
        assertNull(X25519.publicKeyOf(Base64.getEncoder().encodeToString(ByteArray(31))))
        assertFalse(X25519.isPrivateKey(Base64.getEncoder().encodeToString(ByteArray(33))))
        assertNotNull(X25519.publicKeyOf(Base64.getEncoder().encodeToString(ByteArray(32))))
    }
}
