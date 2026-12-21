package com.neko7ina.sevenstation.android

import java.math.BigInteger
import java.security.SecureRandom
import java.util.Base64

/**
 * X25519 (RFC 7748) for EasyTier secure mode.
 *
 * EasyTier only fills a missing keypair in its CLI launcher (`process_secure_mode_cfg`); the FFI
 * entry the app calls takes the config as given, so the app generates and persists the pair.
 */
object X25519 {
    private val P = BigInteger.ONE.shiftLeft(255).subtract(BigInteger.valueOf(19))
    private val P_MINUS_2 = P.subtract(BigInteger.valueOf(2))
    private val A24 = BigInteger.valueOf(121665)
    private val BASE_POINT = littleEndian(BigInteger.valueOf(9))

    fun generate(): Pair<String, String> {
        val raw = ByteArray(32)
        SecureRandom().nextBytes(raw)
        val privateKey = Base64.getEncoder().encodeToString(raw)
        val publicKey = publicKeyOf(privateKey)!!
        return privateKey to publicKey
    }

    /** Base64 standard private key → base64 public key; null when not 32 decoded bytes. */
    fun publicKeyOf(privateKeyBase64: String): String? {
        val k = decode(privateKeyBase64) ?: return null
        return Base64.getEncoder().encodeToString(scalarMult(k, BASE_POINT))
    }

    fun isPrivateKey(privateKeyBase64: String): Boolean = decode(privateKeyBase64) != null

    internal fun scalarMult(k: ByteArray, u: ByteArray): ByteArray {
        val scalar = clamp(k)
        val x1 = fromLittleEndian(u)
        var x2 = BigInteger.ONE
        var z2 = BigInteger.ZERO
        var x3 = x1
        var z3 = BigInteger.ONE
        var swap = 0

        for (t in 254 downTo 0) {
            val kt = (scalar[t / 8].toInt() shr (t and 7)) and 1
            swap = swap xor kt
            if (swap == 1) {
                val tx = x2; x2 = x3; x3 = tx
                val tz = z2; z2 = z3; z3 = tz
            }
            swap = kt

            val a = x2.add(z2).mod(P)
            val aa = a.multiply(a).mod(P)
            val b = x2.subtract(z2).mod(P)
            val bb = b.multiply(b).mod(P)
            val e = aa.subtract(bb).mod(P)
            val c = x3.add(z3).mod(P)
            val d = x3.subtract(z3).mod(P)
            val da = d.multiply(a).mod(P)
            val cb = c.multiply(b).mod(P)
            x3 = da.add(cb).pow(2).mod(P)
            z3 = x1.multiply(da.subtract(cb).pow(2)).mod(P)
            x2 = aa.multiply(bb).mod(P)
            z2 = e.multiply(aa.add(A24.multiply(e))).mod(P)
        }
        if (swap == 1) {
            val tx = x2; x2 = x3; x3 = tx
            val tz = z2; z2 = z3; z3 = tz
        }
        return littleEndian(x2.multiply(z2.modPow(P_MINUS_2, P)).mod(P))
    }

    private fun clamp(k: ByteArray): ByteArray {
        val out = k.copyOf()
        out[0] = (out[0].toInt() and 248).toByte()
        out[31] = ((out[31].toInt() and 127) or 64).toByte()
        return out
    }

    private fun decode(value: String): ByteArray? = runCatching {
        Base64.getDecoder().decode(value.trim())
    }.getOrNull()?.takeIf { it.size == 32 }

    private fun fromLittleEndian(bytes: ByteArray): BigInteger =
        BigInteger(1, bytes.reversedArray())

    private fun littleEndian(value: BigInteger): ByteArray {
        val little = value.mod(P).toByteArray().reversed()
        val out = ByteArray(32)
        for (i in 0 until minOf(32, little.size)) out[i] = little[i]
        return out
    }
}
