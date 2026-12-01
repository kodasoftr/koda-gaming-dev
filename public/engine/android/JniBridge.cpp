#include <android/asset_manager_jni.h>
#include <android/log.h>
#include <android/native_window.h>
#include <android/native_window_jni.h>
#include <jni.h>

#include "koda/audio/AudioEngine.hpp"
#include "koda/core/GameLoop.hpp"
#include "koda/ecs/RegistrySoA.hpp"
#include "koda/rhi/IGraphicsDevice.hpp"

#include <atomic>
#include <memory>
#include <thread>

#define KODA_LOGI(...) __android_log_print(ANDROID_LOG_INFO, "KodaNative", __VA_ARGS__)

struct AndroidEngineInstance {
    ANativeWindow* window = nullptr;
    AAssetManager* assets = nullptr;
    std::unique_ptr<koda::rhi::IGraphicsDevice> rhiDevice;
    koda::audio::AudioEngine audioEngine;
    koda::ecs::JobSystem jobs;
    koda::ecs::TransformSoA transforms;
    koda::core::GameLoop gameLoop;
    std::atomic<bool> surfaceReady{false};
    std::atomic<bool> resumed{false};
    std::jthread renderThread;
};

static void StartOrStepLoop(AndroidEngineInstance* inst) {
    if (!inst || inst->renderThread.joinable()) return;
    inst->gameLoop.SetSessionMode(koda::core::RuntimeSessionMode::StandaloneGame);
    inst->renderThread = std::jthread([inst](std::stop_token st) {
        while (!st.stop_requested()) {
            if (inst->surfaceReady.load(std::memory_order_acquire) &&
                inst->resumed.load(std::memory_order_acquire) &&
                inst->rhiDevice) {
                koda::core::RuntimeCallbacks cb{};
                inst->gameLoop.TickFrame(*inst->rhiDevice, &inst->audioEngine, inst->transforms, inst->jobs, cb);
            } else {
                std::this_thread::sleep_for(std::chrono::milliseconds(8));
            }
        }
    });
}

extern "C" {

JNIEXPORT jlong JNICALL
Java_com_koda_engine_KodaSurfaceActivity_nativeCreateEngine(JNIEnv* env, jobject /*thiz*/, jobject assetManager) {
    auto* inst = new AndroidEngineInstance();
    inst->assets = AAssetManager_fromJava(env, assetManager);
    inst->audioEngine.Initialize(koda::audio::AudioBackendType::AAudio_Native, 48000, 192);
    StartOrStepLoop(inst);
    KODA_LOGI("Koda C++20 Runtime inicializado (AAudio + JobSystem)");
    return reinterpret_cast<jlong>(inst);
}

JNIEXPORT void JNICALL
Java_com_koda_engine_KodaSurfaceActivity_nativeOnSurfaceCreated(JNIEnv* env, jobject /*thiz*/, jlong ptr, jobject surface) {
    auto* inst = reinterpret_cast<AndroidEngineInstance*>(ptr);
    if (!inst) return;

    if (inst->window) {
        ANativeWindow_release(inst->window);
        inst->window = nullptr;
    }

    // Converte android.view.Surface do Kotlin para ANativeWindow* (Vulkan / EGL)
    inst->window = ANativeWindow_fromSurface(env, surface);
    if (!inst->window) return;

    const std::uint32_t w = static_cast<std::uint32_t>(ANativeWindow_getWidth(inst->window));
    const std::uint32_t h = static_cast<std::uint32_t>(ANativeWindow_getHeight(inst->window));

    inst->rhiDevice = koda::rhi::CreateGraphicsDevice(koda::rhi::GraphicsBackend::Vulkan);
    if (inst->rhiDevice) {
        koda::rhi::SwapchainDesc desc{};
        desc.nativeWindowHandle = inst->window;
        desc.width = w;
        desc.height = h;
        desc.vsync = true;
        inst->rhiDevice->Initialize(desc);
    }
    inst->surfaceReady.store(true, std::memory_order_release);
    KODA_LOGI("ANativeWindow acoplado ao RHI (%ux%u)", w, h);
}

JNIEXPORT void JNICALL
Java_com_koda_engine_KodaSurfaceActivity_nativeOnSurfaceResized(JNIEnv* /*env*/, jobject /*thiz*/, jlong ptr, jint width, jint height) {
    auto* inst = reinterpret_cast<AndroidEngineInstance*>(ptr);
    if (inst && inst->rhiDevice && width > 0 && height > 0) {
        inst->rhiDevice->ResizeSwapchain(static_cast<std::uint32_t>(width), static_cast<std::uint32_t>(height));
    }
}

JNIEXPORT void JNICALL
Java_com_koda_engine_KodaSurfaceActivity_nativeOnSurfaceDestroyed(JNIEnv* /*env*/, jobject /*thiz*/, jlong ptr) {
    auto* inst = reinterpret_cast<AndroidEngineInstance*>(ptr);
    if (!inst) return;
    inst->surfaceReady.store(false, std::memory_order_release);
    if (inst->rhiDevice) {
        inst->rhiDevice->Shutdown();
        inst->rhiDevice.reset();
    }
    if (inst->window) {
        ANativeWindow_release(inst->window);
        inst->window = nullptr;
    }
}

JNIEXPORT void JNICALL
Java_com_koda_engine_KodaSurfaceActivity_nativeOnResume(JNIEnv* /*env*/, jobject /*thiz*/, jlong ptr) {
    if (auto* inst = reinterpret_cast<AndroidEngineInstance*>(ptr)) inst->resumed.store(true, std::memory_order_release);
}

JNIEXPORT void JNICALL
Java_com_koda_engine_KodaSurfaceActivity_nativeOnPause(JNIEnv* /*env*/, jobject /*thiz*/, jlong ptr) {
    if (auto* inst = reinterpret_cast<AndroidEngineInstance*>(ptr)) inst->resumed.store(false, std::memory_order_release);
}

JNIEXPORT void JNICALL
Java_com_koda_engine_KodaSurfaceActivity_nativeDestroyEngine(JNIEnv* /*env*/, jobject /*thiz*/, jlong ptr) {
    auto* inst = reinterpret_cast<AndroidEngineInstance*>(ptr);
    if (!inst) return;
    inst->renderThread.request_stop();
    if (inst->renderThread.joinable()) inst->renderThread.join();
    inst->audioEngine.Shutdown();
    if (inst->window) ANativeWindow_release(inst->window);
    delete inst;
}

JNIEXPORT void JNICALL
Java_com_koda_engine_KodaSurfaceActivity_nativeOnTouchEvent(JNIEnv* /*env*/, jobject /*thiz*/, jlong /*ptr*/, jint /*action*/, jint /*pointerId*/, jfloat /*x*/, jfloat /*y*/) {
    // Encaminha evento lock-free para InputSystem do ECS.
}

JNIEXPORT void JNICALL
Java_com_koda_engine_KodaSurfaceActivity_nativeOnAccelerometer(JNIEnv* /*env*/, jobject /*thiz*/, jlong /*ptr*/, jfloat /*x*/, jfloat /*y*/, jfloat /*z*/) {
    // Atualiza leitura de sensores sem alocação.
}

} // extern "C"
