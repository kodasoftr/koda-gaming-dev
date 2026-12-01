# Koda Engine — Arquitetura C++20 Zero-Overhead (Core, RHI, Audio, Editor, Exporters)

Esta arquitetura separa estritamente o **Editor** (Dear ImGui + docking no Windows) do **Runtime** (núcleo do jogo executado na memória compartilhada durante o modo Play e empacotado com Dead Code Stripping na exportação).

```text
KodaEngine/
├── CMakeLists.txt                          # Raiz C++20: Editor Windows (.exe) + Cross-Compile Android NDK
├── cmake/
│   ├── toolchain-windows.cmake             # MSVC / Clang-CL x64 + AVX2 + LTCG
│   ├── toolchain-android.cmake             # Android NDK r26+ (arm64-v8a, API 28+, Vulkan/GLES 3.2)
│   ├── toolchain-ios.cmake                 # Apple iOS arm64 + Metal/WebGPU
│   └── toolchain-linux.cmake               # GCC/Clang + Vulkan + AppImage
│
├── include/koda/                           # Interfaces públicas C++20 (Zero-Overhead)
│   ├── core/
│   │   ├── Allocators.hpp                  # ArenaAllocator (linear) + PoolAllocator<T> (slab O(1))
│   │   ├── GameLoop.hpp                    # Fixed Timestep (Física) + Variable Render + Play In-Memory
│   │   ├── Guid.hpp                        # Identificadores 128-bit sem strings em runtime
│   │   └── Log.hpp                         # Logger lock-free para console/logcat
│   ├── ecs/
│   │   ├── RegistrySoA.hpp                 # ECS DOD estrito (Structure of Arrays) + JobSystem multithread
│   │   └── Components.hpp                  # Transform, MeshBatch, SpriteBatch, RigidBody, AudioSource
│   ├── rhi/
│   │   ├── IGraphicsDevice.hpp             # Abstração RHI direta (CommandLists MT, Instancing, Bindless, Culling)
│   │   └── RHIResources.hpp                # Handles opacos 64-bit e BindlessTexIndex
│   ├── audio/
│   │   └── AudioEngine.hpp                 # Thread dedicada + LockFreeRingBuffer + WASAPI / AAudio / OpenSL ES
│   └── exporters/
│       └── BuildExporter.hpp               # Dead Code Stripping (2D vs 3D) + empacotador .pak + CMake/Gradle
│
├── src/
│   ├── core/                               # Alocadores, JobSystem, VFS e leitor .pak (KPAK)
│   ├── ecs/                                # Sistemas paralelos (Physics2D/3D, SpatialCulling, Animation)
│   ├── rhi/
│   │   ├── vulkan/                         # Backend primário Windows & Android (Bindless + MDI + VkSurfaceKHR)
│   │   ├── dx12/                           # Backend Windows 10/11 (Descriptor Heaps Bindless + ExecuteIndirect)
│   │   ├── opengl46/                       # Fallback Desktop OpenGL 4.6 (AZDO / MultiDrawIndirect)
│   │   └── gles32/                         # Fallback Android compatibilidade (OpenGL ES 3.2 + EGL)
│   ├── audio/
│   │   ├── wasapi/                         # Windows IAudioClient3 baixa latência
│   │   ├── aaudio/                         # Android AAudioStream_Builder baixa latência
│   │   └── opensles/                       # Android OpenSL ES fallback + decoder streaming OGG/WAV
│   ├── runtime/
│   │   └── StandaloneEntry.cpp             # Bootstrap enxuto do jogo exportado sem ImGui
│   ├── editor/                             # Compilado APENAS quando KODA_ENABLE_EDITOR=ON
│   │   ├── EditorMain.cpp                  # Dear ImGui + Docking + Play em memória compartilhada
│   │   ├── ViewportPanel.cpp               # Render target compartilhado com o Runtime
│   │   └── ExportWizardPanel.cpp           # Análise 2D/3D + Dead Code Stripping + Geração .pak/.exe/APK
│   └── exporters/
│       ├── PakPacker.cpp                   # Serialização binária .pak (TOC + blocos alinhados)
│       ├── WindowsCMakeExporter.cpp        # Emite projeto CMake limpo para .exe nativo
│       └── AndroidStudioExporter.cpp       # Emite projeto Gradle/NDK/Kotlin pronto para Android Studio
│
├── templates/android/                      # Template Gradle + Kotlin + JNI para Android Studio
│   ├── build.gradle.kts
│   ├── app/src/main/cpp/JniBridge.cpp      # ANativeWindow_fromSurface -> RHI Vulkan / GLES 3.2
│   └── app/src/main/kotlin/com/koda/engine/KodaSurfaceActivity.kt
│
└── external/                               # Dependências gerenciadas (sem overhead de GC)
    ├── imgui/                              # Dear ImGui (branch docking)
    ├── vma/                                # Vulkan Memory Allocator
    └── stb/                                # Decodificadores leves (PNG/OGG/WAV)
```
