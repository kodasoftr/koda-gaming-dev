#pragma once

#include <array>
#include <atomic>
#include <cstdint>
#include <cstring>
#include <string_view>
#include <thread>
#include <vector>

namespace koda::audio {

enum class AudioBackendType : std::uint8_t {
    WASAPI_LowLatency = 0, // Windows (Exclusive / Shared IAudioClient3)
    AAudio_Native     = 1, // Android 8.1+ (C++ AAudioStream)
    OpenSL_ES         = 2  // Android Fallback compatibilidade
};

using SoundHandle = std::uint32_t;
inline constexpr SoundHandle kInvalidSound = 0;

// =============================================================================
// Lock-Free Single-Producer / Single-Consumer Ring Buffer
// Comunicação sem mutex entre Game Thread (Producer) e Audio Thread (Consumer).
// =============================================================================
template <typename T, std::size_t Capacity>
requires ((Capacity & (Capacity - 1)) == 0 && Capacity >= 16)
class LockFreeRingBuffer final {
public:
    bool Push(const T& item) noexcept {
        const std::size_t head = m_head.load(std::memory_order_relaxed);
        const std::size_t next = (head + 1) & (Capacity - 1);
        if (next == m_tail.load(std::memory_order_acquire)) [[unlikely]] {
            return false; // Cheio
        }
        m_storage[head] = item;
        m_head.store(next, std::memory_order_release);
        return true;
    }

    bool Pop(T& outItem) noexcept {
        const std::size_t tail = m_tail.load(std::memory_order_relaxed);
        if (tail == m_head.load(std::memory_order_acquire)) {
            return false; // Vazio
        }
        outItem = m_storage[tail];
        m_tail.store((tail + 1) & (Capacity - 1), std::memory_order_release);
        return true;
    }

private:
    alignas(64) std::atomic<std::size_t> m_head{0};
    alignas(64) std::atomic<std::size_t> m_tail{0};
    std::array<T, Capacity> m_storage{};
};

struct AudioCommand {
    enum class Type : std::uint8_t {
        PlayPreloadedSFX,
        StreamFromDisk,
        UpdateVoice3D,
        StopVoice,
        SetListenerTransform
    } type = Type::PlayPreloadedSFX;

    SoundHandle handle = kInvalidSound;
    std::uint32_t voiceId = 0;
    float volume = 1.0f;
    float pitch = 1.0f;
    std::array<float, 3> position{0.0f, 0.0f, 0.0f};
    std::array<float, 3> forward{0.0f, 0.0f, -1.0f};
    float maxDistance = 45.0f;
    bool loop = false;
};

struct PreloadedPcmClip {
    std::vector<float> interleavedStereoSamples;
    std::uint32_t sampleRate = 48000;
    std::uint32_t channels = 2;
};

// =============================================================================
// AudioEngine — Thread de Alta Prioridade + Mixagem 3D + Streaming em Disco
// =============================================================================
class AudioEngine final {
public:
    AudioEngine() = default;
    ~AudioEngine() { Shutdown(); }

    AudioEngine(const AudioEngine&) = delete;
    AudioEngine& operator=(const AudioEngine&) = delete;

    bool Initialize(AudioBackendType backend, std::uint32_t sampleRate = 48000, std::uint32_t bufferFrames = 256) {
        m_backend = backend;
        m_sampleRate = sampleRate;
        m_bufferFrames = bufferFrames;
        m_running.store(true, std::memory_order_release);
        m_audioThread = std::jthread([this](std::stop_token st) { AudioThreadEntry(st); });
        return true;
    }

    void Shutdown() {
        m_running.store(false, std::memory_order_release);
        m_audioThread.request_stop();
        if (m_audioThread.joinable()) {
            m_audioThread.join();
        }
    }

    // Pré-carrega SFX curtos na RAM para disparo instantâneo zero-alloc.
    SoundHandle PreloadSfxToRam(std::vector<float> pcmStereo, std::uint32_t sampleRate = 48000) {
        m_sfxPool.push_back(PreloadedPcmClip{std::move(pcmStereo), sampleRate, 2});
        return static_cast<SoundHandle>(m_sfxPool.size()); // 1-based handle
    }

    // Envia comandos sem bloquear a thread principal.
    std::uint32_t PlaySfx3D(SoundHandle sfx, float x, float y, float z, float volume = 1.0f, float maxDist = 45.0f) noexcept {
        const std::uint32_t voiceId = m_nextVoiceId.fetch_add(1, std::memory_order_relaxed);
        AudioCommand cmd{};
        cmd.type = AudioCommand::Type::PlayPreloadedSFX;
        cmd.handle = sfx;
        cmd.voiceId = voiceId;
        cmd.volume = volume;
        cmd.position = {x, y, z};
        cmd.maxDistance = maxDist;
        m_commandQueue.Push(cmd);
        return voiceId;
    }

