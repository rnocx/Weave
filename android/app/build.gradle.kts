plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

abstract class PrepareWebAssets : Exec() {
    @get:OutputDirectory
    abstract val outputDirectory: DirectoryProperty
}

val weaveRoot = rootProject.projectDir.parentFile
val releaseVersion = weaveRoot.resolve("VERSION").readText().trim()
require(Regex("\\d+\\.\\d+\\.\\d+").matches(releaseVersion)) { "Invalid VERSION" }
val versionParts = releaseVersion.split('.').map(String::toInt)
require(versionParts.all { it in 0..999 }) { "VERSION components must be in 0..999" }
val releaseTag = providers.environmentVariable("WEAVE_RELEASE_TAG").orNull
require(releaseTag == null || releaseTag == "v$releaseVersion") { "WEAVE_RELEASE_TAG must match VERSION" }

android {
    namespace = "me.interdo.weave"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "me.interdo.weave"
        minSdk = 26
        targetSdk = 36
        versionCode = versionParts[0] * 1_000_000 + versionParts[1] * 1_000 + versionParts[2]
        versionName = releaseVersion
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    buildTypes {
        debug { applicationIdSuffix = ".debug"; versionNameSuffix = "-development" }
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { buildConfig = true }
    sourceSets.named("main") { assets.setSrcDirs(emptyList<String>()) }
}
kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

// Package the same sources as the website and Mac app. Generated copies live
// only in build/, including the native bootstrap and deployment defaults.
androidComponents {
    onVariants { variant ->
        val prepare = tasks.register<PrepareWebAssets>("prepare${variant.name.replaceFirstChar(Char::uppercaseChar)}WebAssets") {
            val displayVersion = if (variant.buildType == "debug") "development" else releaseVersion
            inputs.property("displayVersion", displayVersion)
            inputs.files(weaveRoot.resolve("index.html"), weaveRoot.resolve("weave.css"), weaveRoot.resolve("VERSION"))
            inputs.dir(weaveRoot.resolve("src"))
            inputs.dir("src/main/assets")
            inputs.files(weaveRoot.resolve("tools/build-web.py"), rootProject.file("tools/prepare-assets.py"))
            doFirst {
                commandLine("python3", rootProject.file("tools/prepare-assets.py"),
                    "--output", outputDirectory.get().asFile, "--version", displayVersion)
            }
        }
        variant.sources.assets?.addGeneratedSourceDirectory(prepare, PrepareWebAssets::outputDirectory)
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    androidTestImplementation("com.squareup.okhttp3:okhttp-tls:4.12.0")
}
