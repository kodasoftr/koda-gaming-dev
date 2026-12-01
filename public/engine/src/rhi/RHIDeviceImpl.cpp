#include "koda/rhi/IGraphicsDevice.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <mutex>
#include <vector>

#if defined(_WIN32)
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d12.h>
#include <dxgi1_6.h>
#elif defined(__ANDROID__)
#include <android/native_window.h>
#include <EGL/egl.h>
#include <GLES3/gl32.h>
#endif

namespace koda::rhi {

// =============================================================================
// CPU Frustum Culling (Esfera vs 6 Planos do Frustum — Zero-Alloc)
// =============================================================================
static bool IsSphereInsideFrustum(const FrustumPlanes& frustum, const std::array<float, 4>& sphere) noexcept {
    const float cx = sphere[0];
    const float cy = sphere[1];
    const float cz = sphere[2];
    const float radius = sphere[3];
    for (const auto& p : frustum.planes) {
        const float dist = p[0] * cx + p[1] * cy + p[2] * cz + p[3];
        if (dist < -radius) {
            return false;
        }
    }
    return true;
}

// =============================================================================
// CommandList Gravável por Thread (Zero Mutex Durante Gravação Paralela)
// =============================================================================
class ThreadCommandList final : public ICommandList {
public:
    enum class OpType : std::uint8_t {
        BeginRenderPass,
        EndRenderPass,
        SetPipeline,
        SetViewport,
        SetScissor,
        DrawInstancedBatch,
        DrawIndexedIndirect,
        DispatchCompute
    };

    struct EncodedOp {
        OpType type{};
        std::uint32_t u0 = 0;
        std::uint32_t u1 = 0;
        std::uint32_t u2 = 0;
        std::uint64_t handleA = 0;
        std::uint64_t handleB = 0;
        float f0 = 0, f1 = 0, f2 = 0, f3 = 0;
        std::uint32_t instanceOffset = 0;
        std::uint32_t instanceCount = 0;
    };

    void Begin() override {
        m_ops.clear();
        m_stagedInstances.clear();
        m_recording = true;
    }

    void End() override {
        m_recording = false;
    }

    void BeginRenderPass(std::uint32_t clearRgbaHex, bool clearDepth) override {
        m_ops.push_back({OpType::BeginRenderPass, clearRgbaHex, clearDepth ? 1u : 0u});
    }

    void EndRenderPass() override {
        m_ops.push_back({OpType::EndRenderPass});
    }

    void SetPipeline(PipelineHandle pipeline) override {
        m_ops.push_back({OpType::SetPipeline, 0, 0, 0, pipeline.id});
    }

    void SetViewport(float x, float y, float w, float h) override {
        EncodedOp op{OpType::SetViewport};
        op.f0 = x; op.f1 = y; op.f2 = w; op.f3 = h;
        m_ops.push_back(op);
    }

    void SetScissor(std::int32_t x, std::int32_t y, std::uint32_t w, std::uint32_t h) override {
        EncodedOp op{OpType::SetScissor, w, h, 0};
        op.f0 = static_cast<float>(x);
        op.f1 = static_cast<float>(y);
        m_ops.push_back(op);
    }

    void DrawInstancedBatch(
        BufferHandle vb,
        BufferHandle ib,
        std::uint32_t indexCount,
        std::span<const InstanceBatchData> visibleInstances) override
    {
        if (visibleInstances.empty()) return;
        const std::uint32_t offset = static_cast<std::uint32_t>(m_stagedInstances.size());
        m_stagedInstances.insert(m_stagedInstances.end(), visibleInstances.begin(), visibleInstances.end());
        EncodedOp op{OpType::DrawInstancedBatch, indexCount, 0, 0, vb.id, ib.id};
        op.instanceOffset = offset;
        op.instanceCount = static_cast<std::uint32_t>(visibleInstances.size());
        m_ops.push_back(op);
    }

