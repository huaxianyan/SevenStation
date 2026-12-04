package com.neko7ina.sevenstation.android

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The hostname ends up inside a TOML string literal, so anything that would break the quoting has
 * to be removed rather than escaped. Blank falls back to the built-in name so existing installs
 * and anyone who leaves the field alone keep working.
 */
class HostnameTest {
    @Test
    fun blankFallsBackToTheDefault() {
        assertEquals("sevenstation-android", EasyTierTunnel.hostnameOf(TunnelConfig()))
        assertEquals("sevenstation-android", EasyTierTunnel.hostnameOf(TunnelConfig(name = "   ")))
    }

    @Test
    fun typedNameIsTrimmed() {
        assertEquals("书房手机", EasyTierTunnel.hostnameOf(TunnelConfig(name = "  书房手机  ")))
    }

    @Test
    fun quotesAndNewlinesAreDropped() {
        assertEquals("ab", EasyTierTunnel.hostnameOf(TunnelConfig(name = "a\"b")))
        assertEquals("ab", EasyTierTunnel.hostnameOf(TunnelConfig(name = "a\nb")))
    }

    @Test
    fun aNameOfOnlyQuotesFallsBack() {
        assertEquals("sevenstation-android", EasyTierTunnel.hostnameOf(TunnelConfig(name = "\"\n")))
    }
}
