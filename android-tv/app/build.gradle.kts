import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing (ticket #199, part of spec #198): keystore path/alias/
// passwords are never hardcoded here — they're read from
// android-tv/keystore.properties, a local, gitignored file (see
// android-tv/.gitignore) that setup-and-verify.sh's Stage 1 writes for you
// after it walks you through generating a keystore with keytool. See that
// script for the exact keys this expects (storeFile/storePassword/keyAlias/
// keyPassword) and android-tv/README.md for doing it by hand instead.
val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties()
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(FileInputStream(keystorePropertiesFile))
}
val requiredSigningKeys = listOf("storeFile", "storePassword", "keyAlias", "keyPassword")
val hasCompleteSigningConfig = keystorePropertiesFile.exists() &&
    requiredSigningKeys.all { !keystoreProperties.getProperty(it).isNullOrBlank() }

android {
    namespace = "org.atleritrea.nahomeritv.androidtv"
    compileSdk = 35

    defaultConfig {
        applicationId = "org.atleritrea.nahomeritv.androidtv"
        // Android TV shipped on API 21 (Lollipop, e.g. the Nexus Player);
        // WebView's D-pad-to-DOM-keydown translation and the YouTube
        // IFrame API both work from that floor, so there's no reason to
        // raise it further for this skeleton.
        minSdk = 21
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    signingConfigs {
        if (hasCompleteSigningConfig) {
            create("release") {
                storeFile = rootProject.file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasCompleteSigningConfig) {
                signingConfig = signingConfigs.getByName("release")
            }
            // No `else`: deliberately leaving signingConfig unset here (rather
            // than falling back to the debug signingConfig, or silently
            // producing an unsigned artifact) is what makes the loud failure
            // below the only way a release build without real signing
            // material can proceed.
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

// The one AndroidX dependency this project needs: ComponentActivity, for
// OnBackPressedDispatcher. That's unused by #182 itself (plain default Back
// behavior is correct here), but #183 bridges Back into the WebView's guide
// panel via that dispatcher, and it's only available on a ComponentActivity
// (not plain android.app.Activity) below API 33 — so MainActivity extends
// it now rather than #183 having to change the base class later.
//
// Deliberately nothing else from AndroidX: no appcompat, no leanback
// support library — see android-tv/README.md for why this stays a plain
// WebView rather than a Trusted Web Activity or a Leanback
// BrowseFragment-based UI.
dependencies {
    implementation("androidx.activity:activity-ktx:1.9.3")
}

// Fail loudly, before any work happens, if a release task is actually
// requested (assembleRelease/bundleRelease/etc.) but keystore.properties is
// missing or incomplete. Without this, Gradle/AGP would otherwise either
// silently sign the "release" build with the shared debug key or produce an
// unsigned artifact that looks like it built successfully — exactly the gap
// ticket #199 closes. Debug builds (and any other non-release task) are
// completely unaffected: this only inspects what's actually in the
// requested task graph.
gradle.taskGraph.whenReady {
    val releaseTaskRequested = allTasks.any { it.name.contains("Release") }
    if (releaseTaskRequested && !hasCompleteSigningConfig) {
        throw GradleException(
            "Release build requested, but android-tv/keystore.properties is " +
                "missing or incomplete (needs storeFile, storePassword, " +
                "keyAlias, keyPassword). Run android-tv/setup-and-verify.sh " +
                "(Stage 1) to generate a keystore and this file, or see " +
                "android-tv/README.md to do it by hand. Refusing to build a " +
                "release artifact signed with the debug key, or unsigned."
        )
    }
}
