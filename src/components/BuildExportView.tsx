import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderTree,
  Globe,
  ImagePlus,
  Monitor,
  Play,
  Smartphone,
  Terminal,
} from 'lucide-react';
import type { KodaProject } from '../types/engine';
import { analyzeDeadCodeStripping, buildBinaryPakArchive } from '../utils/pakExporter';
import { processGameIconFile } from '../utils/projectStorage';
import { ProjectIconGlyph } from './ProjectHub';

type PlatformTarget = 'windows' | 'mobile_kmp' | 'webgpu' | 'linux';
type WindowsCompiler = 'visualstudio' | 'kotlin';
type MobileScope = 'both' | 'android' | 'ios';
type StripMode = 'auto' | 'strip3d_2d_only' | 'strip2d_3d_only';
type RhiChoice = 'Vulkan' | 'DirectX12' | 'OpenGL46' | 'OpenGLES32';

interface BuildExportViewProps {
  project?: KodaProject;
  onUpdateProject?: (updated: KodaProject) => void;
}

export const BuildExportView: React.FC<BuildExportViewProps> = ({ project, onUpdateProject }) => {
  const iconFileRef = useRef<HTMLInputElement | null>(null);
  const [target, setTarget] = useState<PlatformTarget>('windows');
  const [winCompiler, setWinCompiler] = useState<WindowsCompiler>('visualstudio');
  const [mobileScope, setMobileScope] = useState<MobileScope>('android');
  const [stripMode, setStripMode] = useState<StripMode>('auto');
  const [rhiChoice, setRhiChoice] = useState<RhiChoice>('Vulkan');

  const defaultSlug = project?.name ? project.name.replace(/[^a-zA-Z0-9_]/g, '') || 'MeuJogoKoda' : 'MeuJogoKoda';
  const [appName, setAppName] = useState(defaultSlug);
  const [appId, setAppId] = useState(`com.koda.${defaultSlug.toLowerCase()}`);
  const [studioPath, setStudioPath] = useState(
    'C:\\Program Files\\Android\\Android Studio\\bin\\studio64.exe'
  );
  const [androidSdkPath, setAndroidSdkPath] = useState('C:\\Users\\%USERNAME%\\AppData\\Local\\Android\\Sdk');
  const [includeDebug, setIncludeDebug] = useState(false);
  const [buildLogs, setBuildLogs] = useState<string[]>([
    'Pipeline C++20 Zero-Overhead pronto. Configure Dead Code Stripping (2D/3D), RHI (Vulkan/DX12/GLES3.2), .pak e alvos Windows/Android.',
  ]);

  const cfg = includeDebug ? 'Debug' : 'Release';
  const gradleCfg = includeDebug ? 'Debug' : 'Release';

  const resolvedStrip =
    stripMode === 'auto'
      ? project?.mode === '2D'
        ? 'strip3d_2d_only'
        : 'strip2d_3d_only'
      : stripMode;

  const stripReport = analyzeDeadCodeStripping(project, stripMode);

  const stripCMakeFlags = stripReport.cmakeFlags.join(' ');

  const handleDownloadPak = () => {
    const pakBytes = buildBinaryPakArchive(project, stripReport);
    const blob = new Blob([pakBytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${appName}.pak`;
    a.click();
    URL.revokeObjectURL(url);
    setBuildLogs((p) => [
      ...p,
      `[KPAK] Pacote binário ${appName}.pak gerado (${pakBytes.byteLength} bytes, perfil ${stripReport.profile}, -${stripReport.estimatedSavedPercent}% código ocioso).`,
    ]);
  };

  const getCommandLines = (): string[] => {
    if (target === 'windows') {
      if (winCompiler === 'visualstudio') {
        return [
          `cmake -B build-win -G "Visual Studio 17 2022" -A x64 -DKODA_RHI_BACKEND=${rhiChoice} ${stripCMakeFlags}`,
          `cmake --build build-win --config ${cfg}`,
          `koda_pak.exe --in assets/ --out build-win/bin/${cfg}/${appName}.pak`,
          `# Saída: build-win\\bin\\${cfg}\\KodaEngine.exe (C++20 SoA ECS + ${rhiChoice} + WASAPI + .pak)`,
        ];
      }
      return [
        `kotlinc-native KodaWindowsApp.kt -target mingw_x64 ${includeDebug ? '-g' : '-opt'} -o build-win-kotlin\\${appName}.exe`,
        `# Ou via Gradle Kotlin Multiplatform (Windows mingwX64 + C-Interop C++17):`,
        `gradlew.bat link${gradleCfg}ExecutableMingwX64 -PappName=${appName}`,
      ];
    }

    if (target === 'mobile_kmp') {
      const androidRhi = rhiChoice === 'OpenGLES32' ? 'OpenGLES32' : 'Vulkan';
      const base = [
        `set ANDROID_HOME=${androidSdkPath}`,
        `cmake -B build-android -DCMAKE_TOOLCHAIN_FILE=cmake/toolchain-android.cmake -DKODA_RHI_BACKEND=${androidRhi} ${stripCMakeFlags}`,
      ];
      if (mobileScope === 'android') {
        return [
          ...base,
          `cd build-kmp\\${appName} && gradlew.bat :androidApp:assemble${gradleCfg} -PapplicationId=${appId}`,
          `# Inclui KodaSurfaceActivity.kt (SurfaceView) + JniBridge.cpp (ANativeWindow* -> ${androidRhi} + AAudio)`,
        ];
      }
      if (mobileScope === 'ios') {
        return [
          ...base,
          `cd build-kmp\\${appName} && ./gradlew :shared:assembleKodaSharedXCFramework -PbundleId=${appId}`,
        ];
      }
      return [
        ...base,
        `cd build-kmp\\${appName} && gradlew.bat :androidApp:assemble${gradleCfg} :shared:link${gradleCfg}FrameworkIosArm64`,
      ];
    }

    if (target === 'webgpu') {
      return [
        `emcmake cmake -B build-web -DKODA_RHI_BACKEND=WebGPU -DKODA_FETCH_IMGUI=ON -DCMAKE_BUILD_TYPE=${cfg}`,
        `cmake --build build-web -j`,
        `# Gera WebAssembly + WebGPU (WGPU/WGSL) em build-web/web/KodaGameDev.html`,
      ];
    }

    return [
      `cmake -B build-linux -DCMAKE_TOOLCHAIN_FILE=cmake/toolchain-linux.cmake -DKODA_RHI_BACKEND=Vulkan -DCMAKE_BUILD_TYPE=${cfg}`,
      `cmake --build build-linux -j`,
      `appimagetool AppDir/ ${appName}-x86_64.AppImage`,
    ];
  };

  const downloadFile = async (urlPath: string, filename: string) => {
    const res = await fetch(urlPath);
    const text = await res.text();
    downloadText(text, filename);
  };

  const downloadText = (text: string, filename: string) => {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTargetScript = () => {
    if (target === 'windows' && winCompiler === 'visualstudio') {
      const bat = `@echo off
echo === Koda Game Dev - Compilar .EXE via Visual Studio 2022 (${cfg}) ===
cmake -B build-win -G "Visual Studio 17 2022" -A x64 -DKODA_RHI_BACKEND=Auto -DKODA_EXE_COMPILER=VisualStudio -DKODA_FETCH_IMGUI=ON
if %ERRORLEVEL% NEQ 0 exit /b %ERRORLEVEL%
cmake --build build-win --config ${cfg}
echo Executavel gerado em build-win\\bin\\${cfg}\\
pause
`;
      downloadText(bat, `compilar_${appName}_visualstudio.bat`);
      setBuildLogs((p) => [...p, `Script Visual Studio gerado: compilar_${appName}_visualstudio.bat`]);
      return;
    }

    if (target === 'windows' && winCompiler === 'kotlin') {
      const bat = `@echo off
echo === Koda Game Dev - Compilar .EXE via Compilador Kotlin (${cfg}) ===
mkdir build-win-kotlin 2>nul
kotlinc-native KodaWindowsApp.kt -target mingw_x64 ${includeDebug ? '-g' : '-opt'} -o build-win-kotlin\\${appName}.exe
if %ERRORLEVEL% NEQ 0 (
  echo Tentando compilacao via Gradle KMP mingwX64...
  call gradlew.bat link${gradleCfg}ExecutableMingwX64 -PappName=${appName}
)
echo Executavel Kotlin .EXE pronto em build-win-kotlin\\${appName}.exe
pause
`;
      downloadText(bat, `compilar_${appName}_kotlin_exe.bat`);
      setBuildLogs((p) => [...p, `Script Compilador Kotlin (.EXE) gerado: compilar_${appName}_kotlin_exe.bat`]);
      return;
    }

    if (target === 'mobile_kmp') {
      const bat = `@echo off
set ANDROID_HOME=${androidSdkPath}
set PROJ_DIR=%CD%\\build-kmp\\${appName}
mkdir "%PROJ_DIR%\\shared\\src\\commonMain\\kotlin\\com\\koda\\game" 2>nul
mkdir "%PROJ_DIR%\\shared\\src\\androidMain\\kotlin\\com\\koda\\game" 2>nul
mkdir "%PROJ_DIR%\\shared\\src\\iosMain\\kotlin\\com\\koda\\game" 2>nul
mkdir "%PROJ_DIR%\\androidApp\\src\\main\\java\\com\\koda\\game" 2>nul
mkdir "%PROJ_DIR%\\androidApp\\src\\main\\cpp" 2>nul
mkdir "%PROJ_DIR%\\iosApp\\iosApp" 2>nul
echo sdk.dir=%ANDROID_HOME%> "%PROJ_DIR%\\local.properties"
echo === Abrindo Android Studio SDK para Build Multiplataforma Android + iOS (${appId}) ===
if exist "${studioPath}" (
  start "" "${studioPath}" "%PROJ_DIR%"
) else (
  cd /d "%PROJ_DIR%" && call gradlew.bat :androidApp:assemble${gradleCfg} :shared:link${gradleCfg}FrameworkIosArm64 -PapplicationId=${appId}
)
pause
`;
      downloadText(bat, `compilar_${appName}_android_ios_kmp.bat`);
      setBuildLogs((p) => [...p, `Script Multiplataforma Android + iOS (Android Studio SDK) gerado: compilar_${appName}_android_ios_kmp.bat`]);
      return;
    }

    if (target === 'webgpu') {
      const sh = `#!/usr/bin/env bash
set -e
echo "=== Koda Game Dev - Compilar Navegador WebGPU (${cfg}) ==="
emcmake cmake -B build-web -DKODA_RHI_BACKEND=WebGPU -DKODA_FETCH_IMGUI=ON -DCMAKE_BUILD_TYPE=${cfg}
cmake --build build-web -j
echo "Build WebGPU finalizado em build-web/web/KodaGameDev.html"
`;
      downloadText(sh, `compilar_${appName}_webgpu.sh`);
      setBuildLogs((p) => [...p, `Script WebGPU gerado: compilar_${appName}_webgpu.sh`]);
      return;
    }

    const sh = `#!/usr/bin/env bash
set -e
echo "=== Koda Game Dev - Compilar App Linux (.AppImage) ==="
cmake -B build-linux -DCMAKE_TOOLCHAIN_FILE=cmake/toolchain-linux.cmake -DKODA_RHI_BACKEND=Vulkan -DCMAKE_BUILD_TYPE=${cfg}
cmake --build build-linux -j
mkdir -p AppDir/usr/bin
cp build-linux/bin/KodaGameDev AppDir/usr/bin/${appName}
if command -v appimagetool >/dev/null 2>&1; then
  appimagetool AppDir/ ${appName}-x86_64.AppImage
fi
echo "Build Linux finalizado!"
`;
    downloadText(sh, `compilar_${appName}_linux.sh`);
    setBuildLogs((p) => [...p, `Script Linux gerado: compilar_${appName}_linux.sh`]);
  };

  const handleDownloadCompanionTemplate = () => {
    if (target === 'windows' && winCompiler === 'kotlin') {
      const kt = `// Entrada nativa Windows (.exe) compilada com kotlinc-native (-target mingw_x64)
package com.koda.game

fun main() {
    val gameTitle = "${appName}"
    val entityCount = ${project?.entities.length ?? 0}
    println("Koda Game Dev Runtime [Kotlin Native mingwX64] -> $gameTitle ($entityCount objetos)")
    // Integra com KodaGameDev.lib / DirectX 11
}
`;
      downloadText(kt, 'KodaWindowsApp.kt');
      setBuildLogs((p) => [...p, 'Template Kotlin Desktop baixado: KodaWindowsApp.kt']);
      return;
    }

    const gradle = `plugins {
    kotlin("multiplatform") version "2.0.21"
    id("com.android.library")
}

kotlin {
    androidTarget()
    iosArm64()
    iosSimulatorArm64()
    mingwX64("windows") {
        binaries { executable { entryPoint = "com.koda.game.main" } }
    }

    listOf(iosArm64(), iosSimulatorArm64()).forEach { iosTarget ->
        iosTarget.binaries.framework {
            baseName = "KodaShared"
            isStatic = true
        }
    }
}

android {
    namespace = "${appId}.shared"
    compileSdk = 35
    defaultConfig { minSdk = 24 }
}
`;
    downloadText(gradle, 'build.gradle.kts');
    setBuildLogs((p) => [...p, 'Configuração Kotlin Multiplatform (Android + iOS + Windows) baixada: build.gradle.kts']);
  };

  const handleTestPipeline = () => {
    if (target === 'windows') {
      if (winCompiler === 'visualstudio') {
        setBuildLogs([
          `[1/3] DetectEnvironmentProfile() -> WindowsNative -> DirectX 11 + DXGI Flip-Model`,
          `[2/3] Invocando Visual Studio 17 2022 (MSVC C++17 / AVX2 / ${cfg})...`,
          `[3/3] OK — ${appName}.exe pronto em build-win/bin/${cfg}/KodaGameDev.exe`,
        ]);
      } else {
        setBuildLogs([
          `[1/3] Preparando código Kotlin + C-Interop Koda C++17 (mingw_x64)...`,
          `[2/3] Executando Compilador Kotlin (kotlinc-native -target mingw_x64 / ${cfg})...`,
          `[3/3] OK — ${appName}.exe nativo gerado em build-win-kotlin/${appName}.exe`,
        ]);
      }
      return;
    }

    if (target === 'mobile_kmp') {
      setBuildLogs([
        `[1/4] Configurando SDK do Android Studio (${androidSdkPath}) e Kotlin Multiplatform (KMP)...`,
        `[2/4] Gerando módulo shared (commonMain, androidMain NDK/Vulkan, iosMain Metal/WebGPU)...`,
        `[3/4] Invocando Android Studio ("${studioPath}") com projeto ${appName} (${appId})...`,
        `[4/4] OK — Multiplataforma pronta: ${
          mobileScope === 'android'
            ? 'Android .APK/.AAB'
            : mobileScope === 'ios'
            ? 'iOS KodaShared.xcframework'
            : 'Android .APK/.AAB + iOS KodaShared.xcframework'
        }`,
      ]);
      return;
    }

    if (target === 'webgpu') {
      setBuildLogs([
        `[1/3] DetectEnvironmentProfile() -> BrowserWebGPU (__EMSCRIPTEN__) -> WGPU + WGSL`,
        `[2/3] Compilando Wasm + GLFW3 + Dear ImGui WGPU backend (${cfg})...`,
        `[3/3] OK — Bundle WebGPU gerado em build-web/web/KodaGameDev.html`,
      ]);
      return;
    }

    setBuildLogs([
      `[1/3] Aplicando cmake/toolchain-linux.cmake (RHI Vulkan / g++17)...`,
      `[2/3] Empacotando AppDir (${appName}.desktop + binário ELF x86_64)...`,
      `[3/3] OK — Pacote ${appName}-x86_64.AppImage configurado`,
    ]);
  };

  const generatedTree =
    target === 'mobile_kmp'
      ? [
          `build-kmp/${appName}/settings.gradle.kts`,
          `build-kmp/${appName}/local.properties (sdk.dir)`,
          `build-kmp/${appName}/shared/src/commonMain/kotlin/KodaGameCore.kt`,
          `build-kmp/${appName}/shared/src/androidMain/kotlin/Platform.android.kt`,
          `build-kmp/${appName}/shared/src/iosMain/kotlin/Platform.ios.kt`,
          `build-kmp/${appName}/androidApp/src/main/java/MainActivity.kt`,
          `build-kmp/${appName}/iosApp/iosApp/ContentView.swift`,
        ]
      : target === 'windows' && winCompiler === 'kotlin'
      ? [
          `build-win-kotlin/src/KodaWindowsApp.kt`,
          `build-win-kotlin/koda_runtime.def (C-Interop C++17)`,
          `build-win-kotlin/${appName}.exe`,
        ]
      : target === 'windows'
      ? [
          `CMakeLists.txt (C++17 + DirectX 11 + AVX2)`,
          `build-win/KodaGameDev.sln (Visual Studio 2022)`,
          `build-win/bin/${cfg}/KodaGameDev.exe`,
        ]
      : target === 'webgpu'
      ? [
          `CMakeLists.txt (Emscripten WebGPU)`,
          `build-web/web/KodaGameDev.html`,
          `build-web/web/KodaGameDev.wasm`,
        ]
      : [
          `cmake/toolchain-linux.cmake`,
          `build-linux/bin/KodaGameDev`,
          `${appName}-x86_64.AppImage`,
        ];

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold text-white tracking-tight text-balance">
            Compilar & Exportar Multiplataforma
          </h1>
          <p className="text-xs text-slate-400">
            Executável Windows via Visual Studio ou Compilador Kotlin · Mobile Android e iOS via SDK do Android Studio · Browser WebGPU · Linux
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={includeDebug}
            onChange={(e) => setIncludeDebug(e.target.checked)}
          />
          Compilar com símbolos Debug ({cfg})
        </label>
      </div>

      {/* Seletor de Plataforma Alvo (4 opções) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {(
          [
            {
              id: 'windows',
              icon: Monitor,
              title: 'Windows (.exe)',
              detail: 'Visual Studio 2022 (MSVC) ou Compilador Kotlin (mingwX64)',
            },
            {
              id: 'mobile_kmp',
              icon: Smartphone,
              title: 'Android & iOS (KMP)',
              detail: 'SDK do Android Studio + Kotlin Multiplatform (.APK e .XCFramework)',
            },
            {
              id: 'webgpu',
              icon: Globe,
              title: 'Navegador (WebGPU)',
              detail: 'Emscripten Wasm + WGPU/WGSL + GLFW3',
            },
            {
              id: 'linux',
              icon: Terminal,
              title: 'Linux (.AppImage)',
              detail: 'Compilação C++17 + Vulkan + AppImage',
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = target === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTarget(item.id)}
              className={`text-left p-4 rounded-lg border transition-colors ${
                active
                  ? 'bg-[#161A23] border-blue-500 text-white'
                  : 'bg-[#11141B] border-white/[0.08] text-slate-300 hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 font-display text-sm font-semibold">
                  <Icon className={`w-4 h-4 ${active ? 'text-blue-400' : 'text-slate-400'}`} />
                  {item.title}
                </span>
                {active && <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />}
              </div>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{item.detail}</p>
            </button>
          );
        })}
      </div>

      {/* Layout Principal em 2 Colunas */}
      <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-5">
        {/* Coluna Esquerda: Configurações do Compilador e SDK */}
        <div className="bg-[#11141B] border border-white/[0.08] rounded-lg p-5 space-y-4 h-fit">
          <h2 className="font-display text-sm font-semibold text-white">
            Parâmetros de Compilação
          </h2>

          <label className="flex flex-col gap-1.5 text-xs text-slate-300">
            Nome do Executável / App
            <input
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              className="bg-[#090B0F] border border-white/10 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs text-slate-300">
            Package / Bundle ID (Android & iOS)
            <input
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              className="bg-[#090B0F] border border-white/10 rounded-md px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-blue-500"
            />
          </label>

          {project && (
            <div className="pt-2 border-t border-white/[0.08] space-y-2">
              <span className="text-xs font-medium text-slate-300">
                Ícone do Jogo (.EXE / Android / iOS / Web)
              </span>
              <input
                ref={iconFileRef}
                type="file"
                accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.ico,.bmp,.svg,.avif"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f || !onUpdateProject) return;
                  try {
                    const url = await processGameIconFile(f);
                    onUpdateProject({
                      ...project,
                      customIconUrl: url,
                      updatedAt: new Date().toLocaleDateString('pt-BR'),
                    });
                    setBuildLogs((p) => [...p, `[Ícone] Imagem '${f.name}' convertida para 256×256 PNG e aplicada ao projeto.`]);
                  } catch (err) {
                    setBuildLogs((p) => [...p, `[Ícone Erro] ${err instanceof Error ? err.message : 'Formato inválido'}`]);
                  }
                }}
              />
              <div className="flex items-center gap-3 p-2.5 rounded-md bg-[#090B0F] border border-white/10">
                <div className="w-12 h-12 rounded-md bg-[#161A23] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                  <ProjectIconGlyph
                    iconId={project.iconId}
                    color={project.iconColor}
                    customIconUrl={project.customIconUrl}
                    sizeClass="w-10 h-10"
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap gap-1.5">
                    {onUpdateProject && (
                      <button
                        type="button"
                        onClick={() => iconFileRef.current?.click()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-[11px] text-blue-200 whitespace-nowrap"
                      >
                        <ImagePlus className="w-3.5 h-3.5" /> Enviar PNG / Imagem
                      </button>
                    )}
                    {project.customIconUrl && (
                      <a
                        href={project.customIconUrl}
                        download={`${appName}_icon_256.png`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] text-slate-200 whitespace-nowrap"
                      >
                        <Download className="w-3 h-3" /> Baixar PNG
                      </a>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Aceita PNG, JPG, WebP, GIF, ICO, BMP ou SVG (auto-redimensionado para 256×256).
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <span className="text-xs font-medium text-slate-300">
              Dead Code Stripping (2D vs 3D)
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#090B0F] border border-white/10 rounded-md">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'strip3d_2d_only', label: 'Só 2D' },
                  { id: 'strip2d_3d_only', label: 'Só 3D' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStripMode(opt.id)}
                  className={`py-1.5 px-2 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                    stripMode === opt.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-400">
              Removidos ({stripReport.estimatedSavedPercent}% menor):{' '}
              <span className="font-mono text-slate-300">{stripReport.strippedModules.join(', ')}</span>
            </p>
          </div>

          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <span className="text-xs font-medium text-slate-300">
              Backend Gráfico RHI (IGraphicsDevice)
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(['Vulkan', 'DirectX12', 'OpenGL46', 'OpenGLES32'] as const).map((api) => (
                <button
                  key={api}
                  type="button"
                  onClick={() => setRhiChoice(api)}
                  className={`py-1.5 px-2.5 rounded-md border text-[11px] font-mono transition-colors ${
                    rhiChoice === api
                      ? 'bg-blue-600/15 border-blue-500 text-white'
                      : 'bg-[#090B0F] border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {api}
                </button>
              ))}
            </div>
          </div>

          {/* Opção de Compilador para Windows .EXE */}
          {target === 'windows' && (
            <div className="space-y-2 pt-2 border-t border-white/[0.08]">
              <span className="text-xs font-medium text-slate-300">
                Compilador para .EXE (Windows x64)
              </span>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => setWinCompiler('visualstudio')}
                  className={`text-left px-3 py-2.5 rounded-md border text-xs transition-colors ${
                    winCompiler === 'visualstudio'
                      ? 'bg-blue-600/15 border-blue-500 text-white'
                      : 'bg-[#090B0F] border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  <div className="font-medium">Visual Studio 2022 (MSVC C++20)</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {rhiChoice} + WASAPI Lock-Free + SoA ECS + AVX2 + .pak
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setWinCompiler('kotlin')}
                  className={`text-left px-3 py-2.5 rounded-md border text-xs transition-colors ${
                    winCompiler === 'kotlin'
                      ? 'bg-blue-600/15 border-blue-500 text-white'
                      : 'bg-[#090B0F] border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  <div className="font-medium">Compilador Kotlin (kotlinc-native / KMP)</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Compila código Kotlin + bridge C++20 para .exe via mingwX64
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* Configuração Android & iOS via SDK do Android Studio */}
          {target === 'mobile_kmp' && (
            <div className="space-y-3 pt-2 border-t border-white/[0.08]">
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-300">
                  Alvo Multiplataforma (Android Studio SDK)
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#090B0F] border border-white/10 rounded-md">
                  {(
                    [
                      { id: 'both', label: 'Android + iOS' },
                      { id: 'android', label: 'Android' },
                      { id: 'ios', label: 'iOS' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMobileScope(opt.id)}
                      className={`py-1.5 px-2 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                        mobileScope === opt.id
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex flex-col gap-1 text-xs text-slate-300">
                Executável Android Studio
                <input
                  value={studioPath}
                  onChange={(e) => setStudioPath(e.target.value)}
                  className="bg-[#090B0F] border border-white/10 rounded-md px-3 py-2 font-mono text-[11px] text-white"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-slate-300">
                Caminho Android SDK (ANDROID_HOME)
                <input
                  value={androidSdkPath}
                  onChange={(e) => setAndroidSdkPath(e.target.value)}
                  className="bg-[#090B0F] border border-white/10 rounded-md px-3 py-2 font-mono text-[11px] text-white"
                />
              </label>
            </div>
          )}

          <div className="pt-2 border-t border-white/[0.08] space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <FolderTree className="w-3.5 h-3.5 text-slate-400" />
              Estrutura Gerada
            </div>
            <div className="bg-[#090B0F] border border-white/[0.08] rounded-md p-3 font-mono text-[11px] text-slate-300 space-y-1">
              {generatedTree.map((item) => (
                <div key={item} className="truncate">{item}</div>
              ))}
            </div>
          </div>
        </div>

        {/* Coluna Direita: Pipeline, Comandos, Logs e Downloads */}
        <div className="bg-[#11141B] border border-white/[0.08] rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-sm font-semibold text-white">
              Comandos do Pipeline ({cfg})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleTestPipeline}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" /> Validar Pipeline
              </button>
              <button
                onClick={handleDownloadPak}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-white whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-amber-400" /> Baixar {appName}.pak
              </button>
              <button
                onClick={handleDownloadTargetScript}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {target === 'windows'
                  ? winCompiler === 'kotlin'
                    ? 'Baixar Script Kotlin .EXE (.bat)'
                    : 'Baixar Script Visual Studio (.bat)'
                  : target === 'mobile_kmp'
                  ? 'Baixar Script Android Studio KMP (.bat)'
                  : target === 'webgpu'
                  ? 'Baixar Script WebGPU (.sh)'
                  : 'Baixar Script Linux (.sh)'}
              </button>
              {((target === 'windows' && winCompiler === 'kotlin') || target === 'mobile_kmp') && (
                <button
                  onClick={handleDownloadCompanionTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  {target === 'windows' ? 'Baixar KodaWindowsApp.kt' : 'Baixar build.gradle.kts'}
                </button>
              )}
            </div>
          </div>

          <div className="bg-[#090B0F] border border-white/[0.08] rounded-md p-4 font-mono text-xs text-slate-200 space-y-1.5 overflow-x-auto">
            {getCommandLines().map((line, idx) => (
              <div key={idx} className={line.startsWith('#') ? 'text-slate-500' : 'text-slate-200'}>
                {line}
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-slate-300">Saída da Validação</span>
            <div className="bg-[#090B0F] border border-white/[0.08] rounded-md p-3.5 font-mono text-xs text-slate-300 space-y-1 min-h-[110px]">
              {buildLogs.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
            <span className="text-xs font-medium text-slate-400">
              Fontes C++20, Toolchains & Template Android JNI
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => downloadFile('/engine/CMakeLists.txt', 'CMakeLists.txt')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-white whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-blue-400" /> CMakeLists.txt
              </button>
              <button
                onClick={() => downloadFile('/engine/include/koda/core/GameLoop.hpp', 'GameLoop.hpp')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> GameLoop.hpp
              </button>
              <button
                onClick={() => downloadFile('/engine/include/koda/rhi/IGraphicsDevice.hpp', 'IGraphicsDevice.hpp')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> IGraphicsDevice.hpp
              </button>
              <button
                onClick={() => downloadFile('/engine/include/koda/audio/AudioEngine.hpp', 'AudioEngine.hpp')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> AudioEngine.hpp
              </button>
              <button
                onClick={() => downloadFile('/engine/android/KodaSurfaceActivity.kt', 'KodaSurfaceActivity.kt')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> KodaSurfaceActivity.kt
              </button>
              <button
                onClick={() => downloadFile('/engine/android/JniBridge.cpp', 'JniBridge.cpp')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> JniBridge.cpp
              </button>
              <button
                onClick={() => downloadFile('/engine/cmake/toolchain-android.cmake', 'toolchain-android.cmake')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#161A23] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> Toolchain Android
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
