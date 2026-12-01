# Toolchain Apple iOS (arm64 / Simulator) - Kotlin Multiplatform + Metal/MoltenVK
set(CMAKE_SYSTEM_NAME iOS)
set(CMAKE_OSX_ARCHITECTURES "arm64")
set(CMAKE_OSX_DEPLOYMENT_TARGET "15.0")
set(CMAKE_XCODE_ATTRIBUTE_ENABLE_BITCODE "NO")

set(KODA_RHI_BACKEND "WebGPU" CACHE STRING "Backend WebGPU (Dawn/Metal) ou MoltenVK para iOS")
set(KODA_SCRIPT_RUNTIME "Kotlin_KMP" CACHE STRING "Runtime Kotlin Multiplatform (iosArm64 / iosSimulatorArm64)")
set(KODA_MOBILE_KMP ON CACHE BOOL "Integracao com projeto Gradle KMP no Android Studio")
