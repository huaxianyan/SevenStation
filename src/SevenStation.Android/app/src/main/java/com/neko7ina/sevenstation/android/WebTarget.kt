package com.neko7ina.sevenstation.android

import android.net.Uri

/**
 * 一台 Seven Station Core 的地址与令牌。
 *
 * 二维码里装的就是一条完整地址（`http://192.168.1.5:8787/?token=...`），扫码和手输最后都归到这里。
 */
data class WebTarget(val baseUrl: String, val token: String) {
    /** 页面地址。Core 的静态页靠 `?token=` 认人。 */
    val pageUrl: String
        get() = baseUrl.trimEnd('/') + "/?token=" + Uri.encode(token)

    companion object {
        const val DEFAULT_PORT = 8787

        /** 扫码 / 粘贴得到的一条完整地址。 */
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

        /** 手输：地址可以不带协议、也可以不带端口。 */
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
         * 只认本机与私网地址。明文 HTTP 整体放开了（地址是扫码来的，没法预先列举），
         * 信任边界就落在这里：公网地址一律不连，免得把令牌发到外面去。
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
