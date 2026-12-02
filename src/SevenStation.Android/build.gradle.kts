// AGP 9 bundles Kotlin support; do not apply kotlin-android (applying it errors out).
// The Compose compiler is still a separate Kotlin compiler plugin and must be added explicitly.
plugins {
    id("com.android.application") version "9.1.1" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.2.10" apply false
}
