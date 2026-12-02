package com.neko7ina.sevenstation.android

import android.net.Uri

/**
 * Address and token of one Seven Station Core.
 *
 * The QR code carries a complete address (`http://192.168.1.5:8787/?token=...`); scanning
 * and typing both end up here.
 */
data class WebTarget(val baseUrl: String, val token: String) {
    /** Host the WebView is allowed to stay on; the native bridge only trusts this one. */
    val host: String
        get() = runCatching { Uri.parse(baseUrl).host }.getOrNull().orEmpty()

    /** Page address. The Core static page identifies the caller by `?token=`. */
    val pageUrl: String
        get() = baseUrl.trimEnd('/') + "/?token=" + Uri.encode(token)

    companion object {
        const val DEFAULT_PORT = 8787

        /** One complete address from scanning or pasting. */
        fun parse(raw: String): WebTarget? {
            val text = raw.trim()
            if (text.isEmpty()) return null
            val uri = runCatching { Uri.parse(text) }.getOrNull() ?: return null
            if (!isHttp(uri)) return null
            val host = uri.host ?: return null
            if (!isPrivateHost(host)) return null
            val token = uri.getQueryParameter("token")?.trim().orEmpty()
            if (token.isEmpty()) return null
            return WebTarget(originOf(uri, host), token)
        }

        /** Typed by hand: the address may omit the scheme and the port. */
        fun fromParts(address: String, token: String): WebTarget? {
            val raw = address.trim()
            val secret = token.trim()
            if (raw.isEmpty() || secret.isEmpty()) return null

            val withScheme = if (raw.startsWith("http://") || raw.startsWith("https://")) {
                raw
            } else {
                "http://$raw"
            }
            val uri = runCatching { Uri.parse(withScheme) }.getOrNull() ?: return null
            if (!isHttp(uri)) return null
            val host = uri.host ?: return null
            if (!isPrivateHost(host)) return null

            val port = if (uri.port > 0) uri.port else DEFAULT_PORT
            return WebTarget("${uri.scheme}://$host:$port", secret)
        }

        private fun isHttp(uri: Uri): Boolean = uri.scheme == "http" || uri.scheme == "https"

        private fun originOf(uri: Uri, host: String): String {
            val port = if (uri.port > 0) ":${uri.port}" else ""
            return "${uri.scheme}://$host$port"
        }

        /**
         * Only loopback and private addresses are accepted. Plain HTTP is allowed everywhere (the
         * address comes from a QR code and cannot be pre-listed), so the trust boundary lives here:
         * public addresses are never connected to, so the token cannot leak outside.
         */
        fun isPrivateHost(host: String): Boolean {
            if (host.equals("localhost", ignoreCase = true)) return true

            val parts = host.split('.').map { it.toIntOrNull() ?: return false }
            if (parts.size != 4) return false
            if (parts.any { it !in 0..255 }) return false

            return when {
                parts[0] == 127 -> true
                parts[0] == 10 -> true
                parts[0] == 192 && parts[1] == 168 -> true
                parts[0] == 172 && parts[1] in 16..31 -> true
                else -> false
            }
        }
    }
}
