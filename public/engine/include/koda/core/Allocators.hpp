#pragma once

#include <bit>
#include <cassert>
#include <concepts>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <new>
#include <type_traits>
#include <utility>

namespace koda::core {

inline constexpr std::size_t kCacheLineBytes = 64;

[[nodiscard]] constexpr std::size_t AlignUp(std::size_t value, std::size_t alignment) noexcept {
    return (value + alignment - 1) & ~(alignment - 1);
}

// =============================================================================
// ArenaAllocator (Linear / Bump Allocator — Zero Fragmentation, O(1) Reset)
// Ideal para frame-scratch memory, command recording e dados temporários de nível.
// =============================================================================
class ArenaAllocator final {
public:
    explicit ArenaAllocator(std::size_t capacityBytes) noexcept
        : m_capacity(AlignUp(capacityBytes, kCacheLineBytes)) {
#if defined(_WIN32)
        m_base = static_cast<std::byte*>(_aligned_malloc(m_capacity, kCacheLineBytes));
#else
        m_base = static_cast<std::byte*>(std::aligned_alloc(kCacheLineBytes, m_capacity));
#endif
    }

    ~ArenaAllocator() noexcept {
        if (m_base) {
#if defined(_WIN32)
            _aligned_free(m_base);
#else
            std::free(m_base);
#endif
            m_base = nullptr;
        }
    }

    ArenaAllocator(const ArenaAllocator&) = delete;
    ArenaAllocator& operator=(const ArenaAllocator&) = delete;

    [[nodiscard]] void* Allocate(std::size_t bytes, std::size_t alignment = alignof(std::max_align_t)) noexcept {
        const std::size_t alignedOffset = AlignUp(m_offset, alignment);
        if (alignedOffset + bytes > m_capacity) [[unlikely]] {
            return nullptr;
        }
        void* ptr = m_base + alignedOffset;
        m_offset = alignedOffset + bytes;
        return ptr;
    }

    template <typename T, typename... Args>
    [[nodiscard]] T* Emplace(Args&&... args) noexcept(std::is_nothrow_constructible_v<T, Args...>) {
        void* mem = Allocate(sizeof(T), std::max<std::size_t>(alignof(T), 16));
        if (!mem) [[unlikely]] {
            return nullptr;
        }
        return std::construct_at(static_cast<T*>(mem), std::forward<Args>(args)...);
    }

    template <typename T>
    [[nodiscard]] T* AllocateArray(std::size_t count) noexcept {
        return static_cast<T*>(Allocate(sizeof(T) * count, std::max<std::size_t>(alignof(T), kCacheLineBytes)));
    }

    // O(1) frame reset — nenhuma chamada individual de free().
    void Reset() noexcept { m_offset = 0; }

    [[nodiscard]] std::size_t UsedBytes() const noexcept { return m_offset; }
    [[nodiscard]] std::size_t CapacityBytes() const noexcept { return m_capacity; }

private:
    std::byte* m_base = nullptr;
    std::size_t m_capacity = 0;
    std::size_t m_offset = 0;
};

// =============================================================================
// PoolAllocator<T> (Slab Fixo com Free-List Intrusiva — O(1) Alloc/Free)
// Ideal para nós de entidades, projéteis, partículas e descritores de áudio.
// =============================================================================
template <typename T>
requires (sizeof(T) >= sizeof(void*) && std::is_destructible_v<T>)
class PoolAllocator final {
public:
    explicit PoolAllocator(std::size_t maxElements) noexcept
        : m_capacity(maxElements)
        , m_stride(AlignUp(sizeof(T), std::max<std::size_t>(alignof(T), alignof(void*)))) {
#if defined(_WIN32)
        m_buffer = static_cast<std::byte*>(_aligned_malloc(m_capacity * m_stride, kCacheLineBytes));
#else
        m_buffer = static_cast<std::byte*>(std::aligned_alloc(kCacheLineBytes, m_capacity * m_stride));
#endif
        Reset();
    }

    ~PoolAllocator() noexcept {
        if (m_buffer) {
#if defined(_WIN32)
            _aligned_free(m_buffer);
#else
            std::free(m_buffer);
#endif
            m_buffer = nullptr;
        }
    }

    PoolAllocator(const PoolAllocator&) = delete;
    PoolAllocator& operator=(const PoolAllocator&) = delete;

    void Reset() noexcept {
        m_freeHead = nullptr;
        m_activeCount = 0;
        for (std::size_t i = m_capacity; i > 0; --i) {
            auto* node = reinterpret_cast<FreeNode*>(m_buffer + (i - 1) * m_stride);
            node->next = m_freeHead;
            m_freeHead = node;
        }
    }

    template <typename... Args>
    [[nodiscard]] T* Acquire(Args&&... args) noexcept(std::is_nothrow_constructible_v<T, Args...>) {
        if (!m_freeHead) [[unlikely]] {
            return nullptr;
        }
        FreeNode* node = m_freeHead;
        m_freeHead = node->next;
        ++m_activeCount;
        return std::construct_at(reinterpret_cast<T*>(node), std::forward<Args>(args)...);
    }

    void Release(T* ptr) noexcept {
        if (!ptr) return;
        std::destroy_at(ptr);
        auto* node = reinterpret_cast<FreeNode*>(ptr);
        node->next = m_freeHead;
        m_freeHead = node;
        --m_activeCount;
    }

    [[nodiscard]] std::size_t ActiveCount() const noexcept { return m_activeCount; }
    [[nodiscard]] std::size_t Capacity() const noexcept { return m_capacity; }

private:
    struct FreeNode { FreeNode* next; };

    std::byte* m_buffer = nullptr;
    FreeNode* m_freeHead = nullptr;
    std::size_t m_capacity = 0;
    std::size_t m_stride = 0;
    std::size_t m_activeCount = 0;
};

} // namespace koda::core
