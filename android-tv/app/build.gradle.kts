plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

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

    buildTypes {
        release {
            isMinifyEnabled = false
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
