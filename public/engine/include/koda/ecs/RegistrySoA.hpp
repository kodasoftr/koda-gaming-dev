#pragma once

#include "koda/core/Allocators.hpp"

#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <functional>
#include <mutex>
#include <span>
#include <thread>
#include <vector>

namespace koda::ecs {

using EntityId = std::uint32_t;
inline constexpr EntityId kInvalidEntity = 0xFFFFFFFFu;

// =============================================================================
// JobSystem Multithread (Work-Stealing leve para lotes SoA paralelos)
// =============================================================================
class JobSystem final {
public:
    explicit JobSystem(std::uint32_t workerCount = 0) {
        const std::uint32_t hw = std::thread::hardware_concurrency();
        const std::uint32_t count = workerCount ? workerCount : (hw > 2 ? hw - 1 : 1);
        m_workers.reserve(count);
        for (std::uint32_t i = 0; i < count; ++i) {
            m_workers.emplace_back([this](std::stop_token st) { WorkerLoop(st); });
        }
    }

    ~JobSystem() {
        for (auto& w : m_workers) w.request_stop();
        m_cv.notify_all();
    }

    // Divide N elementos SoA em fatias alinhadas por cache e executa em paralelo.
    template <typename Func>
    void DispatchParallelFor(std::size_t totalCount, std::size_t grainSize, Func&& fn) {
        if (totalCount == 0) return;
        if (totalCount <= grainSize || m_workers.empty()) {
            fn(0, totalCount);
            return;
        }

        const std::size_t batchCount = (totalCount + grainSize - 1) / grainSize;
        std::atomic<std::size_t> nextBatch{0};
        std::atomic<std::size_t> finishedBatches{0};

        {
            std::scoped_lock lock(m_mutex);
            m_activeTask = [&](std::size_t) {
                while (true) {
                    const std::size_t idx = nextBatch.fetch_add(1, std::memory_order_relaxed);
                    if (idx >= batchCount) break;
                    const std::size_t begin = idx * grainSize;
                    const std::size_t end = (begin + grainSize < totalCount) ? (begin + grainSize) : totalCount;
                    fn(begin, end);
                    finishedBatches.fetch_add(1, std::memory_order_release);
                }
            };
            ++m_generation;
        }
        m_cv.notify_all();

        // Thread chamadora também trabalha para evitar ociosidade.
        m_activeTask(0);
        while (finishedBatches.load(std::memory_order_acquire) < batchCount) {
            std::this_thread::yield();
        }
    }

private:
    void WorkerLoop(std::stop_token st) {
        std::uint64_t seenGen = 0;
        while (!st.stop_requested()) {
            std::function<void(std::size_t)> taskCopy;
            {
                std::unique_lock lock(m_mutex);
                m_cv.wait(lock, [&] { return st.stop_requested() || m_generation != seenGen; });
                if (st.stop_requested()) break;
                seenGen = m_generation;
                taskCopy = m_activeTask;
            }
            if (taskCopy) taskCopy(0);
        }
    }

    std::vector<std::jthread> m_workers;
    std::mutex m_mutex;
    std::condition_variable m_cv;
    std::function<void(std::size_t)> m_activeTask;
    std::uint64_t m_generation = 0;
};

// =============================================================================
// Structure of Arrays (SoA) Estrito — Máximo Throughput de Cache L1/L2 + SIMD
// =============================================================================
struct alignas(64) TransformSoA {
    std::vector<EntityId> entities;
    std::vector<float> posX, posY, posZ;
    std::vector<float> velX, velY, velZ;
    std::vector<float> rotX, rotY, rotZ;
    std::vector<float> scaleX, scaleY, scaleZ;
    std::vector<std::uint32_t> flags; // Bit 0: Active, Bit 1: 3D, Bit 2: Static

    void Reserve(std::size_t n) {
        entities.reserve(n);
        posX.reserve(n); posY.reserve(n); posZ.reserve(n);
        velX.reserve(n); velY.reserve(n); velZ.reserve(n);
        rotX.reserve(n); rotY.reserve(n); rotZ.reserve(n);
        scaleX.reserve(n); scaleY.reserve(n); scaleZ.reserve(n);
        flags.reserve(n);
    }

    [[nodiscard]] std::size_t Count() const noexcept { return entities.size(); }

    std::size_t Spawn(EntityId id, float x, float y, float z, std::uint32_t flagBits = 1) {
        const std::size_t idx = entities.size();
        entities.push_back(id);
        posX.push_back(x); posY.push_back(y); posZ.push_back(z);
        velX.push_back(0.0f); velY.push_back(0.0f); velZ.push_back(0.0f);
        rotX.push_back(0.0f); rotY.push_back(0.0f); rotZ.push_back(0.0f);
        scaleX.push_back(1.0f); scaleY.push_back(1.0f); scaleZ.push_back(1.0f);
        flags.push_back(flagBits);
        return idx;
    }

    // Integração linear contígua SoA amigável à auto-vetorização AVX2/NEON.
    void IntegrateParallel(JobSystem& jobs, float fixedDt) {
        const std::size_t n = Count();
        jobs.DispatchParallelFor(n, 512, [this, fixedDt](std::size_t begin, std::size_t end) {
            for (std::size_t i = begin; i < end; ++i) {
                if ((flags[i] & 1u) == 0u) continue;
                posX[i] += velX[i] * fixedDt;
                posY[i] += velY[i] * fixedDt;
                posZ[i] += velZ[i] * fixedDt;
            }
        });
    }
};

} // namespace koda::ecs
