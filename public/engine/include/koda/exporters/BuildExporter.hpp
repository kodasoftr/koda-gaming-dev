#pragma once

#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

namespace koda::exporters {

enum class ExportDimensionProfile : std::uint8_t {
    Game2DOnly = 0, // Dead Code Stripping: remove física 3D, shaders PBR 3D e pipeline de malhas 3D
    Game3DOnly = 1, // Dead Code Stripping: remove tilemaps 2D, spritesheets e física Box2D
    Hybrid2D3D = 2
};

enum class ExportTargetPlatform : std::uint8_t {
    WindowsNativeExe = 0,
    AndroidStudioNDK = 1
};

struct PakEntryHeader {
    std::uint64_t assetGuidHash = 0;
    std::uint64_t dataOffset = 0;
    std::uint64_t compressedSize = 0;
    std::uint64_t rawSize = 0;
    std::uint32_t assetType = 0; // 1=Shader, 2=Texture, 3=Mesh, 4=AudioOGG, 5=Scene
    std::uint32_t flags = 0;
};

struct ProjectExportConfig {
    std::string projectName = "MeuJogoKoda";
    std::string packageId = "com.koda.meujogo";
    ExportDimensionProfile dimensionProfile = ExportDimensionProfile::Game3DOnly;
    ExportTargetPlatform target = ExportTargetPlatform::WindowsNativeExe;
    std::string outputDirectory = "export_out";
};

// =============================================================================
// Dead Code Stripping + .pak Packer + Gerador CMake Windows / Android Studio
// =============================================================================
class BuildExporter final {
public:
    static constexpr std::uint32_t kPakMagic = 0x4B41504Bu; // "KPAK"

    [[nodiscard]] static ExportDimensionProfile AnalyzeProjectDimensions(
        bool has3DMeshesOrCamera3D,
        bool has2DSpritesOrTilemap) noexcept
    {
        if (has2DSpritesOrTilemap && !has3DMeshesOrCamera3D) return ExportDimensionProfile::Game2DOnly;
        if (has3DMeshesOrCamera3D && !has2DSpritesOrTilemap) return ExportDimensionProfile::Game3DOnly;
        return ExportDimensionProfile::Hybrid2D3D;
    }

    [[nodiscard]] static std::vector<std::string> BuildCMakeStripFlags(ExportDimensionProfile profile) {
        if (profile == ExportDimensionProfile::Game2DOnly) {
            return {"-DKODA_ENABLE_EDITOR=OFF", "-DKODA_STRIP_3D=ON", "-DKODA_STRIP_2D=OFF"};
        }
        if (profile == ExportDimensionProfile::Game3DOnly) {
            return {"-DKODA_ENABLE_EDITOR=OFF", "-DKODA_STRIP_3D=OFF", "-DKODA_STRIP_2D=ON"};
        }
        return {"-DKODA_ENABLE_EDITOR=OFF", "-DKODA_STRIP_3D=OFF", "-DKODA_STRIP_2D=OFF"};
    }
};

} // namespace koda::exporters
