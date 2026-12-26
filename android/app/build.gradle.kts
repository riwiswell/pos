plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val androidBuildNumber = (System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull() ?: 2).coerceAtLeast(2)
val releaseStoreFile = System.getenv("POS_ANDROID_KEYSTORE_PATH")
val releaseStorePassword = System.getenv("POS_ANDROID_KEYSTORE_PASSWORD")
val releaseKeyAlias = System.getenv("POS_ANDROID_KEY_ALIAS")
val releaseKeyPassword = System.getenv("POS_ANDROID_KEY_PASSWORD")
val hasReleaseSigning = listOf(
    releaseStoreFile,
    releaseStorePassword,
    releaseKeyAlias,
    releaseKeyPassword
).all { !it.isNullOrBlank() }

android {
    namespace = "com.riwiswell.personalos"
    compileSdk = 36

    flavorDimensions += "distribution"
    productFlavors {
        create("direct") {
            dimension = "distribution"
        }
        create("play") {
            dimension = "distribution"
        }
    }

    buildFeatures {
        buildConfig = true
    }

    defaultConfig {
        applicationId = "com.riwiswell.personalos"
        minSdk = 26
        targetSdk = 35
        versionCode = androidBuildNumber
        versionName = "1.0.$androidBuildNumber"
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(requireNotNull(releaseStoreFile))
                storePassword = requireNotNull(releaseStorePassword)
                keyAlias = requireNotNull(releaseKeyAlias)
                keyPassword = requireNotNull(releaseKeyPassword)
                storeType = "JKS"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinCompile>().configureEach {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.1")
    implementation("androidx.health.connect:connect-client:1.1.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("androidx.core:core:1.15.0")
}
