import type { KodaProject } from '../types/engine';

export interface DeadCodeStripReport {
  profile: '2D_ONLY' | '3D_ONLY' | 'HYBRID';
  cmakeFlags: string[];
  strippedModules: string[];
  retainedModules: string[];
  estimatedSavedPercent: number;
}

export function analyzeDeadCodeStripping(
  project?: KodaProject,
  overrideMode: 'auto' | 'strip3d_2d_only' | 'strip2d_3d_only' = 'auto'
): DeadCodeStripReport {
  let profile: '2D_ONLY' | '3D_ONLY' | 'HYBRID' = '3D_ONLY';

  if (overrideMode === 'strip3d_2d_only') {
    profile = '2D_ONLY';
  } else if (overrideMode === 'strip2d_3d_only') {
    profile = '3D_ONLY';
  } else if (project) {
    const has3D = project.entities.some(
      (e) => e.kind === 'Mesh3D' || e.kind === 'Rig3D' || e.kind === 'PointLight'
    );
    const has2D = project.entities.some((e) => e.kind === 'Sprite2D' || e.kind === 'Rig2D');
    if (project.mode === '2D' && !has3D) profile = '2D_ONLY';
    else if (has3D && !has2D) profile = '3D_ONLY';
    else if (has3D && has2D) profile = 'HYBRID';
    else profile = project.mode === '2D' ? '2D_ONLY' : '3D_ONLY';
  }

  if (profile === '2D_ONLY') {
    return {
      profile,
      cmakeFlags: ['-DKODA_ENABLE_EDITOR=OFF', '-DKODA_STRIP_3D=ON', '-DKODA_STRIP_2D=OFF'],
      strippedModules: ['Physics3D_Broadphase', 'Mesh3D_Skinning64', 'PBR_Shaders3D', 'EditorImGui'],
      retainedModules: ['Core_Allocators_SoA', 'RHI_2DBatch', 'AudioEngine_LockFree', 'Input_Touch_Gamepad'],
      estimatedSavedPercent: 44,
    };
  }

  if (profile === '3D_ONLY') {
    return {
      profile,
      cmakeFlags: ['-DKODA_ENABLE_EDITOR=OFF', '-DKODA_STRIP_3D=OFF', '-DKODA_STRIP_2D=ON'],
      strippedModules: ['Sprite2D_Batcher', 'Tilemap_Grid2D', 'EditorImGui'],
      retainedModules: ['Core_Allocators_SoA', 'RHI_3DBindless_Instanced', 'Physics3D_SoA', 'AudioEngine_LockFree'],
      estimatedSavedPercent: 32,
    };
  }

  return {
    profile,
    cmakeFlags: ['-DKODA_ENABLE_EDITOR=OFF', '-DKODA_STRIP_3D=OFF', '-DKODA_STRIP_2D=OFF'],
    strippedModules: ['EditorImGui'],
    retainedModules: ['Core_Allocators_SoA', 'RHI_Hybrid_2D3D', 'AudioEngine_LockFree'],
    estimatedSavedPercent: 24,
  };
}

function fnv1a64(input: string): bigint {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = BigInt.asUintN(64, hash * prime);
  }
  return hash;
}

/**
 * Gera um pacote binário .pak ("KPAK" v1) real compatível com koda::core::PakArchiveReader (C++20).
 * Formato:
 *   [0..3]  Magic "KPAK" (0x4B41504B LE)
 *   [4..7]  Version = 1
 *   [8..11] EntryCount
 *   TOC (40 bytes por entrada): guidHash(u64), dataOffset(u64), compSize(u64), rawSize(u64), assetType(u32), flags(u32)
 *   Payload contíguo das cenas, scripts e manifesto de stripping.
 */
export function buildBinaryPakArchive(
  project: KodaProject | undefined,
  stripReport: DeadCodeStripReport
): Uint8Array {
  const enc = new TextEncoder();
  const entries: Array<{ name: string; type: number; bytes: Uint8Array }> = [];

  const manifestJson = JSON.stringify(
    {
      engine: 'KodaEngine C++20',
      projectName: project?.name ?? 'MeuJogoKoda',
      mode: project?.mode ?? '3D',
      stripProfile: stripReport.profile,
      retainedModules: stripReport.retainedModules,
      strippedModules: stripReport.strippedModules,
      entityCount: project?.entities.length ?? 0,
    },
    null,
    2
  );
  entries.push({ name: 'manifest.koda.json', type: 5, bytes: enc.encode(manifestJson) });

  const sceneJson = JSON.stringify(
    {
      entities: project?.entities ?? [],
      transitions: project?.transitions ?? [],
      inputSettings: project?.inputSettings ?? {},
    },
    null,
    2
  );
  entries.push({ name: 'Scenes/Main.kscene', type: 5, bytes: enc.encode(sceneJson) });

  for (const script of project?.scripts ?? []) {
    entries.push({
      name: `Scripts/${script.name}`,
      type: 1,
      bytes: enc.encode(script.code),
    });
  }

  const headerSize = 12;
  const tocEntrySize = 40;
  const tocSize = entries.length * tocEntrySize;
  let totalPayload = 0;
  for (const e of entries) totalPayload += e.bytes.length;

  const out = new Uint8Array(headerSize + tocSize + totalPayload);
  const dv = new DataView(out.buffer);

  dv.setUint32(0, 0x4b41504b, true); // "KPAK"
  dv.setUint32(4, 1, true);          // version 1
  dv.setUint32(8, entries.length, true);

  let dataCursor = headerSize + tocSize;
  entries.forEach((e, idx) => {
    const tocOffset = headerSize + idx * tocEntrySize;
    dv.setBigUint64(tocOffset + 0, fnv1a64(e.name), true);
    dv.setBigUint64(tocOffset + 8, BigInt(dataCursor), true);
    dv.setBigUint64(tocOffset + 16, BigInt(e.bytes.length), true);
    dv.setBigUint64(tocOffset + 24, BigInt(e.bytes.length), true);
    dv.setUint32(tocOffset + 32, e.type, true);
    dv.setUint32(tocOffset + 36, 0, true);

    out.set(e.bytes, dataCursor);
    dataCursor += e.bytes.length;
  });

  return out;
}