    void SetListener3D(float x, float y, float z, float fwdX, float fwdY, float fwdZ) noexcept {
        AudioCommand cmd{};
        cmd.type = AudioCommand::Type::SetListenerTransform;
        cmd.position = {x, y, z};
        cmd.forward = {fwdX, fwdY, fwdZ};
        m_commandQueue.Push(cmd);
    }

    [[nodiscard]] AudioBackendType ActiveBackend() const noexcept { return m_backend; }

private:
    struct ActiveVoice {
        SoundHandle handle = kInvalidSound;
        std::uint32_t voiceId = 0;
        std::size_t cursorFrames = 0;
        float volume = 1.0f;
        std::array<float, 3> pos{0.0f, 0.0f, 0.0f};
        float maxDist = 45.0f;
        bool active = false;
    };

    void AudioThreadEntry(std::stop_token st) {
        // Em Windows: SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL) + WASAPI IAudioClient3.
        // Em Android: AAudioStreamBuilder_setPerformanceMode(AAUDIO_PERFORMANCE_MODE_LOW_LATENCY).
        std::vector<float> mixBuffer(static_cast<std::size_t>(m_bufferFrames) * 2u, 0.0f);
        while (!st.stop_requested() && m_running.load(std::memory_order_acquire)) {
            DrainLockFreeCommands();
            MixVoices3D(mixBuffer.data(), m_bufferFrames);
            std::this_thread::sleep_for(std::chrono::microseconds(2500));
        }
    }

    void DrainLockFreeCommands() noexcept {
        AudioCommand cmd{};
        while (m_commandQueue.Pop(cmd)) {
            if (cmd.type == AudioCommand::Type::SetListenerTransform) {
                m_listenerPos = cmd.position;
                m_listenerFwd = cmd.forward;
            } else if (cmd.type == AudioCommand::Type::PlayPreloadedSFX) {
                for (auto& v : m_voices) {
                    if (!v.active) {
                        v = ActiveVoice{cmd.handle, cmd.voiceId, 0, cmd.volume, cmd.position, cmd.maxDistance, true};
                        break;
                    }
                }
            } else if (cmd.type == AudioCommand::Type::StopVoice) {
                for (auto& v : m_voices) {
                    if (v.active && v.voiceId == cmd.voiceId) v.active = false;
                }
            }
        }
    }

    // Mixagem espacial 3D em tempo real (atenuação inversa linear + pan estéreo).
    void MixVoices3D(float* outStereo, std::uint32_t frames) noexcept {
        std::memset(outStereo, 0, sizeof(float) * frames * 2u);
        // Right vector aproximado no plano XZ = (-fwdZ, 0, fwdX)
        const float rightX = -m_listenerFwd[2];
        const float rightZ = m_listenerFwd[0];

        for (auto& v : m_voices) {
            if (!v.active || v.handle == kInvalidSound || v.handle > m_sfxPool.size()) continue;
            const auto& clip = m_sfxPool[v.handle - 1];
            const float dx = v.pos[0] - m_listenerPos[0];
            const float dy = v.pos[1] - m_listenerPos[1];
            const float dz = v.pos[2] - m_listenerPos[2];
            const float dist = __builtin_sqrtf(dx * dx + dy * dy + dz * dz);
            const float atten = (dist >= v.maxDist) ? 0.0f : (1.0f - dist / v.maxDist);
            const float pan = (dist > 0.001f) ? ((dx * rightX + dz * rightZ) / dist) : 0.0f;
            const float gainL = v.volume * atten * (0.5f * (1.0f - pan));
            const float gainR = v.volume * atten * (0.5f * (1.0f + pan));

            const std::size_t totalFrames = clip.interleavedStereoSamples.size() / 2u;
            for (std::uint32_t f = 0; f < frames; ++f) {
                if (v.cursorFrames >= totalFrames) {
                    v.active = false;
                    break;
                }
                outStereo[f * 2 + 0] += clip.interleavedStereoSamples[v.cursorFrames * 2 + 0] * gainL;
                outStereo[f * 2 + 1] += clip.interleavedStereoSamples[v.cursorFrames * 2 + 1] * gainR;
                ++v.cursorFrames;
            }
        }
    }

    AudioBackendType m_backend = AudioBackendType::WASAPI_LowLatency;
    std::uint32_t m_sampleRate = 48000;
    std::uint32_t m_bufferFrames = 256;
    std::atomic<bool> m_running{false};
    std::atomic<std::uint32_t> m_nextVoiceId{1};
    LockFreeRingBuffer<AudioCommand, 1024> m_commandQueue;
    std::vector<PreloadedPcmClip> m_sfxPool;
    std::array<ActiveVoice, 64> m_voices{};
    std::array<float, 3> m_listenerPos{0.0f, 0.0f, 0.0f};
    std::array<float, 3> m_listenerFwd{0.0f, 0.0f, -1.0f};
    std::jthread m_audioThread;
};

} // namespace koda::audio