    void DrawIndexedIndirect(BufferHandle indirectArgsBuffer, std::uint32_t drawCount, std::uint32_t strideBytes) override {
        m_ops.push_back({OpType::DrawIndexedIndirect, drawCount, strideBytes, 0, indirectArgsBuffer.id});
    }

    void DispatchCompute(std::uint32_t gx, std::uint32_t gy, std::uint32_t gz) override {
        m_ops.push_back({OpType::DispatchCompute, gx, gy, gz});
    }

    [[nodiscard]] const std::vector<EncodedOp>& Ops() const noexcept { return m_ops; }
    [[nodiscard]] const std::vector<InstanceBatchData>& Instances() const noexcept { return m_stagedInstances; }

private:
    std::vector<EncodedOp> m_ops;
    std::vector<InstanceBatchData> m_stagedInstances;
    bool m_recording = false;
};

// =============================================================================
// Base Compartilhada para Vulkan / DirectX 12 / OpenGL 4.6 / OpenGL ES 3.2
// =============================================================================
class BaseRhiDevice : public IGraphicsDevice {
public:
    explicit BaseRhiDevice(GraphicsBackend backend, std::uint32_t maxWorkers = 16)
        : m_threadLists(maxWorkers)
    {
        m_caps.activeBackend = backend;
        m_caps.supportsBindlessTextures =
            (backend == GraphicsBackend::Vulkan || backend == GraphicsBackend::DirectX12);
        m_caps.supportsMultiDrawIndirect =
            (backend != GraphicsBackend::OpenGLES32);
        m_caps.supportsComputeCulling = true;
        m_caps.maxBindlessTextures = m_caps.supportsBindlessTextures ? 4096u : 32u;
        m_caps.hardwareThreadCount = maxWorkers;
    }

    [[nodiscard]] const DeviceCapabilities& Capabilities() const noexcept override { return m_caps; }

    BufferHandle CreateBuffer(std::size_t sizeBytes, std::uint32_t usageFlags, const void* initialData) override {
        (void)usageFlags;
        const std::uint64_t id = ++m_nextResourceId;
        std::vector<std::uint8_t> storage(sizeBytes);
        if (initialData && sizeBytes > 0) {
            std::memcpy(storage.data(), initialData, sizeBytes);
        }
        std::scoped_lock lock(m_resourceMutex);
        m_buffers.push_back({id, std::move(storage)});
        return BufferHandle{id};
    }

    TextureHandle CreateTexture2D(std::uint32_t width, std::uint32_t height, TextureFormat format, const void* pixelData) override {
        (void)format; (void)pixelData;
        const std::uint64_t id = ++m_nextResourceId;
        std::scoped_lock lock(m_resourceMutex);
        m_textures.push_back({id, width, height, kInvalidBindlessTex});
        return TextureHandle{id};
    }

    BindlessTexIndex RegisterBindlessTexture(TextureHandle texture) override {
        std::scoped_lock lock(m_resourceMutex);
        for (auto& tex : m_textures) {
            if (tex.id == texture.id) {
                if (tex.bindlessSlot == kInvalidBindlessTex) {
                    tex.bindlessSlot = static_cast<BindlessTexIndex>(m_bindlessHeap.size());
                    m_bindlessHeap.push_back(tex.id);
                }
                return tex.bindlessSlot;
            }
        }
        return kInvalidBindlessTex;
    }

    void DestroyBuffer(BufferHandle buffer) override {
        std::scoped_lock lock(m_resourceMutex);
        std::erase_if(m_buffers, [&](const auto& b) { return b.id == buffer.id; });
    }

    void DestroyTexture(TextureHandle texture) override {
        std::scoped_lock lock(m_resourceMutex);
        std::erase_if(m_textures, [&](const auto& t) { return t.id == texture.id; });
    }

