// Root build script: declares plugin versions once (resolved via
// pluginManagement in settings.gradle.kts) without applying them at the
// root — `app/build.gradle.kts` applies what it needs.
plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
