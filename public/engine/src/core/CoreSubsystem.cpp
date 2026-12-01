#include "koda/core/Allocators.hpp"
#include "koda/core/GameLoop.hpp"
#include "koda/ecs/RegistrySoA.hpp"
#include "koda/exporters/BuildExporter.hpp"

#include <cstring>
#include <fstream>
#include <string>
#include <vector>

namespace koda::core {

// =============================================================================
// PakArchiveReader — Carregamento Direto de Assets Binários (.pak / "KPAK")
// =============================================================================
class PakArchiveReader final {
public:
    bool Mount(const std::string& pakPath) {
        std::ifstream file(pakPath, std::ios::binary | std::ios::ate);
        if (!file.is_open()) return false;
        const std::size_t fileSize = static_cast<std::size_t>(file.tellg());
        if (fileSize < 12) return false;
        file.seekg(0, std::ios::beg);

        std::uint32_t magic = 0, version = 0, count = 0;
        file.read(reinterpret_cast<char*>(&magic), sizeof(magic));
        file.read(reinterpret_cast<char*>(&version), sizeof(version));
        file.read(reinterpret_cast<char*>(&count), sizeof(count));
        if (magic != exporters::BuildExporter::kPakMagic || version != 1) return false;

        m_entries.resize(count);
        file.read(reinterpret_cast<char*>(m_entries.data()),
                  static_cast<std::streamsize>(count * sizeof(exporters::PakEntryHeader)));
        m_pakPath = pakPath;
        m_mounted = true;
        return true;
    }

    [[nodiscard]] bool ReadAsset(std::uint64_t guidHash, std::vector<std::uint8_t>& outBytes) const {
        if (!m_mounted) return false;
        for (const auto& e : m_entries) {
            if (e.assetGuidHash == guidHash) {
                std::ifstream file(m_pakPath, std::ios::binary);
                if (!file.is_open()) return false;
                file.seekg(static_cast<std::streamoff>(e.dataOffset), std::ios::beg);
                outBytes.resize(static_cast<std::size_t>(e.rawSize));
                file.read(reinterpret_cast<char*>(outBytes.data()), static_cast<std::streamsize>(e.rawSize));
                return true;
            }
        }
        return false;
    }

    [[nodiscard]] std::size_t EntryCount() const noexcept { return m_entries.size(); }

private:
    std::string m_pakPath;
    std::vector<exporters::PakEntryHeader> m_entries;
    bool m_mounted = false;
};

} // namespace koda::core
