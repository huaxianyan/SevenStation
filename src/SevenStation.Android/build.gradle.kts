// AGP 9 自带 Kotlin 支持，不再 apply kotlin-android（apply 了反而报错）。
// Compose 编译器仍是独立的 Kotlin 编译器插件，必须显式加。
plugins {
    id("com.android.application") version "9.1.1" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.2.10" apply false
}
