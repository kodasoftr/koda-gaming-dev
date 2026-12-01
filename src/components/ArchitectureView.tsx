import React, { useState } from 'react';
import { Folder, FileCode } from 'lucide-react';

type PriorityTier = 'All' | 'P0' | 'P1' | 'P2' | 'P3';

interface DirectoryNode {
  path: string;
  layer: string;
  role: string;
  files: string[];
}

const DIRECTORY_GUIDE: DirectoryNode[] = [
  {
    path: '/include/koda/core/ & /ecs/',
    layer: 'Core Zero-Overhead & ECS SoA (C++20)',
    role: 'Alocadores Arena/Linear e Pool<T> sem fragmentação, GameLoop com fixed timestep determinístico + Play in-memory, ECS estrito em Structure of Arrays (SoA) e JobSystem multithread.',
    files: ['core/Allocators.hpp', 'core/GameLoop.hpp', 'core/Guid.hpp', 'ecs/RegistrySoA.hpp', 'ecs/Components.hpp'],
  },
  {
    path: '/include/koda/rhi/ & /src/rhi/',
    layer: 'Motor Gráfico RHI Direto (Vulkan / DX12 / GL)',
    role: 'Abstração GPU sem intermediários pesados: Vulkan e DirectX 12 no Windows (fallback OpenGL 4.6), Vulkan e OpenGL ES 3.2 no Android. Instanced Rendering automático, Frustum Culling, Bindless Textures e CommandLists MT.',
    files: ['rhi/IGraphicsDevice.hpp', 'vulkan/VkDevice.cpp', 'dx12/DX12Device.cpp', 'opengl46/GL46Device.cpp', 'gles32/GLES32Device.cpp'],
  },
  {
    path: '/include/koda/audio/ & /src/audio/',
    layer: 'Áudio de Baixa Latência (Lock-Free)',
    role: 'Thread dedicada de alta prioridade com LockFreeRingBuffer SPSC, backends WASAPI (Windows) e AAudio / OpenSL ES (Android), streaming OGG/WAV em disco, mixagem espacial 3D e pool de SFX na RAM.',
    files: ['audio/AudioEngine.hpp', 'wasapi/WasapiBackend.cpp', 'aaudio/AAudioBackend.cpp', 'opensles/OpenSLBackend.cpp'],
  },
  {
    path: '/src/editor/',
    layer: 'Editor Imediato (Dear ImGui + Docking)',
    role: 'Separado estritamente do Runtime (compilado apenas com KODA_ENABLE_EDITOR=ON). O botão Play executa o Runtime diretamente na memória compartilhada sem recompilar binários.',
    files: ['EditorMain.cpp', 'ViewportPanel.cpp', 'HierarchyPanel.cpp', 'InspectorPanel.cpp', 'ExportWizardPanel.cpp'],
  },
  {
    path: '/include/koda/exporters/ & /templates/android/',
    layer: 'Exportação com Stripping, .pak & Android NDK/JNI',
    role: 'Analisa se o jogo é 2D ou 3D para aplicar Dead Code Stripping, empacota assets em .pak (KPAK) e gera projetos CMake Windows (.exe) ou Android Studio (Gradle + NDK + Kotlin SurfaceView + ANativeWindow).',
    files: ['exporters/BuildExporter.hpp', 'PakPacker.cpp', 'android/KodaSurfaceActivity.kt', 'android/JniBridge.cpp'],
  },
  {
    path: '/cmake/ & /CMakeLists.txt',
    layer: 'Build CMake C++20 & Cross-Compilation',
    role: 'CMakeLists.txt raiz em C++20 configurando o Editor Windows (.exe) com AVX2/LTCG e cross-compilation direta para Android NDK arm64-v8a com -DKODA_STRIP_2D / -DKODA_STRIP_3D.',
    files: ['CMakeLists.txt', 'cmake/toolchain-android.cmake', 'cmake/toolchain-ios.cmake', 'cmake/toolchain-linux.cmake'],
  },
];

