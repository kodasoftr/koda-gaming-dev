cmake_minimum_required(VERSION 3.24)

# =============================================================================
#  Koda Engine — Arquitetura C++20 Zero-Overhead (Editor + Runtime + Cross-Build)
#  - Windows Editor (.exe): C++20 + Dear ImGui (docking) + Vulkan / DX12 / OpenGL 4.6 + WASAPI
#  - Windows Game Export (.exe): Runtime enxuto (.pak) com Dead Code Stripping 2D/3D
#  - Android Studio Export (.so + Kotlin JNI): NDK arm64-v8a + Vulkan / OpenGL ES 3.2 + AAudio/OpenSL ES
# =============================================================================

project(KodaEngine
    VERSION 3.0.0
    DESCRIPTION "Koda Engine C++20 Zero-Overhead (SoA ECS, RHI Vulkan/DX12/GL, Audio Lock-Free, Editor & Exporters)"
    LANGUAGES CXX
)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set_property(GLOBAL PROPERTY USE_FOLDERS ON)

# =============================================================================
# Opcoes de Plataforma, RHI, Dead Code Stripping & Modulos
# =============================================================================
set(KODA_RHI_BACKEND "Auto" CACHE STRING "Backend grafico RHI: Auto | Vulkan | DirectX12 | OpenGL46 | OpenGLES32 | DirectX11 | WebGPU")
set_property(CACHE KODA_RHI_BACKEND PROPERTY STRINGS
    "Auto" "Vulkan" "DirectX12" "OpenGL46" "OpenGLES32" "DirectX11" "WebGPU"
)

if(KODA_RHI_BACKEND STREQUAL "Auto")
    if(ANDROID)
        set(KODA_RESOLVED_RHI "Vulkan")
    elseif(EMSCRIPTEN)
        set(KODA_RESOLVED_RHI "WebGPU")
    elseif(WIN32)
        set(KODA_RESOLVED_RHI "Vulkan")
    else()
        set(KODA_RESOLVED_RHI "Vulkan")
    endif()
else()
    set(KODA_RESOLVED_RHI "${KODA_RHI_BACKEND}")
endif()

option(KODA_ENABLE_EDITOR     "Compilar com Dear ImGui + docking (Play in-memory)" ON)
option(KODA_STRIP_3D          "Dead Code Stripping: remover fisica 3D e shaders 3D (jogos 2D)" OFF)
option(KODA_STRIP_2D          "Dead Code Stripping: remover renderizador 2D e sprites (jogos 3D)" OFF)
option(KODA_ENABLE_SIMD_AVX2  "Habilitar AVX2 no Windows x64 Release" ON)
option(KODA_FETCH_IMGUI       "Baixar Dear ImGui docking branch automaticamente se ausente" OFF)
option(KODA_USE_WASAPI        "Backend de audio Windows WASAPI baixa latencia" ON)
option(KODA_USE_AAUDIO        "Backend de audio Android AAudio (fallback OpenSL ES)" ON)

set(KODA_EXTERNAL_DIR "${CMAKE_CURRENT_SOURCE_DIR}/external" CACHE PATH "Dependencias externas")
set(KODA_IMGUI_DIR    "${KODA_EXTERNAL_DIR}/imgui" CACHE PATH "Diretorio Dear ImGui")

# =============================================================================
# Interface Base de Compilacao C++20 Zero-Overhead
# =============================================================================
add_library(KodaBuildConfig INTERFACE)
target_compile_features(KodaBuildConfig INTERFACE cxx_std_20)

target_compile_definitions(KodaBuildConfig INTERFACE
    KODA_ENGINE_VERSION="${PROJECT_VERSION}"
    KODA_RHI_BACKEND_${KODA_RESOLVED_RHI}=1
    $<$<BOOL:${KODA_ENABLE_EDITOR}>:KODA_ENABLE_EDITOR=1>
    $<$<BOOL:${KODA_STRIP_3D}>:KODA_STRIP_3D=1>
    $<$<BOOL:${KODA_STRIP_2D}>:KODA_STRIP_2D=1>
    $<$<CONFIG:Debug>:KODA_DEBUG=1>
    $<$<CONFIG:Release>:KODA_RELEASE=1;NDEBUG>
)