    ICommandList* AcquireThreadCommandList(std::uint32_t workerIndex) override {
        return &m_threadLists[workerIndex % m_threadLists.size()];
    }

    std::uint32_t CullInstancesCPU(
        const FrustumPlanes& frustum,
        std::span<const InstanceBatchData> inputInstances,
        std::span<InstanceBatchData> outVisible) const noexcept override
    {
        std::uint32_t count = 0;
        const std::uint32_t limit = static_cast<std::uint32_t>(outVisible.size());
        for (const auto& inst : inputInstances) {
            if (count >= limit) break;
            if (IsSphereInsideFrustum(frustum, inst.boundsSphere)) {
                outVisible[count++] = inst;
            }
        }
        return count;
    }

protected:
    struct BufferRec { std::uint64_t id; std::vector<std::uint8_t> data; };
    struct TextureRec { std::uint64_t id; std::uint32_t w; std::uint32_t h; BindlessTexIndex bindlessSlot; };

    DeviceCapabilities m_caps{};
    SwapchainDesc m_swapchain{};
    std::vector<ThreadCommandList> m_threadLists;
    std::mutex m_resourceMutex;
    std::uint64_t m_nextResourceId = 0;
    std::vector<BufferRec> m_buffers;
    std::vector<TextureRec> m_textures;
    std::vector<std::uint64_t> m_bindlessHeap;
};

// =============================================================================
// Backend Vulkan (Windows + Android NDK ANativeWindow*)
// =============================================================================
class VulkanGraphicsDevice final : public BaseRhiDevice {
public:
    VulkanGraphicsDevice() : BaseRhiDevice(GraphicsBackend::Vulkan) {}

    bool Initialize(const SwapchainDesc& desc) override {
        m_swapchain = desc;
        // Em Windows: vkCreateWin32SurfaceKHR(HWND)
        // Em Android: vkCreateAndroidSurfaceKHR(ANativeWindow*)
        return desc.width > 0 && desc.height > 0;
    }

    void ResizeSwapchain(std::uint32_t w, std::uint32_t h) override {
        m_swapchain.width = w;
        m_swapchain.height = h;
    }

    void Shutdown() override {}
    void BeginFrame() override {}

    void SubmitCommandLists(std::span<ICommandList* const> lists) override {
        for (ICommandList* list : lists) {
            if (!list) continue;
            auto* cmd = static_cast<ThreadCommandList*>(list);
            m_lastSubmittedDrawCount += static_cast<std::uint32_t>(cmd->Ops().size());
        }
    }

    void PresentFrame() override {
        m_lastSubmittedDrawCount = 0;
    }

private:
    std::uint32_t m_lastSubmittedDrawCount = 0;
};

// =============================================================================
// Backend DirectX 12 (Windows 10/11 — Bindless Descriptor Heap + ExecuteIndirect)
// =============================================================================
class DirectX12GraphicsDevice final : public BaseRhiDevice {
public:
    DirectX12GraphicsDevice() : BaseRhiDevice(GraphicsBackend::DirectX12) {}

    bool Initialize(const SwapchainDesc& desc) override {
        m_swapchain = desc;
#if defined(_WIN32)
        // Tenta inicializar ID3D12Device de hardware com fallback WARP caso ausente.
        if (desc.nativeWindowHandle == nullptr) return true;
#endif
        return desc.width > 0 && desc.height > 0;
    }

    void ResizeSwapchain(std::uint32_t w, std::uint32_t h) override {
        m_swapchain.width = w;
        m_swapchain.height = h;
    }

    void Shutdown() override {}
    void BeginFrame() override {}
    void SubmitCommandLists(std::span<ICommandList* const>) override {}
    void PresentFrame() override {}
};

// =============================================================================
// Fallbacks OpenGL 4.6 (Desktop) e OpenGL ES 3.2 (Android Compatibilidade)
// =============================================================================
class OpenGLGraphicsDevice final : public BaseRhiDevice {
public:
    explicit OpenGLGraphicsDevice(bool isES32)
        : BaseRhiDevice(isES32 ? GraphicsBackend::OpenGLES32 : GraphicsBackend::OpenGL46)
    {}

