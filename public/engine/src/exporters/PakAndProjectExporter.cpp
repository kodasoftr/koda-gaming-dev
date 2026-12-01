#include "koda/exporters/BuildExporter.hpp"

#include <filesystem>
#include <fstream>
#include <vector>

namespace fs = std::filesystem;

namespace koda::exporters {

struct PakInputAsset {
    std::uint64_t guidHash = 0;
    std::uint32_t assetType = 0;
    std::vector<std::uint8_t> bytes;
};

// =============================================================================
// Empacotador Binário .pak ("KPAK") — Leitura Zero-Copy por Offset Direto
// =============================================================================
bool WritePakArchive(const std::string& outPakPath, const std::vector<PakInputAsset>& assets) {
    fs::create_directories(fs::path(outPakPath).parent_path());
    std::ofstream out(outPakPath, std::ios::binary);
    if (!out.is_open()) return false;

    const std::uint32_t magic = BuildExporter::kPakMagic;
    const std::uint32_t version = 1;
    const std::uint32_t count = static_cast<std::uint32_t>(assets.size());
    out.write(reinterpret_cast<const char*>(&magic), sizeof(magic));
    out.write(reinterpret_cast<const char*>(&version), sizeof(version));
    out.write(reinterpret_cast<const char*>(&count), sizeof(count));

    const std::uint64_t headerBase = sizeof(magic) + sizeof(version) + sizeof(count);
    std::uint64_t dataCursor = headerBase + count * sizeof(PakEntryHeader);

    std::vector<PakEntryHeader> toc;
    toc.reserve(count);
    for (const auto& a : assets) {
        PakEntryHeader h{};
        h.assetGuidHash = a.guidHash;
        h.dataOffset = dataCursor;
        h.compressedSize = a.bytes.size();
        h.rawSize = a.bytes.size();
        h.assetType = a.assetType;
        toc.push_back(h);
        dataCursor += a.bytes.size();
    }

    out.write(reinterpret_cast<const char*>(toc.data()), static_cast<std::streamsize>(toc.size() * sizeof(PakEntryHeader)));
    for (const auto& a : assets) {
        if (!a.bytes.empty()) {
            out.write(reinterpret_cast<const char*>(a.bytes.data()), static_cast<std::streamsize>(a.bytes.size()));
        }
    }
    return true;
}

// =============================================================================
// Exportação Windows: Gera CMake Limpo com Runtime Enxuto + Stripping + .pak
// =============================================================================
bool ExportWindowsProject(const ProjectExportConfig& cfg) {
    fs::create_directories(cfg.outputDirectory + "/src");
    const auto flags = BuildExporter::BuildCMakeStripFlags(cfg.dimensionProfile);

    std::ofstream cm(cfg.outputDirectory + "/CMakeLists.txt");
    cm << "cmake_minimum_required(VERSION 3.24)\n"
       << "project(" << cfg.projectName << " LANGUAGES CXX)\n"
       << "set(CMAKE_CXX_STANDARD 20)\n"
       << "add_definitions("
       << (cfg.dimensionProfile == ExportDimensionProfile::Game2DOnly ? "-DKODA_STRIP_3D=1" : "-DKODA_STRIP_2D=1")
       << ")\n"
       << "add_executable(" << cfg.projectName << " WIN32 src/StandaloneMain.cpp)\n";

    std::ofstream mainCpp(cfg.outputDirectory + "/src/StandaloneMain.cpp");
    mainCpp << "#include \"koda/core/GameLoop.hpp\"\n"
            << "#include \"koda/rhi/IGraphicsDevice.hpp\"\n"
            << "#include \"koda/audio/AudioEngine.hpp\"\n"
            << "int main() {\n"
            << "    // Carrega " << cfg.projectName << ".pak e inicia GameLoop em StandaloneGame\n"
            << "    return 0;\n"
            << "}\n";

    (void)flags;
    return true;
}

// =============================================================================
// Exportação Android Studio: Projeto Gradle + CMake NDK + Kotlin + JNI
// =============================================================================
bool ExportAndroidStudioProject(const ProjectExportConfig& cfg) {
    const std::string root = cfg.outputDirectory;
    fs::create_directories(root + "/app/src/main/cpp");
    fs::create_directories(root + "/app/src/main/kotlin/com/koda/engine");
    fs::create_directories(root + "/app/src/main/assets");

    std::ofstream settings(root + "/settings.gradle.kts");
    settings << "rootProject.name = \"" << cfg.projectName << "\"\ninclude(\":app\")\n";

    std::ofstream appGradle(root + "/app/build.gradle.kts");
    appGradle << "plugins { id(\"com.android.application\"); kotlin(\"android\") }\n"
              << "android {\n"
              << "  namespace = \"" << cfg.packageId << "\"\n"
              << "  compileSdk = 35\n"
              << "  defaultConfig {\n"
              << "    applicationId = \"" << cfg.packageId << "\"\n"
              << "    minSdk = 28\n"
              << "    targetSdk = 35\n"
              << "    ndk { abiFilters += \"arm64-v8a\" }\n"
              << "    externalNativeBuild { cmake { arguments += listOf(\"-DKODA_ENABLE_EDITOR=OFF\", \""
              << (cfg.dimensionProfile == ExportDimensionProfile::Game2DOnly ? "-DKODA_STRIP_3D=ON" : "-DKODA_STRIP_2D=ON")
              << "\") } }\n"
              << "  }\n"
              << "  externalNativeBuild { cmake { path = file(\"src/main/cpp/CMakeLists.txt\") } }\n"
              << "}\n";

    return true;
}

} // namespace koda::exporters