if(ANDROID)
    message(STATUS "[Koda CMake] Cross-Compile Android NDK (${CMAKE_ANDROID_ARCH_ABI}) | RHI: ${KODA_RESOLVED_RHI}")
    target_compile_definitions(KodaBuildConfig INTERFACE
        KODA_PLATFORM_ANDROID=1
        KODA_AUDIO_AAUDIO=$<BOOL:${KODA_USE_AAUDIO}>
    )
    target_compile_options(KodaBuildConfig INTERFACE
        -fno-exceptions
        -fno-rtti
        -fvisibility=hidden
        $<$<CONFIG:Release>:-O3;-ffast-math>
    )
    target_link_libraries(KodaBuildConfig INTERFACE
        android
        log
        vulkan
        GLESv3
        EGL
        aaudio
        OpenSLES
    )
elseif(WIN32)
    message(STATUS "[Koda CMake] Build Windows Nativo (.exe) | RHI: ${KODA_RESOLVED_RHI} (Vulkan/DX12/GL4.6)")
    target_compile_definitions(KodaBuildConfig INTERFACE
        WIN32_LEAN_AND_MEAN
        NOMINMAX
        _CRT_SECURE_NO_WARNINGS
        UNICODE
        _UNICODE
        KODA_PLATFORM_WINDOWS=1
        KODA_AUDIO_WASAPI=$<BOOL:${KODA_USE_WASAPI}>
    )
    target_link_libraries(KodaBuildConfig INTERFACE
        d3d12
        d3d11
        dxgi
        dxguid
        d3dcompiler
        opengl32
        ole32
        avrt
        winmm
        user32
        gdi32
        shell32
        comdlg32
    )
    if(MSVC)
        target_compile_options(KodaBuildConfig INTERFACE
            /std:c++20
            /EHsc
            /MP
            /permissive-
            /utf-8
            /W4
            $<$<CONFIG:Release>:/O2;/Oi;/Ot;/GL;/fp:fast>
            $<$<AND:$<CONFIG:Release>,$<BOOL:${KODA_ENABLE_SIMD_AVX2}>>:/arch:AVX2>
        )
        target_link_options(KodaBuildConfig INTERFACE
            $<$<CONFIG:Release>:/LTCG;/OPT:REF;/OPT:ICF>
        )
    endif()
elseif(EMSCRIPTEN)
    target_compile_definitions(KodaBuildConfig INTERFACE KODA_PLATFORM_WEB=1)
    target_link_options(KodaBuildConfig INTERFACE -sUSE_WEBGPU=1 -sUSE_GLFW=3 -sALLOW_MEMORY_GROWTH=1 -sWASM=1)
endif()

# =============================================================================
# Modulos Estritos: Core, ECS (SoA), RHI, Audio, Exporters, Runtime
# =============================================================================
add_library(KodaCoreHeaders INTERFACE)
target_include_directories(KodaCoreHeaders INTERFACE
    "${CMAKE_CURRENT_SOURCE_DIR}/include"
    "${CMAKE_CURRENT_SOURCE_DIR}/public/engine/include"
    "${CMAKE_CURRENT_SOURCE_DIR}/src"
    "${KODA_EXTERNAL_DIR}"
)
target_link_libraries(KodaCoreHeaders INTERFACE KodaBuildConfig)