interface RoadmapItem {
  priority: 'P0' | 'P1' | 'P2' | 'P3';
  module: string;
  scope: string;
  complexity: 'Baixa' | 'Média' | 'Alta';
  reference: string;
  status: string;
}

const ROADMAP: RoadmapItem[] = [
  { priority: 'P0', module: 'Core Zero-Overhead (C++20)', scope: 'ArenaAllocator linear, PoolAllocator<T> slab O(1) e GameLoop fixed/variable timestep', complexity: 'Alta', reference: 'Allocators.hpp', status: 'Implementado' },
  { priority: 'P0', module: 'ECS Estrito em SoA + Jobs', scope: 'Arrays contíguos Structure of Arrays (L1/L2 friendly) + JobSystem std::jthread paralelo', complexity: 'Alta', reference: 'RegistrySoA.hpp', status: 'Implementado' },
  { priority: 'P0', module: 'RHI Vulkan / DX12 / GLES3.2', scope: 'CommandLists MT, Bindless Textures, Frustum Culling CPU/GPU e Instanced Rendering', complexity: 'Alta', reference: 'IGraphicsDevice.hpp', status: 'Implementado' },
  { priority: 'P0', module: 'Áudio Lock-Free (WASAPI / AAudio)', scope: 'Thread dedicada, SPSC Ring Buffer, streaming OGG/WAV e mixagem espacial 3D', complexity: 'Alta', reference: 'AudioEngine.hpp', status: 'Implementado' },
  { priority: 'P1', module: 'Editor ImGui + Play In-Memory', scope: 'Separação Editor/Runtime; botão Play executa Runtime na memória compartilhada', complexity: 'Média', reference: 'GameLoop.hpp', status: 'Implementado' },
  { priority: 'P1', module: 'Dead Code Stripping & .pak', scope: 'Análise 2D vs 3D remove shaders/física ociosos; empacotador binário KPAK', complexity: 'Média', reference: 'BuildExporter.hpp', status: 'Implementado' },
  { priority: 'P1', module: 'Android Studio NDK + Kotlin JNI', scope: 'KodaSurfaceActivity.kt envia Surface -> ANativeWindow_fromSurface -> Vulkan/GLES3.2', complexity: 'Alta', reference: 'JniBridge.cpp', status: 'Implementado' },
  { priority: 'P2', module: 'Windows .EXE (MSVC / Kotlin)', scope: 'Projeto CMake limpo para MSVC C++20/AVX2 ou bridge kotlinc-native mingwX64', complexity: 'Média', reference: 'CMakeLists.txt', status: 'Implementado' },
];

