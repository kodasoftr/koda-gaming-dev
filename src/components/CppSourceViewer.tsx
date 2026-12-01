import React, { useEffect, useState } from 'react';
import { Copy, Check, Download, Search, FileCode } from 'lucide-react';

interface SourceFileEntry {
  id: string;
  label: string;
  path: string;
  downloadName: string;
  description: string;
}

const SOURCE_FILES: SourceFileEntry[] = [
  {
    id: 'cmake',
    label: 'CMakeLists.txt (C++20)',
    path: '/engine/CMakeLists.txt',
    downloadName: 'CMakeLists.txt',
    description: 'Raiz C++20: Editor Windows (.exe) + Cross-Compile Android NDK + Dead Code Stripping 2D/3D',
  },
  {
    id: 'gameloop',
    label: 'include/koda/core/GameLoop.hpp',
    path: '/engine/include/koda/core/GameLoop.hpp',
    downloadName: 'GameLoop.hpp',
    description: 'Game Loop C++20 com Fixed Timestep (Física), Variable Interpolado (Render) e Play In-Memory',
  },
  {
    id: 'allocators',
    label: 'include/koda/core/Allocators.hpp',
    path: '/engine/include/koda/core/Allocators.hpp',
    downloadName: 'Allocators.hpp',
    description: 'Alocadores Zero-Overhead: ArenaAllocator (linear) e PoolAllocator<T> (slab O(1))',
  },
  {
    id: 'ecs',
    label: 'include/koda/ecs/RegistrySoA.hpp',
    path: '/engine/include/koda/ecs/RegistrySoA.hpp',
    downloadName: 'RegistrySoA.hpp',
    description: 'ECS DOD estrito (Structure of Arrays) + JobSystem multithread paralelo',
  },
  {
    id: 'rhi',
    label: 'include/koda/rhi/IGraphicsDevice.hpp',
    path: '/engine/include/koda/rhi/IGraphicsDevice.hpp',
    downloadName: 'IGraphicsDevice.hpp',
    description: 'Interface RHI direta (Vulkan/DX12/GL4.6/GLES3.2), Bindless, Frustum Culling e CommandLists MT',
  },
  {
    id: 'audio',
    label: 'include/koda/audio/AudioEngine.hpp',
    path: '/engine/include/koda/audio/AudioEngine.hpp',
    downloadName: 'AudioEngine.hpp',
    description: 'Áudio baixa latência (WASAPI/AAudio/OpenSL ES), Lock-free Ring Buffer e Mixagem Espacial 3D',
  },
  {
    id: 'exporter',
    label: 'include/koda/exporters/BuildExporter.hpp',
    path: '/engine/include/koda/exporters/BuildExporter.hpp',
    downloadName: 'BuildExporter.hpp',
    description: 'Dead Code Stripping 2D/3D + formato binário .pak (KPAK) + gerador CMake/Android Studio',
  },
  {
    id: 'core_cpp',
    label: 'src/core/CoreSubsystem.cpp',
    path: '/engine/src/core/CoreSubsystem.cpp',
    downloadName: 'CoreSubsystem.cpp',
    description: 'Leitor binário zero-copy .pak (KPAK) e utilitários do núcleo C++20',
  },
  {
    id: 'rhi_cpp',
    label: 'src/rhi/RHIDeviceImpl.cpp',
    path: '/engine/src/rhi/RHIDeviceImpl.cpp',
    downloadName: 'RHIDeviceImpl.cpp',
    description: 'Backends Vulkan, DirectX 12, OpenGL 4.6, OpenGL ES 3.2, Frustum Culling e CommandLists MT',
  },
  {
    id: 'audio_cpp',
    label: 'src/audio/AudioBackends.cpp',
    path: '/engine/src/audio/AudioBackends.cpp',
    downloadName: 'AudioBackends.cpp',
    description: 'Backends nativos WASAPI (Windows), AAudio / OpenSL ES (Android) e DiskStreamDecoder',
  },
  {
    id: 'exporter_cpp',
    label: 'src/exporters/PakAndProjectExporter.cpp',
    path: '/engine/src/exporters/PakAndProjectExporter.cpp',
    downloadName: 'PakAndProjectExporter.cpp',
    description: 'Empacotador .pak (KPAK) + geradores CMake Windows (.exe) e Gradle/NDK Android Studio',
  },
  {
    id: 'editor_cpp',
    label: 'src/editor/EditorMain.cpp',
    path: '/engine/src/editor/EditorMain.cpp',
    downloadName: 'EditorMain.cpp',
    description: 'Host Dear ImGui com Play em memória compartilhada conectado ao Runtime C++20',
  },
  {
    id: 'android_kt',
    label: 'android/KodaSurfaceActivity.kt',
    path: '/engine/android/KodaSurfaceActivity.kt',
    downloadName: 'KodaSurfaceActivity.kt',
    description: 'Camada Kotlin Android Studio (SurfaceView + Touch/Sensores + passagem de Surface ao JNI)',
  },
  {
    id: 'android_jni',
    label: 'android/JniBridge.cpp',
    path: '/engine/android/JniBridge.cpp',
    downloadName: 'JniBridge.cpp',
    description: 'Ponte C++20 JNI (ANativeWindow_fromSurface -> RHI Vulkan/GLES3.2 + AAudio)',
  },
  {
    id: 'cpp',
    label: 'koda_game_dev.cpp',
    path: '/engine/koda_game_dev.cpp',
    downloadName: 'koda_game_dev.cpp',
    description: 'Editor ImGui completo em arquivo único com viewport, gizmos, rigs e exportação',
  },
  {
    id: 'android',
    label: 'cmake/toolchain-android.cmake',
    path: '/engine/cmake/toolchain-android.cmake',
    downloadName: 'toolchain-android.cmake',
    description: 'Toolchain Android NDK arm64-v8a (API 28+, Vulkan/GLES 3.2, AAudio, JNI)',
  },
  {
    id: 'ios',
    label: 'cmake/toolchain-ios.cmake',
    path: '/engine/cmake/toolchain-ios.cmake',
    downloadName: 'toolchain-ios.cmake',
    description: 'Toolchain Apple iOS arm64 (Metal / WebGPU) para KMP XCFramework',
  },
  {
    id: 'linux',
    label: 'cmake/toolchain-linux.cmake',
    path: '/engine/cmake/toolchain-linux.cmake',
    downloadName: 'toolchain-linux.cmake',
    description: 'Toolchain para compilação nativa Linux + empacotamento .AppImage',
  },
  {
    id: 'guide',
    label: 'docs/ARCHITECTURE_DIRECTORY_GUIDE.md',
    path: '/engine/ARCHITECTURE_DIRECTORY_GUIDE.md',
    downloadName: 'ARCHITECTURE_DIRECTORY_GUIDE.md',
    description: 'Árvore de diretórios completa separando Core, RHI, Audio, Editor e Exporters',
  },
];

