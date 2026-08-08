import java.util.Properties

plugins {
    id("com.android.application")
}

val signingPropertiesFile = rootProject.file("signing.properties")
val signingProperties = Properties().apply {
    if (signingPropertiesFile.exists()) {
        signingPropertiesFile.inputStream().use(::load)
    }
}
val releaseStorePath =
    signingProperties.getProperty("storeFile")?.trim().orEmpty()
val releaseStorePassword =
    signingProperties.getProperty("storePassword").orEmpty()
val releaseKeyAlias =
    signingProperties.getProperty("keyAlias")?.trim().orEmpty()
val releaseKeyPassword =
    signingProperties.getProperty("keyPassword").orEmpty()
val releaseStoreFile =
    releaseStorePath.takeIf(String::isNotEmpty)?.let(rootProject::file)
val releaseSigningConfigured =
    signingPropertiesFile.isFile &&
        releaseStoreFile?.isFile == true &&
        releaseStorePassword.isNotEmpty() &&
        releaseKeyAlias.isNotEmpty() &&
        releaseKeyPassword.isNotEmpty()
val nativeTunnelPocEnabled =
    providers.gradleProperty("nativeTunnelPoc").orNull == "true"
val nativeTunnelReleaseEnabled =
    providers.gradleProperty("nativeTunnelRelease").orNull == "true"
val defaultDebugAppUrl = "http://127.0.0.1:5173/?app=1.4.0-debug"
val nativeCanaryAppUrl = "https://demo.example.invalid/?app=1.4.0-native-canary"
val debugAppUrl = providers.gradleProperty("debugAppUrl").orNull
    ?.trim()
    ?.takeIf(String::isNotEmpty)
    ?: defaultDebugAppUrl

// A real-device tunnel canary needs the same authenticated dashboard as the release app, while
// normal debug work still uses localhost. Refuse arbitrary hosts so a developer build never
// silently transfers the origin-bound native bridge to an unreviewed page.
require(debugAppUrl == defaultDebugAppUrl || debugAppUrl == nativeCanaryAppUrl) {
    "debugAppUrl must be the local development origin or the approved native canary origin"
}

// ML Kit's current bundled OCR pulls Kotlin 1.8 while an older transitive
// AndroidX chain still requests 1.6. Pin all stdlib split artifacts together;
// Kotlin 1.8 intentionally makes the old jdk7/jdk8 bridge artifacts empty.
configurations.configureEach {
    resolutionStrategy.eachDependency {
        if (
            requested.group == "org.jetbrains.kotlin" &&
            requested.name in setOf("kotlin-stdlib", "kotlin-stdlib-jdk7", "kotlin-stdlib-jdk8")
        ) {
            useVersion("1.8.22")
            because("avoid duplicate Kotlin runtime classes in bundled on-device OCR")
        }
    }
}

gradle.taskGraph.whenReady {
    val releasePackagingRequested = allTasks.any { task ->
        task.path == ":app:packageRelease" ||
            task.path == ":app:bundleRelease" ||
            task.path == ":app:assembleRelease"
    }
    if (releasePackagingRequested && !releaseSigningConfigured) {
        throw GradleException(
            "Release packaging requires complete signing.properties values " +
                "and an existing release keystore.",
        )
    }
}

android {
    namespace = "cc.txwd.tianxiawudi"
    compileSdk = 36

    defaultConfig {
        applicationId = "cc.txwd.tianxiawudi"
        minSdk = 26
        targetSdk = 36
        versionCode = 12
        versionName = "1.4.4"

        ndk {
            // The reviewed libXray artifact is intentionally arm64-only.
            abiFilters += "arm64-v8a"
        }

    }

    signingConfigs {
        if (releaseSigningConfigured) {
            create("release") {
                storeFile = releaseStoreFile
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        getByName("debug") {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            buildConfigField(
                "String",
                "APP_URL",
                "\"$debugAppUrl\"",
            )
            buildConfigField(
                "boolean",
                "NATIVE_TUNNEL_POC",
                nativeTunnelPocEnabled.toString(),
            )
        }
        getByName("release") {
            isMinifyEnabled = false
            isShrinkResources = false
            buildConfigField(
                "String",
                "APP_URL",
                "\"https://demo.example.invalid/?app=1.4.4\"",
            )
            // Formal builds are opt-in until this exact signed APK passes the real-device matrix.
            buildConfigField(
                "boolean",
                "NATIVE_TUNNEL_POC",
                nativeTunnelReleaseEnabled.toString(),
            )
            signingConfig = signingConfigs.findByName("release")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    sourceSets.getByName("main").assets.srcDir(rootProject.file("third_party"))
}

dependencies {
    implementation("androidx.core:core:1.13.1")
    implementation("androidx.core:core-splashscreen:1.0.1")
    implementation("androidx.webkit:webkit:1.11.0")
    // Bundled, on-device OCR keeps portal screenshots out of a third-party
    // service and works without Google Play Services or a network download.
    implementation("com.google.mlkit:text-recognition:16.0.1")
    implementation("com.google.mlkit:text-recognition-chinese:16.0.1")
    // Offline QR import remains available before the hosted dashboard can load.
    implementation("com.google.zxing:core:3.5.3")
    implementation(files("libs/libXray-arm64.aar"))
    testImplementation("junit:junit:4.13.2")
}
