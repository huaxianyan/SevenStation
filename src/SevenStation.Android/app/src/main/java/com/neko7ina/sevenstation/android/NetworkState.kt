package com.neko7ina.sevenstation.android

import android.content.Context
import android.net.ConnectivityManager
import android.net.IpPrefix
import android.net.LinkProperties
import android.net.NetworkCapabilities
import java.net.Inet4Address
import java.net.InetAddress

/**
 * Reads what this phone can actually reach right now. [decide] turns the result into a route.
 *
 * The active network alone is not enough. With a proxy VPN such as FlClash the active network is
 * tun0 (172.19.x.x) while the real Wi-Fi link sits on a separate network carrying 192.168.x.x, so
 * reading the active network's addresses would always misjudge the subnet. Every network is walked
 * instead, and the VPN layer is only used to answer "is a tunnel in the way".
 */
object NetworkState {
    fun snapshot(context: Context, coreHost: String): NetSnapshot {
        val manager = context.getSystemService(ConnectivityManager::class.java)
            ?: return NetSnapshot(LinkKind.OTHER, null, Reach.UNKNOWN)

        val described = manager.allNetworks.mapNotNull { network ->
            val capabilities = manager.getNetworkCapabilities(network) ?: return@mapNotNull null
            Triple(network, capabilities, manager.getLinkProperties(network))
        }

        // The VPN carries the underlying transport type too (FlClash reports WIFI|VPN), but its
        // addresses belong to tun0. Only non-VPN networks describe the physical link.
        val physical = described.filter { !it.second.hasTransport(NetworkCapabilities.TRANSPORT_VPN) }
        fun pick(transport: Int) = physical.firstOrNull { it.second.hasTransport(transport) }

        val wifi = pick(NetworkCapabilities.TRANSPORT_WIFI)
        val ethernet = pick(NetworkCapabilities.TRANSPORT_ETHERNET)
        val cellular = pick(NetworkCapabilities.TRANSPORT_CELLULAR)
        val wired = wifi ?: ethernet

        val link = when {
            wifi != null -> LinkKind.WIFI
            ethernet != null -> LinkKind.ETHERNET
            cellular != null -> LinkKind.CELLULAR
            described.isNotEmpty() -> LinkKind.OTHER
            else -> LinkKind.NONE
        }
        val localIpv4 = wired?.third?.let(::firstIpv4)

        return NetSnapshot(link, localIpv4, reach(described, coreHost))
    }

    private fun reach(
        described: List<Triple<android.net.Network, NetworkCapabilities, LinkProperties?>>,
        coreHost: String,
    ): Reach {
        val core = parseIpv4(coreHost) ?: return Reach.UNKNOWN

        var sharedSubnet = false
        var specificRoute = false
        for ((_, _, properties) in described) {
            if (properties == null) continue
            for (link in properties.linkAddresses) {
                val address = link.address as? Inet4Address ?: continue
                if (samePrefix(address.address, core.address, 24)) sharedSubnet = true
            }
            for (route in properties.routes) {
                // A default route covers everything and would make every network look reachable.
                val prefix = route.destination ?: continue
                if (prefix.prefixLength in 1..32 && covers(prefix, core)) specificRoute = true
            }
        }

        return when {
            sharedSubnet -> Reach.SAME_SUBNET
            specificRoute -> Reach.SPECIFIC_ROUTE
            else -> Reach.UNKNOWN
        }
    }

    private fun firstIpv4(properties: LinkProperties): String? =
        properties.linkAddresses
            .mapNotNull { it.address as? Inet4Address }
            .firstOrNull { !it.isLoopbackAddress }
            ?.hostAddress

    private fun parseIpv4(text: String): Inet4Address? =
        runCatching { InetAddress.getByName(text) }.getOrNull() as? Inet4Address

    private fun covers(prefix: IpPrefix, address: Inet4Address): Boolean {
        val network = prefix.address as? Inet4Address ?: return false
        return samePrefix(network.address, address.address, prefix.prefixLength)
    }

    /** Compares the first [bits] bits of two addresses. */
    private fun samePrefix(a: ByteArray, b: ByteArray, bits: Int): Boolean {
        if (a.size != b.size || bits < 0 || bits > a.size * 8) return false
        val full = bits / 8
        for (index in 0 until full) {
            if (a[index] != b[index]) return false
        }
        val remainder = bits % 8
        if (remainder == 0) return true
        val mask = (0xFF shl (8 - remainder)) and 0xFF
        return (a[full].toInt() and mask) == (b[full].toInt() and mask)
    }
}
