#include "koda/audio/AudioEngine.hpp"

#include <algorithm>
#include <cstdio>
#include <fstream>
#include <string>

#if defined(_WIN32)
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#elif defined(__ANDROID__)
#include <aaudio/AAudio.h>
#include <SLES/OpenSLES.h>
#include <SLES/OpenSLES_Android.h>
#endif

namespace koda::audio {

// =============================================================================
// DiskStreamDecoder — Streaming assíncrono de OGG/WAV em blocos sem alocar no áudio
// =============================================================================
class DiskStreamDecoder final {
public:
    bool OpenWavStream(const std::string& path) {
        m_file.open(path, std::ios::binary);
        if (!m_file.is_open()) return false;
        // Pula cabeçalho RIFF/WAV padrão de 44 bytes para leitura direta de PCM 16-bit.
        m_file.seekg(44, std::ios::beg);
        m_loop = true;
        return true;
    }

    std::size_t ReadStereoFloatFrames(float* dstInterleaved, std::size_t frameCount) {
        if (!m_file.is_open() || frameCount == 0) return 0;
        std::size_t framesRead = 0;
        std::array<std::int16_t, 1024> chunk{};
        while (framesRead < frameCount) {
            const std::size_t wantFrames = std::min<std::size_t>(frameCount - framesRead, chunk.size() / 2u);
            m_file.read(reinterpret_cast<char*>(chunk.data()), static_cast<std::streamsize>(wantFrames * 2u * sizeof(std::int16_t)));
            const std::size_t gotBytes = static_cast<std::size_t>(m_file.gcount());
            const std::size_t gotFrames = gotBytes / (2u * sizeof(std::int16_t));
            if (gotFrames == 0) {
                if (m_loop) {
                    m_file.clear();
                    m_file.seekg(44, std::ios::beg);
                    continue;
                }
                break;
            }
            for (std::size_t i = 0; i < gotFrames * 2u; ++i) {
                dstInterleaved[framesRead * 2u + i] = static_cast<float>(chunk[i]) / 32768.0f;
            }
            framesRead += gotFrames;
        }
        return framesRead;
    }

private:
    std::ifstream m_file;
    bool m_loop = true;
};

// =============================================================================
// Ponte Nativa WASAPI (Windows) / AAudio & OpenSL ES (Android)
// =============================================================================
struct NativeAudioSession {
    AudioBackendType backend = AudioBackendType::WASAPI_LowLatency;
    DiskStreamDecoder musicStream;

#if defined(_WIN32)
    IMMDeviceEnumerator* enumerator = nullptr;
    IMMDevice* device = nullptr;
    IAudioClient* audioClient = nullptr;
    IAudioRenderClient* renderClient = nullptr;
#elif defined(__ANDROID__)
    AAudioStream* aaudioStream = nullptr;
    SLObjectItf slEngineObj = nullptr;
#endif

    bool OpenNativeDevice(AudioBackendType target, std::uint32_t sampleRate) {
        backend = target;
#if defined(_WIN32)
        (void)sampleRate;
        SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
        HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        if (SUCCEEDED(hr) || hr == RPC_E_CHANGED_MODE) {
            return true;
        }
        return false;
#elif defined(__ANDROID__)
        if (target == AudioBackendType::AAudio_Native) {
            AAudioStreamBuilder* builder = nullptr;
            if (AAudio_createStreamBuilder(&builder) == AAUDIO_OK && builder) {
                AAudioStreamBuilder_setSampleRate(builder, static_cast<int32_t>(sampleRate));
                AAudioStreamBuilder_setChannelCount(builder, 2);
                AAudioStreamBuilder_setFormat(builder, AAUDIO_FORMAT_PCM_FLOAT);
                AAudioStreamBuilder_setPerformanceMode(builder, AAUDIO_PERFORMANCE_MODE_LOW_LATENCY);
                AAudioStreamBuilder_setSharingMode(builder, AAUDIO_SHARING_MODE_EXCLUSIVE);
                const aaudio_result_t res = AAudioStreamBuilder_openStream(builder, &aaudioStream);
                AAudioStreamBuilder_delete(builder);
                if (res == AAUDIO_OK && aaudioStream) {
                    AAudioStream_requestStart(aaudioStream);
                    return true;
                }
            }
        }
        // Fallback automático para OpenSL ES em aparelhos Android antigos.
        backend = AudioBackendType::OpenSL_ES;
        return slCreateEngine(&slEngineObj, 0, nullptr, 0, nullptr, nullptr) == SL_RESULT_SUCCESS;
#else
        (void)sampleRate;
        return true;
#endif
    }

    void CloseNativeDevice() {
#if defined(_WIN32)
        if (audioClient) { audioClient->Stop(); audioClient->Release(); audioClient = nullptr; }
        if (renderClient) { renderClient->Release(); renderClient = nullptr; }
        if (device) { device->Release(); device = nullptr; }
        if (enumerator) { enumerator->Release(); enumerator = nullptr; }
#elif defined(__ANDROID__)
        if (aaudioStream) {
            AAudioStream_requestStop(aaudioStream);
            AAudioStream_close(aaudioStream);
            aaudioStream = nullptr;
        }
        if (slEngineObj) {
            (*slEngineObj)->Destroy(slEngineObj);
            slEngineObj = nullptr;
        }
#endif
    }
};

} // namespace koda::audio
