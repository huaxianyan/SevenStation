import java.util.Properties

// Kept next to the version in Seven Station Core's csproj; the build scripts compare the two.
val androidVersion = "0.5.35.2"

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Release signing material lives outside the repository, next to the other Android credentials:
// ~/.android/signing/SevenStation/. Without it a release build is simply unsigned instead of
// failing, so a fresh machine can still compile.
val keystorePropertiesFile = File(
    System.getProperty("user.home"),
    ".android/signing/SevenStation/keystore.properties",
)
val keystoreProperties = Properties().apply {
    if (keystorePropertiesFile.exists()) {
        keystorePropertiesFile.inputStream().use { load(it) }
    }
}

android {
    namespace = "com.neko7ina.sevenstation.android"

    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "com.neko7ina.sevenstation.android"
        minSdk { version = release(26) }
        targetSdk { version = release(37) }
        // Derived from versionName so the two can never drift apart. Official x.y.z builds use
        // the patch slot itself; dev x.y.z.N builds use its 01..99 range, so each iteration
        // installs over the previous one and the next official version still upgrades them.
        versionName = androidVersion
        versionCode = run {
            val parts = androidVersion.split(".")
            val (major, minor, patch) = parts.take(3).map { it.toInt() }
            val base = major * 1_000_000 + minor * 10_000 + patch * 100
            if (parts.size == 3) {
                base
            } else {
                val iteration = parts[3].toInt()
                require(iteration in 1..99) { "版本第四段要在 1..99：$androidVersion" }
                base + iteration
            }
        }

        // easyTier ships arm64 only; a 32-bit device would fail in System.loadLibrary instead of
        // degrading, so the other ABIs are cut rather than packaged half-working.
        ndk {
            abiFilters += "arm64-v8a"
        }
    }

    signingConfigs {
        if (keystorePropertiesFile.exists()) {
            create("release") {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildFeatures {
        compose = true
    }

    buildTypes {
        debug {
            // Same key as release, so a debug build can be installed over a release one and back
            // without wiping the pairing data (different keys force an uninstall).
            if (keystorePropertiesFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        release {
            isMinifyEnabled = false
            if (keystorePropertiesFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2026.11.01")
    implementation(composeBom)

    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.0")

    val camera = "1.4.2"
    implementation("androidx.camera:camera-core:$camera")
    implementation("androidx.camera:camera-camera2:$camera")
    implementation("androidx.camera:camera-lifecycle:$camera")
    implementation("androidx.camera:camera-view:$camera")
    implementation("com.google.zxing:core:3.5.3")

    debugImplementation("androidx.compose.ui:ui-tooling")

    // The routing decision is plain Kotlin on purpose, so it can be checked without a device.
    testImplementation("junit:junit:4.13.2")
}
