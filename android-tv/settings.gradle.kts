// Android TV wrapper project (ticket #182, part of spec #180).
//
// This is the only Gradle module today (`app`): a single Activity hosting a
// WebView, with no shared library/feature-module split to justify a second
// module yet. If a later ticket needs e.g. a separate leanback-browse
// module, add it here.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "android-tv"
include(":app")
