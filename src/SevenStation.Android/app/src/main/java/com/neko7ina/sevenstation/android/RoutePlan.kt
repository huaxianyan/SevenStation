package com.neko7ina.sevenstation.android

/**
 * The part of the connection decision that involves no Android APIs, kept separate so it can be
 * tested on the JVM: gathering network facts needs the platform, deciding with them does not.
 */

enum class LinkKind { NONE, CELLULAR, WIFI, ETHERNET, OTHER }

/** Whether something on this device has a path that reaches the Core address. */
enum class Reach {
    UNKNOWN,

    /** Some interface sits in the same /24 as the Core. */
    SAME_SUBNET,

    /** Some interface carries a non-default route covering the Core, e.g. a ZeroTier managed route. */
    SPECIFIC_ROUTE,
}

data class NetSnapshot(
    val link: LinkKind,
    val localIpv4: String?,
    val reach: Reach,
)

enum class Route { OFFLINE, DIRECT, TUNNEL }

data class Decision(
    val route: Route,
    /** How long a direct load may take before it is treated as failed. */
    val watchdogMs: Int,
    /** Goes to the app log, so "why did it use the tunnel" is answerable without guessing. */
    val note: String,
)

const val DIRECT_LAN_MS = 12_000

/** Away from home a direct attempt is a formality; give it enough to fail, not enough to hurt. */
const val DIRECT_SHORT_MS = 5_000

/**
 * Decides between direct and tunnel.
 *
 * A known route wins over the link type: a phone on cellular can still reach home through a
 * ZeroTier or EasyTier network, and that path shows up as a shared subnet or a specific route.
 */
fun decide(snapshot: NetSnapshot, tunnelUsable: Boolean, allowCrossSubnet: Boolean): Decision {
    val base = buildString {
        append(snapshot.link.name.lowercase())
        append(' ')
        append(snapshot.localIpv4 ?: "-")
        append(" reach=")
        append(snapshot.reach.name.lowercase())
    }

    return when {
        snapshot.link == LinkKind.NONE ->
            Decision(Route.OFFLINE, 0, "$base -> offline")

        snapshot.reach != Reach.UNKNOWN ->
            Decision(Route.DIRECT, DIRECT_LAN_MS, "$base -> direct")

        snapshot.link == LinkKind.CELLULAR ->
            if (tunnelUsable) {
                // The timeout still matters: it is the page-load budget after the tunnel is up.
                Decision(Route.TUNNEL, DIRECT_LAN_MS, "$base -> tunnel (cellular)")
            } else {
                // Nothing better to try, and a silent failure here would look like a dead app.
                Decision(Route.DIRECT, DIRECT_SHORT_MS, "$base -> direct (cellular, no tunnel)")
            }

        allowCrossSubnet ->
            Decision(Route.DIRECT, DIRECT_SHORT_MS, "$base -> direct (cross-subnet allowed)")

        tunnelUsable ->
            Decision(Route.TUNNEL, DIRECT_LAN_MS, "$base -> tunnel (foreign wifi)")

        else ->
            Decision(Route.DIRECT, DIRECT_SHORT_MS, "$base -> direct (foreign wifi, no tunnel)")
    }
}