export const ArchitectureView: React.FC = () => {
  const [filter, setFilter] = useState<PriorityTier>('All');
  const [selectedDir, setSelectedDir] = useState<DirectoryNode>(DIRECTORY_GUIDE[0]);

  const rows = ROADMAP.filter((r) => filter === 'All' || r.priority === filter);

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-8">
      <section className="space-y-2 pb-5 border-b border-white/[0.08]">
        <p className="text-xs text-slate-400">
          Arquitetura C++17 · ECS + RHI + Compilador Visual Studio / Kotlin + KMP Android & iOS
        </p>
        <h1 className="font-display text-2xl font-semibold text-white tracking-tight text-balance max-w-3xl">
          Estrutura de Diretórios e Módulos da Engine
        </h1>
        <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">
          Separação modular entre interfaces públicas (<code className="text-slate-200">/include</code>), implementações nativas (<code className="text-slate-200">/src</code>), módulos multiplataforma (<code className="text-slate-200">/shared</code>) e toolchains (<code className="text-slate-200">/cmake</code>).
        </p>
      </section>

      {/* Guia Interativo de Diretórios */}
      <section className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-4">
        <div className="bg-[#11141B] border border-white/[0.08] rounded-lg p-3 space-y-1">
          <div className="px-2 py-1 text-xs font-display font-semibold text-slate-400">
            Árvore do Projeto KodaGameDev/
          </div>
          {DIRECTORY_GUIDE.map((node) => (
            <button
              key={node.path}
              onClick={() => setSelectedDir(node)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-left text-xs transition-colors ${
                selectedDir.path === node.path
                  ? 'bg-blue-600/20 text-white border border-blue-500/40'
                  : 'text-slate-300 hover:bg-white/[0.04] border border-transparent'
              }`}
            >
              <Folder className="w-4 h-4 shrink-0 text-blue-400" />
              <div className="min-w-0">
                <div className="font-mono font-medium truncate">{node.path}</div>
                <div className="text-[11px] text-slate-400 truncate">{node.layer}</div>
              </div>
            </button>
          ))}
        </div>

        <div className="bg-[#11141B] border border-white/[0.08] rounded-lg p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-2.5">
            <div className="text-xs font-mono text-blue-400">{selectedDir.path}</div>
            <h2 className="font-display text-xl font-semibold text-white">{selectedDir.layer}</h2>
            <p className="text-sm text-slate-300 leading-relaxed">{selectedDir.role}</p>
          </div>

          <div className="space-y-2 pt-4 border-t border-white/[0.08]">
            <div className="text-xs font-medium text-slate-400">Arquivos e Subpastas Principais</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {selectedDir.files.map((f) => (
                <div
                  key={f}
                  className="flex items-center gap-2 px-3 py-2 rounded-md bg-[#090B0F] border border-white/[0.08] font-mono text-xs text-slate-200"
                >
                  <FileCode className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="truncate">{f}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Regra de Dependência */}
      <section className="bg-[#11141B] border border-white/[0.08] rounded-lg p-5 space-y-2">
        <h3 className="font-display text-sm font-semibold text-white">
          Regra de Dependência entre Módulos (ECS & RHI)
        </h3>
        <p className="text-sm text-slate-400 leading-relaxed">
          <span className="font-mono text-slate-200">core</span> é independente;{' '}
          <span className="font-mono text-slate-200">ecs</span> armazena apenas{' '}
          <span className="font-mono text-slate-200">Guid</span> de malhas/texturas;{' '}
          <span className="font-mono text-slate-200">rhi</span> isola DirectX 11, WebGPU, Vulkan e Metal atrás de{' '}
          <span className="font-mono text-slate-200">IRHIDevice</span>; e{' '}
          <span className="font-mono text-slate-200">shared (KMP)</span> unifica a lógica para Windows (.exe), Android e iOS.
        </p>
      </section>

      {/* Matriz P0-P3 */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-xl font-semibold text-white">
            Matriz de Subsistemas (P0 a P3)
          </h2>
          <div className="flex items-center gap-1 p-1 bg-[#11141B] border border-white/[0.08] rounded-md">
            {(['All', 'P0', 'P1', 'P2', 'P3'] as PriorityTier[]).map((tier) => (
              <button
                key={tier}
                onClick={() => setFilter(tier)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  filter === tier ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {tier === 'All' ? 'Todos' : tier}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-[#11141B] border border-white/[0.08] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-white/[0.08] text-xs text-slate-400 bg-[#161A23]">
                  <th className="py-3 px-4 font-medium">Prioridade</th>
                  <th className="py-3 px-4 font-medium">Módulo</th>
                  <th className="py-3 px-4 font-medium">Escopo Técnico</th>
                  <th className="py-3 px-4 font-medium">Complexidade</th>
                  <th className="py-3 px-4 font-medium">Referência</th>
                  <th className="py-3 px-4 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {rows.map((row) => (
                  <tr key={row.module} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-mono text-xs text-blue-400 tabular-nums">{row.priority}</td>
                    <td className="py-3 px-4 font-medium text-white whitespace-nowrap">{row.module}</td>
                    <td className="py-3 px-4 text-slate-300 text-xs">{row.scope}</td>
                    <td className="py-3 px-4 text-slate-400 text-xs whitespace-nowrap">{row.complexity}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-400 whitespace-nowrap">{row.reference}</td>
                    <td className="py-3 px-4 text-xs text-emerald-400 whitespace-nowrap">{row.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
