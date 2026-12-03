package com.neko7ina.sevenstation.android

import org.junit.Assert.assertEquals
import org.junit.Test

class RoutePlanTest {
    private fun snapshot(link: LinkKind, ip: String? = null, reach: Reach = Reach.UNKNOWN) =
        NetSnapshot(link, ip, reach)

    @Test
    fun `no network at all goes offline`() {
        val decision = decide(snapshot(LinkKind.NONE), tunnelUsable = true, allowCrossSubnet = true)
        assertEquals(Route.OFFLINE, decision.route)
    }

    @Test
    fun `home wifi on the same subnet goes direct with the long watchdog`() {
        val decision = decide(
            snapshot(LinkKind.WIFI, "192.168.7.167", Reach.SAME_SUBNET),
            tunnelUsable = true,
            allowCrossSubnet = false,
        )
        assertEquals(Route.DIRECT, decision.route)
        assertEquals(DIRECT_LAN_MS, decision.watchdogMs)
    }

    @Test
    fun `cellular with a tunnel skips the direct attempt`() {
        val decision = decide(snapshot(LinkKind.CELLULAR), tunnelUsable = true, allowCrossSubnet = false)
        assertEquals(Route.TUNNEL, decision.route)
        // The watchdog value is still the page-load budget once the tunnel is up.
        assertEquals(DIRECT_LAN_MS, decision.watchdogMs)
    }

    @Test
    fun `cellular without a tunnel still tries directly`() {
        val decision = decide(snapshot(LinkKind.CELLULAR), tunnelUsable = false, allowCrossSubnet = false)
        assertEquals(Route.DIRECT, decision.route)
        assertEquals(DIRECT_SHORT_MS, decision.watchdogMs)
    }

    @Test
    fun `cellular through a mesh route goes direct even though it is cellular`() {
        // The ZeroTier/EasyTier case: no Wi-Fi, but a route already reaches home.
        val decision = decide(
            snapshot(LinkKind.CELLULAR, "10.144.1.20", Reach.SPECIFIC_ROUTE),
            tunnelUsable = true,
            allowCrossSubnet = false,
        )
        assertEquals(Route.DIRECT, decision.route)
        assertEquals(DIRECT_LAN_MS, decision.watchdogMs)
    }

    @Test
    fun `mesh subnet counts the same as a shared subnet`() {
        val decision = decide(
            snapshot(LinkKind.CELLULAR, "10.144.1.20", Reach.SAME_SUBNET),
            tunnelUsable = true,
            allowCrossSubnet = false,
        )
        assertEquals(Route.DIRECT, decision.route)
    }

    @Test
    fun `foreign wifi with the tunnel goes straight to it`() {
        val decision = decide(
            snapshot(LinkKind.WIFI, "10.0.0.7"),
            tunnelUsable = true,
            allowCrossSubnet = false,
        )
        assertEquals(Route.TUNNEL, decision.route)
    }

    @Test
    fun `foreign wifi with cross-subnet allowed gets a short direct attempt`() {
        val decision = decide(
            snapshot(LinkKind.WIFI, "10.0.0.7"),
            tunnelUsable = true,
            allowCrossSubnet = true,
        )
        assertEquals(Route.DIRECT, decision.route)
        assertEquals(DIRECT_SHORT_MS, decision.watchdogMs)
    }

    @Test
    fun `foreign wifi without a tunnel falls back to a short direct attempt`() {
        val decision = decide(
            snapshot(LinkKind.WIFI, "10.0.0.7"),
            tunnelUsable = false,
            allowCrossSubnet = false,
        )
        assertEquals(Route.DIRECT, decision.route)
        assertEquals(DIRECT_SHORT_MS, decision.watchdogMs)
    }
}