if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/src/core")
    set(KODA_SRC_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/src")
else()
    set(KODA_SRC_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/public/engine/src")
endif()

file(GLOB_RECURSE KODA_CORE_SRCS CONFIGURE_DEPENDS "${KODA_SRC_ROOT}/core/*.cpp" "${KODA_SRC_ROOT}/ecs/*.cpp")
file(GLOB_RECURSE KODA_RHI_SRCS  CONFIGURE_DEPENDS "${KODA_SRC_ROOT}/rhi/*.cpp")
file(GLOB_RECURSE KODA_AUD_SRCS  CONFIGURE_DEPENDS "${KODA_SRC_ROOT}/audio/*.cpp")
file(GLOB_RECURSE KODA_EXP_SRCS  CONFIGURE_DEPENDS "${KODA_SRC_ROOT}/exporters/*.cpp")

add_library(KodaRuntime INTERFACE)
target_link_libraries(KodaRuntime INTERFACE KodaCoreHeaders)

# =============================================================================
# Dear ImGui + Docking (Compilado exclusivamente no Editor Windows)
# =============================================================================
if(KODA_ENABLE_EDITOR AND NOT ANDROID)
    if(NOT EXISTS "${KODA_IMGUI_DIR}/imgui.cpp" AND KODA_FETCH_IMGUI)
        include(FetchContent)
        FetchContent_Declare(
            imgui
            GIT_REPOSITORY https://github.com/ocornut/imgui.git
            GIT_TAG        docking
            GIT_SHALLOW    TRUE
        )
        FetchContent_MakeAvailable(imgui)
        set(KODA_IMGUI_DIR "${imgui_SOURCE_DIR}")
    endif()

    if(EXISTS "${KODA_IMGUI_DIR}/imgui.cpp")
        set(KODA_IMGUI_SRCS
            "${KODA_IMGUI_DIR}/imgui.cpp"
            "${KODA_IMGUI_DIR}/imgui_draw.cpp"
            "${KODA_IMGUI_DIR}/imgui_tables.cpp"
            "${KODA_IMGUI_DIR}/imgui_widgets.cpp"
            "${KODA_IMGUI_DIR}/backends/imgui_impl_win32.cpp"
            "${KODA_IMGUI_DIR}/backends/imgui_impl_dx11.cpp"
        )
        add_library(KodaImGui STATIC ${KODA_IMGUI_SRCS})
        target_include_directories(KodaImGui PUBLIC "${KODA_IMGUI_DIR}" "${KODA_IMGUI_DIR}/backends")
        target_link_libraries(KodaImGui PUBLIC KodaBuildConfig)
        set_target_properties(KodaImGui PROPERTIES FOLDER "External")
    endif()
endif()

# =============================================================================
# Target Final: Android Shared Library (.so) OU Windows Editor/Runtime (.exe)
# =============================================================================
if(ANDROID)
    if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/src/platform/android/JniBridge.cpp")
        set(KODA_ANDROID_JNI "${CMAKE_CURRENT_SOURCE_DIR}/src/platform/android/JniBridge.cpp")
    else()
        set(KODA_ANDROID_JNI "${CMAKE_CURRENT_SOURCE_DIR}/public/engine/android/JniBridge.cpp")
    endif()

    add_library(KodaAndroidRuntime SHARED
        "${KODA_ANDROID_JNI}"
        ${KODA_CORE_SRCS}
        ${KODA_RHI_SRCS}
        ${KODA_AUD_SRCS}
    )
    target_link_libraries(KodaAndroidRuntime PRIVATE KodaRuntime)
    set_target_properties(KodaAndroidRuntime PROPERTIES CXX_STANDARD 20 CXX_STANDARD_REQUIRED ON)
else()
    if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/koda_game_dev.cpp")
        set(KODA_ENTRY_SOURCE "${CMAKE_CURRENT_SOURCE_DIR}/koda_game_dev.cpp")
    elseif(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/src/editor/EditorMain.cpp")
        set(KODA_ENTRY_SOURCE "${CMAKE_CURRENT_SOURCE_DIR}/src/editor/EditorMain.cpp")
    else()
        set(KODA_ENTRY_SOURCE "${CMAKE_CURRENT_SOURCE_DIR}/public/engine/koda_game_dev.cpp")
    endif()

    add_executable(KodaEngineEditor WIN32
        "${KODA_ENTRY_SOURCE}"
        ${KODA_CORE_SRCS}
        ${KODA_RHI_SRCS}
        ${KODA_AUD_SRCS}
        ${KODA_EXP_SRCS}
    )
    target_link_libraries(KodaEngineEditor PRIVATE KodaRuntime)
    if(TARGET KodaImGui)
        target_link_libraries(KodaEngineEditor PRIVATE KodaImGui)
    endif()
    set_target_properties(KodaEngineEditor PROPERTIES
        OUTPUT_NAME                   "KodaEngine"
        WIN32_EXECUTABLE              TRUE
        CXX_STANDARD                  20
        CXX_STANDARD_REQUIRED         ON
        RUNTIME_OUTPUT_DIRECTORY      "${CMAKE_BINARY_DIR}/bin"
        VS_DEBUGGER_WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
    )
    if(WIN32 AND MSVC)
        target_link_options(KodaEngineEditor PRIVATE /SUBSYSTEM:WINDOWS)
    endif()
    set_property(DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}" PROPERTY VS_STARTUP_PROJECT KodaEngineEditor)
endif()
