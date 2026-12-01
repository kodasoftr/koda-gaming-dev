#include "koda/audio/AudioEngine.hpp"
#include "koda/core/GameLoop.hpp"
#include "koda/ecs/RegistrySoA.hpp"
#include "koda/exporters/BuildExporter.hpp"
#include "koda/rhi/IGraphicsDevice.hpp"

#include <memory>

namespace koda::editor {

// =============================================================================
// EditorHost — Dear ImGui + Docking com Runtime em Memória Compartilhada
// =============================================================================
class EditorHost final {
public:
    bool Initialize(void* hwnd, std::uint32_t width, std::uint32_t height, rhi::GraphicsBackend backend) {
        m_device = rhi::CreateGraphicsDevice(backend);
        if (!m_device) return false;
        rhi::SwapchainDesc desc{};
        desc.nativeWindowHandle = hwnd;
        desc.width = width;
        desc.height = height;
        if (!m_device->Initialize(desc)) return false;

        m_audio.Initialize(audio::AudioBackendType::WASAPI_LowLatency, 48000, 256);
        m_gameLoop.SetFixedTimestep(60.0);
        m_gameLoop.SetSessionMode(core::RuntimeSessionMode::EditorIdle);
        return true;
    }

    // Botão "Play": alterna execução do Runtime diretamente na mesma RAM.
    void OnPlayButtonPressed() {
        m_gameLoop.ToggleEditorPlayInMemory(m_transforms);
    }

    void TickFrame() {
        core::RuntimeCallbacks cb{};
        cb.onFixedPhysicsUpdate = [](double dt, ecs::TransformSoA& soa, ecs::JobSystem& jobs) {
            (void)dt; (void)soa; (void)jobs;
        };
        cb.onRender = [](double alpha, rhi::IGraphicsDevice& dev, core::ArenaAllocator& arena) {
            (void)alpha; (void)arena;
            dev.BeginFrame();
            rhi::ICommandList* cmd = dev.AcquireThreadCommandList(0);
            cmd->Begin();
            cmd->BeginRenderPass(0x090B0FFF, true);
            cmd->EndRenderPass();
            cmd->End();
            rhi::ICommandList* lists[] = { cmd };
            dev.SubmitCommandLists(lists);
            dev.PresentFrame();
        };
        m_gameLoop.TickFrame(*m_device, &m_audio, m_transforms, m_jobs, cb);
    }

    void Shutdown() {
        m_audio.Shutdown();
        if (m_device) m_device->Shutdown();
    }

private:
    std::unique_ptr<rhi::IGraphicsDevice> m_device;
    audio::AudioEngine m_audio;
    ecs::JobSystem m_jobs;
    ecs::TransformSoA m_transforms;
    core::GameLoop m_gameLoop;
};

} // namespace koda::editor