export const CppSourceViewer: React.FC = () => {
  const [selectedId, setSelectedId] = useState<string>('cpp');
  const [contents, setContents] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const activeFile = SOURCE_FILES.find((f) => f.id === selectedId) ?? SOURCE_FILES[0];

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all(
      SOURCE_FILES.map(async (file) => {
        const res = await fetch(file.path);
        if (!res.ok) throw new Error(`Falha ao carregar ${file.label}`);
        return [file.id, await res.text()] as const;
      })
    )
      .then((entries) => {
        if (cancelled) return;
        const map: Record<string, string> = {};
        for (const [k, v] of entries) map[k] = v;
        setContents(map);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Erro ao carregar arquivos fonte.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const code = contents[activeFile.id] ?? '';
  const lines = code.split('\n');
  const trimmedSearch = search.trim().toLowerCase();

  const matchingLines = trimmedSearch
    ? lines
        .map((text, idx) => ({ num: idx + 1, text }))
        .filter((l) => l.text.toLowerCase().includes(trimmedSearch))
    : lines.map((text, idx) => ({ num: idx + 1, text }));

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.downloadName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1360px] mx-auto px-6 py-6 space-y-5">
      <div className="bg-[#11141B] border border-white/[0.08] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-lg font-semibold text-white">
              Código-Fonte Nativo & Toolchains Multiplataforma
            </h1>
            <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
              {activeFile.description} · {lines.length} linhas
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleCopy}
              disabled={!code}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copiado' : 'Copiar código'}
            </button>
            <button
              onClick={handleDownload}
              disabled={!code}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar {activeFile.downloadName}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 bg-[#090B0F] border border-white/[0.08] rounded-md p-3.5 font-mono text-[11px] text-slate-300">
          <div className="space-y-1">
            <div className="text-slate-500">Windows .EXE (Visual Studio 2022):</div>
            <div className="truncate">cmake -B build-win -G "Visual Studio 17 2022" -A x64 -DKODA_FETCH_IMGUI=ON</div>
          </div>
          <div className="space-y-1">
            <div className="text-slate-500">Windows .EXE (Compilador Kotlin):</div>
            <div className="truncate">kotlinc-native KodaWindowsApp.kt -target mingw_x64 -o Koda.exe</div>
          </div>
          <div className="space-y-1">
            <div className="text-slate-500">Android + iOS (Android Studio KMP) / WebGPU:</div>
            <div className="truncate">gradlew :androidApp:assembleRelease :shared:assembleXCFramework</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[270px_1fr] gap-4">
        <aside className="bg-[#11141B] border border-white/[0.08] rounded-lg p-3 space-y-1 h-fit">
          <p className="px-2 py-1 font-display text-xs font-semibold text-slate-400">
            Arquivos da Engine
          </p>
          {SOURCE_FILES.map((file) => (
            <button
              key={file.id}
              onClick={() => setSelectedId(file.id)}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-left text-xs transition-colors ${
                file.id === selectedId
                  ? 'bg-blue-600/20 text-white border border-blue-500/40'
                  : 'text-slate-300 hover:bg-white/[0.04] border border-transparent'
              }`}
            >
              <FileCode className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              <span className="font-mono truncate">{file.label}</span>
            </button>
          ))}
        </aside>

        <div className="bg-[#11141B] border border-white/[0.08] rounded-lg flex flex-col min-h-[560px] max-h-[72vh]">
          <div className="flex items-center justify-between gap-4 px-4 py-2.5 border-b border-white/[0.08]">
            <span className="font-mono text-xs text-slate-300">{activeFile.label}</span>
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar símbolo ou função..."
                className="w-full bg-[#090B0F] border border-white/10 rounded-md pl-8 pr-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-auto p-3 font-mono text-xs leading-relaxed bg-[#090B0F]">
            {loading ? (
              <div className="space-y-2 p-2">
                <div className="h-4 w-3/4 bg-white/5 rounded" />
                <div className="h-4 w-1/2 bg-white/5 rounded" />
                <div className="h-4 w-5/6 bg-white/5 rounded" />
              </div>
            ) : error ? (
              <p className="text-red-400 p-2">{error}</p>
            ) : (
              <table className="w-full border-collapse">
                <tbody>
                  {matchingLines.map((line) => (
                    <tr key={line.num} className="hover:bg-white/[0.03]">
                      <td className="select-none pr-4 text-right text-slate-600 w-12 align-top tabular-nums">
                        {line.num}
                      </td>
                      <td className="text-slate-200 whitespace-pre">{line.text || ' '}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