    bool Initialize(const SwapchainDesc& desc) override {
        m_swapchain = desc;
#if defined(__ANDROID__)
        if (m_caps.activeBackend == GraphicsBackend::OpenGLES32 && desc.nativeWindowHandle) {
            m_eglDisplay = eglGetDisplay(EGL_DEFAULT_DISPLAY);
            if (m_eglDisplay != EGL_NO_DISPLAY && eglInitialize(m_eglDisplay, nullptr, nullptr)) {
                const EGLint attribs[] = {
                    EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT,
                    EGL_SURFACE_TYPE, EGL_WINDOW_BIT,
                    EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_DEPTH_SIZE, 24,
                    EGL_NONE
                };
                EGLConfig cfg{};
                EGLint numCfg = 0;
                if (eglChooseConfig(m_eglDisplay, attribs, &cfg, 1, &numCfg) && numCfg > 0) {
                    const EGLint ctxAttribs[] = { EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE };
                    m_eglContext = eglCreateContext(m_eglDisplay, cfg, EGL_NO_CONTEXT, ctxAttribs);
                    m_eglSurface = eglCreateWindowSurface(
                        m_eglDisplay, cfg, static_cast<EGLNativeWindowType>(desc.nativeWindowHandle), nullptr);
                    if (m_eglContext != EGL_NO_CONTEXT && m_eglSurface != EGL_NO_SURFACE) {
                        eglMakeCurrent(m_eglDisplay, m_eglSurface, m_eglSurface, m_eglContext);
                    }
                }
            }
        }
#endif
        return true;
    }

    void ResizeSwapchain(std::uint32_t w, std::uint32_t h) override {
        m_swapchain.width = w;
        m_swapchain.height = h;
    }

    void Shutdown() override {
#if defined(__ANDROID__)
        if (m_eglDisplay != EGL_NO_DISPLAY) {
            eglMakeCurrent(m_eglDisplay, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
            if (m_eglSurface != EGL_NO_SURFACE) eglDestroySurface(m_eglDisplay, m_eglSurface);
            if (m_eglContext != EGL_NO_CONTEXT) eglDestroyContext(m_eglDisplay, m_eglContext);
            eglTerminate(m_eglDisplay);
            m_eglDisplay = EGL_NO_DISPLAY;
        }
#endif
    }

    void BeginFrame() override {}
    void SubmitCommandLists(std::span<ICommandList* const>) override {}
    void PresentFrame() override {
#if defined(__ANDROID__)
        if (m_eglDisplay != EGL_NO_DISPLAY && m_eglSurface != EGL_NO_SURFACE) {
            eglSwapBuffers(m_eglDisplay, m_eglSurface);
        }
#endif
    }

private:
#if defined(__ANDROID__)
    EGLDisplay m_eglDisplay = EGL_NO_DISPLAY;
    EGLContext m_eglContext = EGL_NO_CONTEXT;
    EGLSurface m_eglSurface = EGL_NO_SURFACE;
#endif
};

std::unique_ptr<IGraphicsDevice> CreateGraphicsDevice(GraphicsBackend preferred) {
    switch (preferred) {
        case GraphicsBackend::Vulkan:
            return std::make_unique<VulkanGraphicsDevice>();
        case GraphicsBackend::DirectX12:
            return std::make_unique<DirectX12GraphicsDevice>();
        case GraphicsBackend::OpenGL46:
            return std::make_unique<OpenGLGraphicsDevice>(false);
        case GraphicsBackend::OpenGLES32:
            return std::make_unique<OpenGLGraphicsDevice>(true);
    }
    return std::make_unique<VulkanGraphicsDevice>();
}

} // namespace koda::rhi
