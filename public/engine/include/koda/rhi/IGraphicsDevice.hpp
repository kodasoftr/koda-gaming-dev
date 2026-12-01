#pragma once

#include <array>
#include <cstdint>
#include <memory>
#include <span>
#include <string_view>

namespace koda::rhi {

enum class GraphicsBackend : std::uint8_t {
    Vulkan = 0,     // Primário Windows & Android moderno
    DirectX12 = 1,  // Primário Windows 10/11
    OpenGL46 = 2,   // Fallback Desktop
    OpenGLES32 = 3  // Fallback Android compatibilidade
};

enum class TextureFormat : std::uint8_t {
    RGBA8_UNorm,
    RGBA16_Float,
    BC7_UNorm,
    ASTC_4x4,
    D32_Float
};

enum class BufferUsageFlags : std::uint32_t {
    Vertex   = 1u << 0,
    Index    = 1u << 1,
    Uniform  = 1u << 2,
    Storage  = 1u << 3,
    Indirect = 1u << 4
};

// Handles opacos de 64-bit e Bindless Texture Index (sem vtables por draw call)
struct BufferHandle   { std::uint64_t id = 0; };
struct TextureHandle  { std::uint64_t id = 0; };
struct PipelineHandle { std::uint64_t id = 0; };
using BindlessTexIndex = std::uint32_t;
inline constexpr BindlessTexIndex kInvalidBindlessTex = 0xFFFFFFFFu;

struct DeviceCapabilities {
    GraphicsBackend activeBackend = GraphicsBackend::Vulkan;
    bool supportsBindlessTextures = false;
    bool supportsMultiDrawIndirect = true;
    bool supportsComputeCulling = true;
    std::uint32_t maxBindlessTextures = 0;
    std::uint32_t hardwareThreadCount = 1;
};

struct alignas(16) FrustumPlanes {
    // 6 planos [nx, ny, nz, d] para culling rápido na CPU (SIMD) ou Compute Shader.
    std::array<std::array<float, 4>, 6> planes{};
};

struct alignas(16) InstanceBatchData {
    std::array<float, 16> modelMatrix{};
    std::array<float, 4>  boundsSphere{}; // xyz = centro, w = raio
    BindlessTexIndex      albedoBindlessIndex = kInvalidBindlessTex;
    std::uint32_t         materialFlags = 0;
    std::uint32_t         meshId = 0;
    std::uint32_t         pad = 0;
};

struct SwapchainDesc {
    void* nativeWindowHandle = nullptr; // HWND no Windows | ANativeWindow* no Android
    std::uint32_t width = 1280;
    std::uint32_t height = 720;
    bool vsync = false;
    bool hdr = false;
};

// =============================================================================
// ICommandList — Gravação Paralela Multithread de Comandos GPU
// Cada worker thread adquire sua CommandList e grava sem mutex global.
// =============================================================================
class ICommandList {
public:
    virtual ~ICommandList() = default;

    virtual void Begin() = 0;
    virtual void End() = 0;

    virtual void BeginRenderPass(std::uint32_t clearRgbaHex, bool clearDepth) = 0;
    virtual void EndRenderPass() = 0;

    virtual void SetPipeline(PipelineHandle pipeline) = 0;
    virtual void SetViewport(float x, float y, float w, float h) = 0;
    virtual void SetScissor(std::int32_t x, std::int32_t y, std::uint32_t w, std::uint32_t h) = 0;

    // Upload em lote para Instanced Rendering automático + Frustum Culling.
    virtual void DrawInstancedBatch(
        BufferHandle vertexBuffer,
        BufferHandle indexBuffer,
        std::uint32_t indexCount,
        std::span<const InstanceBatchData> visibleInstances) = 0;

    // GPU-driven Multi-Draw Indirect (após pass de Compute Frustum Culling).
    virtual void DrawIndexedIndirect(
        BufferHandle indirectArgsBuffer,
        std::uint32_t drawCount,
        std::uint32_t strideBytes) = 0;

    virtual void DispatchCompute(std::uint32_t groupsX, std::uint32_t groupsY, std::uint32_t groupsZ) = 0;
};

// =============================================================================
// IGraphicsDevice — Abstração RHI Zero-Overhead (Vulkan / DX12 / GL4.6 / GLES3.2)
// =============================================================================
class IGraphicsDevice {
public:
    virtual ~IGraphicsDevice() = default;

    [[nodiscard]] virtual const DeviceCapabilities& Capabilities() const noexcept = 0;

    virtual bool Initialize(const SwapchainDesc& desc) = 0;
    virtual void ResizeSwapchain(std::uint32_t width, std::uint32_t height) = 0;
    virtual void Shutdown() = 0;

    // Gerenciamento explícito de buffers/texturas e heap Bindless.
    [[nodiscard]] virtual BufferHandle CreateBuffer(
        std::size_t sizeBytes,
        std::uint32_t usageFlags,
        const void* initialData = nullptr) = 0;

    [[nodiscard]] virtual TextureHandle CreateTexture2D(
        std::uint32_t width,
        std::uint32_t height,
        TextureFormat format,
        const void* pixelData) = 0;

    [[nodiscard]] virtual BindlessTexIndex RegisterBindlessTexture(TextureHandle texture) = 0;
    virtual void DestroyBuffer(BufferHandle buffer) = 0;
    virtual void DestroyTexture(TextureHandle texture) = 0;

    // Aquisição de CommandLists por thread para gravação paralela.
    [[nodiscard]] virtual ICommandList* AcquireThreadCommandList(std::uint32_t workerIndex) = 0;
    virtual void SubmitCommandLists(std::span<ICommandList* const> lists) = 0;

    // Frustum Culling rápido em CPU (ou despacho em GPU Compute).
    virtual std::uint32_t CullInstancesCPU(
        const FrustumPlanes& frustum,
        std::span<const InstanceBatchData> inputInstances,
        std::span<InstanceBatchData> outVisible) const noexcept = 0;

    virtual void BeginFrame() = 0;
    virtual void PresentFrame() = 0;
};

[[nodiscard]] std::unique_ptr<IGraphicsDevice> CreateGraphicsDevice(GraphicsBackend preferred);

} // namespace koda::rhi
