#pragma once

#include "koda/core/Allocators.hpp"
#include "koda/ecs/RegistrySoA.hpp"

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <functional>

namespace koda::rhi {
class IGraphicsDevice;
}

namespace koda::audio {
class AudioEngine;
}

namespace koda::core {

enum class RuntimeSessionMode : std::uint8_t {
    EditorIdle = 0,         // Editando cena no ImGui
    EditorInMemoryPlay = 1, // Botão "Play": executa Runtime na mesma memória, zero recompilação
    StandaloneGame = 2      // Executável exportado (.exe ou Android .so)
};

struct FrameTimingStats {
    double deltaSeconds = 0.0;
    double fixedStepSeconds = 1.0 / 60.0;
    double interpolationAlpha = 0.0;
    std::uint32_t fixedSubstepsExecuted = 0;
    std::uint64_t frameIndex = 0;
};

struct RuntimeCallbacks {
    std::function<void(double fixedDt, ecs::TransformSoA&, ecs::JobSystem&)> onFixedPhysicsUpdate;
    std::function<void(double variableDt, ArenaAllocator& frameArena)> onVariableGameplayUpdate;
    std::function<void(double alpha, rhi::IGraphicsDevice&, ArenaAllocator& frameArena)> onRender;
    std::function<void()> onEditorImGuiPass;
};

// =============================================================================
// GameLoop C++20 Zero-Overhead
// - Fixed Timestep determinístico para Física / ECS (60 Hz / 120 Hz)
// - Variable Timestep interpolado (alpha) para RHI Vulkan/DX12/GLES3.2
// - Arena por frame reiniciada em O(1) após SubmitFrame()
// =============================================================================
class GameLoop final {
public:
    GameLoop(std::size_t frameArenaBytes = 16u * 1024u * 1024u)
        : m_frameArena(frameArenaBytes) {}

    void SetFixedTimestep(double fixedHz) noexcept {
        m_fixedDt = (fixedHz > 1.0) ? (1.0 / fixedHz) : (1.0 / 60.0);
    }

    void SetSessionMode(RuntimeSessionMode mode) noexcept { m_mode = mode; }
    [[nodiscard]] RuntimeSessionMode SessionMode() const noexcept { return m_mode; }

    // Dispara transição instantânea no Editor sem criar processo externo nem recompilar.
    void ToggleEditorPlayInMemory(ecs::TransformSoA& liveSceneSnapshot) {
        if (m_mode == RuntimeSessionMode::EditorIdle) {
            m_editorBackup = liveSceneSnapshot;
            m_accumulator = 0.0;
            m_mode = RuntimeSessionMode::EditorInMemoryPlay;
        } else if (m_mode == RuntimeSessionMode::EditorInMemoryPlay) {
            liveSceneSnapshot = std::move(m_editorBackup);
            m_accumulator = 0.0;
            m_mode = RuntimeSessionMode::EditorIdle;
        }
    }

    void TickFrame(
        rhi::IGraphicsDevice& device,
        audio::AudioEngine* audio,
        ecs::TransformSoA& transforms,
        ecs::JobSystem& jobs,
        const RuntimeCallbacks& callbacks)
    {
        using Clock = std::chrono::steady_clock;
        const auto now = Clock::now();
        if (!m_initialized) {
            m_prevTime = now;
            m_initialized = true;
        }

        const double rawDt = std::chrono::duration<double>(now - m_prevTime).count();
        m_prevTime = now;

        // Clamp contra spiral-of-death (ex: breakpoint no debugger ou janela minimizada).
        const double clampedDt = std::clamp(rawDt, 0.0, 0.25);
        m_stats.deltaSeconds = clampedDt;
        m_stats.fixedStepSeconds = m_fixedDt;
        m_stats.fixedSubstepsExecuted = 0;

        m_frameArena.Reset();

        const bool simulateWorld =
            (m_mode == RuntimeSessionMode::EditorInMemoryPlay) ||
            (m_mode == RuntimeSessionMode::StandaloneGame);

        if (simulateWorld) {
            m_accumulator += clampedDt;
            constexpr std::uint32_t kMaxSubsteps = 8;
            while (m_accumulator >= m_fixedDt && m_stats.fixedSubstepsExecuted < kMaxSubsteps) {
                transforms.IntegrateParallel(jobs, static_cast<float>(m_fixedDt));
                if (callbacks.onFixedPhysicsUpdate) {
                    callbacks.onFixedPhysicsUpdate(m_fixedDt, transforms, jobs);
                }
                m_accumulator -= m_fixedDt;
                ++m_stats.fixedSubstepsExecuted;
            }
            if (callbacks.onVariableGameplayUpdate) {
                callbacks.onVariableGameplayUpdate(clampedDt, m_frameArena);
            }
        }

        (void)audio; // Thread de áudio dedicada opera de forma assíncrona via Ring Buffer lock-free.

        m_stats.interpolationAlpha = m_accumulator / m_fixedDt;

        if (callbacks.onRender) {
            callbacks.onRender(m_stats.interpolationAlpha, device, m_frameArena);
        }

#if defined(KODA_ENABLE_EDITOR)
        if (m_mode != RuntimeSessionMode::StandaloneGame && callbacks.onEditorImGuiPass) {
            callbacks.onEditorImGuiPass();
        }
#endif
        ++m_stats.frameIndex;
    }

    [[nodiscard]] const FrameTimingStats& Stats() const noexcept { return m_stats; }

private:
    ArenaAllocator m_frameArena;
    ecs::TransformSoA m_editorBackup;
    RuntimeSessionMode m_mode = RuntimeSessionMode::EditorIdle;
    std::chrono::steady_clock::time_point m_prevTime{};
    double m_fixedDt = 1.0 / 60.0;
    double m_accumulator = 0.0;
    bool m_initialized = false;
    FrameTimingStats m_stats{};
};

} // namespace koda::core
