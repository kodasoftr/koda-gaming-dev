import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { TDSLoader } from 'three/examples/jsm/loaders/TDSLoader.js';
import { USDZLoader } from 'three/examples/jsm/loaders/USDZLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ImportedModelAsset, ModelFormat, TimelineKeyframe, Vec3 } from '../types/engine';

export interface BoneRestTransform {
  pos: Vec3;
  rot: Vec3;
  scale: Vec3;
}

export interface ParsedModelResult {
  asset: ImportedModelAsset;
  root: THREE.Group;
  clips: THREE.AnimationClip[];
  bones: THREE.Bone[];
  boneRestMap: Record<string, BoneRestTransform>;
}

export const SUPPORTED_3D_EXTENSIONS = ['glb', 'gltf', 'fbx', 'obj', 'dae', 'stl', 'ply', '3ds', 'usdz'] as const;
export const MODEL_FILE_ACCEPT = '.glb,.gltf,.fbx,.obj,.mtl,.dae,.stl,.ply,.3ds,.usdz,.bin,.png,.jpg,.jpeg,.webp,.tga';

export function detectModelFormat(fileName: string): ModelFormat | null {
  const m = fileName.toLowerCase().match(/\.(glb|gltf|fbx|obj|dae|stl|ply|3ds|usdz)$/);
  return m ? (m[1] as ModelFormat) : null;
}

function collectBonesAndNormScale(root: THREE.Object3D): {
  bones: THREE.Bone[];
  boneRestMap: Record<string, BoneRestTransform>;
  scaleFactor: number;
  yOffset: number;
} {
  const bones: THREE.Bone[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      bones.push(obj as THREE.Bone);
    } else if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = false;
      m.receiveShadow = false;
      m.frustumCulled = true;
      if (m.geometry && !m.geometry.attributes.normal) {
        m.geometry.computeVertexNormals();
      }
      if (!m.material) {
        m.material = new THREE.MeshStandardMaterial({
          color: '#CBD5E1',
          roughness: 0.55,
          metalness: 0.15,
        });
      }
    }
  });

  // Normaliza escala (ex: FBX/DAE/STL do Blender/Unity/Godot em centímetros ou milímetros)
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  let scaleFactor = 1.0;
  if (maxDim > 8 || maxDim < 0.25) {
    scaleFactor = 2.0 / maxDim;
  }

  root.scale.multiplyScalar(scaleFactor);
  root.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(root);
  const yOffset = Number.isFinite(scaledBox.min.y) ? -scaledBox.min.y : 0;
  root.position.y += yOffset;

  const boneRestMap: Record<string, BoneRestTransform> = {};
  root.traverse((obj) => {
    if (obj !== root && obj.name) {
      boneRestMap[obj.name] = {
        pos: { x: obj.position.x, y: obj.position.y, z: obj.position.z },
        rot: {
          x: THREE.MathUtils.radToDeg(obj.rotation.x),
          y: THREE.MathUtils.radToDeg(obj.rotation.y),
          z: THREE.MathUtils.radToDeg(obj.rotation.z),
        },
        scale: { x: obj.scale.x, y: obj.scale.y, z: obj.scale.z },
      };
    }
  });

  return { bones, boneRestMap, scaleFactor, yOffset };
}

function createCompanionLoadingManager(companionUrls?: Map<string, string>): THREE.LoadingManager {
  const manager = new THREE.LoadingManager();
  if (companionUrls && companionUrls.size > 0) {
    manager.setURLModifier((url) => {
      const clean = url.split('?')[0].split('#')[0];
      const base = clean.split('/').pop()?.toLowerCase() ?? clean.toLowerCase();
      return companionUrls.get(base) ?? url;
    });
  }
  return manager;
}

export async function parseModelFile(
  id: string,
  fileName: string,
  format: ModelFormat,
  data: string | ArrayBuffer,
  options?: { mtlText?: string; companionUrls?: Map<string, string> }
): Promise<ParsedModelResult> {
  let root = new THREE.Group();
  let clips: THREE.AnimationClip[] = [];
  const manager = createCompanionLoadingManager(options?.companionUrls);

  if (format === 'obj') {
    const loader = new OBJLoader(manager);
    if (options?.mtlText) {
      const mtlLoader = new MTLLoader(manager);
      const materials = mtlLoader.parse(options.mtlText, '');
      materials.preload();
      loader.setMaterials(materials);
    }
    const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
    root = loader.parse(text);
  } else if (format === 'gltf' || format === 'glb') {
    const loader = new GLTFLoader(manager);
    const draco = new DRACOLoader(manager);
    draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    loader.setDRACOLoader(draco);
    try {
      const gltf = await loader.parseAsync(data, '');
      root = gltf.scene || new THREE.Group();
      clips = gltf.animations || [];
    } finally {
      draco.dispose();
    }
  } else if (format === 'fbx') {
    const loader = new FBXLoader(manager);
    const fbxGroup = loader.parse(data, '');
    root = fbxGroup;
    clips = fbxGroup.animations || [];
  } else if (format === 'dae') {
    const loader = new ColladaLoader(manager);
    const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
    const collada = loader.parse(text, '');
    root = new THREE.Group();
    if (collada?.scene) {
      root.add(collada.scene);
    }
    clips = (collada as unknown as { animations?: THREE.AnimationClip[] } | null)?.animations || [];
    if (clips.length === 0) {
      root.traverse((o) => {
        if (o.animations && o.animations.length > 0) clips.push(...o.animations);
      });
    }
  } else if (format === 'stl') {
    const loader = new STLLoader(manager);
    const buf = typeof data === 'string' ? new TextEncoder().encode(data).buffer : data;
    const geo = loader.parse(buf);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: '#94A3B8',
      roughness: 0.45,
      metalness: 0.25,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = fileName.replace(/\.stl$/i, '');
    root.add(mesh);
  } else if (format === 'ply') {
    const loader = new PLYLoader(manager);
    const buf = typeof data === 'string' ? new TextEncoder().encode(data).buffer : data;
    const geo = loader.parse(buf);
    geo.computeVertexNormals();
    const hasColors = Boolean(geo.attributes.color);
    const mat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      vertexColors: hasColors,
      roughness: 0.55,
      metalness: 0.1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = fileName.replace(/\.ply$/i, '');
    root.add(mesh);
  } else if (format === '3ds') {
    const loader = new TDSLoader(manager);
    const buf = typeof data === 'string' ? new TextEncoder().encode(data).buffer : data;
    root = loader.parse(buf, '');
  } else if (format === 'usdz') {
    const loader = new USDZLoader(manager);
    const buf = typeof data === 'string' ? new TextEncoder().encode(data).buffer : data;
    root = loader.parse(buf);
  }

  const { bones, boneRestMap } = collectBonesAndNormScale(root);
  const boneNames = bones.map((b) => b.name).filter(Boolean);

  // Se nao houver THREE.Bone explicito, lista sub-grupos/malhas nomeadas para animacao de partes
  if (boneNames.length === 0) {
    root.traverse((obj) => {
      if (obj !== root && obj.name) boneNames.push(obj.name);
    });
  }

  const clipDurations: Record<string, number> = {};
  const clipNames: string[] = [];
  clips.forEach((c, idx) => {
    const cname = c.name || `Clip_${idx + 1}`;
    c.name = cname;
    clipNames.push(cname);
    clipDurations[cname] = Math.max(0.2, Number(c.duration.toFixed(2)));
  });

  const cleanName = fileName.replace(/\.(fbx|obj|gltf|glb|dae|stl|ply|3ds|usdz)$/i, '');

  return {
    asset: {
      id,
      name: cleanName,
      format,
      data,
      boneNames: Array.from(new Set(boneNames)),
      clipNames,
      clipDurations,
    },
    root,
    clips,
    bones,
    boneRestMap,
  };
}

/**
 * Importa um conjunto de arquivos selecionados juntos (ex: .obj + .mtl + texturas .png/.jpg,
 * ou .gltf + .bin + texturas), resolvendo dependências automaticamente.
 */
export async function parseModelBundle(files: File[]): Promise<ParsedModelResult[]> {
  const companionUrls = new Map<string, string>();
  const mtlFiles = files.filter((f) => /\.mtl$/i.test(f.name));
  const modelFiles = files.filter((f) => detectModelFormat(f.name) !== null);

  for (const f of files) {
    if (detectModelFormat(f.name) === null && !/\.mtl$/i.test(f.name)) {
      companionUrls.set(f.name.toLowerCase(), URL.createObjectURL(f));
    }
  }

  const mtlText = mtlFiles.length > 0 ? await mtlFiles[0].text() : undefined;
  const results: ParsedModelResult[] = [];

  for (const mf of modelFiles) {
    const format = detectModelFormat(mf.name);
    if (!format) continue;
    const isBinary =
      format === 'glb' ||
      format === 'fbx' ||
      format === 'stl' ||
      format === 'ply' ||
      format === '3ds' ||
      format === 'usdz';
    const data: string | ArrayBuffer = isBinary ? await mf.arrayBuffer() : await mf.text();
    const assetId = `mdl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const parsed = await parseModelFile(assetId, mf.name, format, data, {
      mtlText: format === 'obj' ? mtlText : undefined,
      companionUrls,
    });
    results.push(parsed);
  }

  return results;
}

export function cloneParsedModel(parsed: ParsedModelResult): {
  root: THREE.Group;
  bonesMap: Map<string, THREE.Object3D>;
  boneRestMap: Record<string, BoneRestTransform>;
} {
  const cloned = SkeletonUtils.clone(parsed.root) as THREE.Group;
  const bonesMap = new Map<string, THREE.Object3D>();
  cloned.traverse((obj) => {
    if (obj.name) bonesMap.set(obj.name, obj);
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sk = obj as THREE.SkinnedMesh;
      sk.frustumCulled = true;
      sk.castShadow = false;
      sk.receiveShadow = false;
    } else if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = false;
      m.receiveShadow = false;
    }
  });
  return { root: cloned, bonesMap, boneRestMap: parsed.boneRestMap };
}

/**
 * Converte um AnimationClip do Blender/Unity/Godot (THREE.AnimationClip) para keyframes editáveis
 * na Linha do Tempo tradicional (amostrando até 36 ossos com poda de keyframes redundantes).
 */
export function sampleClipToTimelineKeyframes(
  clip: THREE.AnimationClip,
  root: THREE.Group,
  boneNames: string[],
  sampleCount = 12
): TimelineKeyframe[] {
  const cloned = SkeletonUtils.clone(root) as THREE.Group;
  const mixer = new THREE.AnimationMixer(cloned);
  const action = mixer.clipAction(clip);
  action.play();

  const boneMap = new Map<string, THREE.Object3D>();
  cloned.traverse((o) => {
    if (o.name) boneMap.set(o.name, o);
  });

  const targets = boneNames.slice(0, 36);
  const dur = Math.max(0.2, clip.duration);
  const keyframes: TimelineKeyframe[] = [];
  const lastSampled = new Map<string, number>();

  for (let s = 0; s <= sampleCount; s++) {
    const t = (s / sampleCount) * dur;
    mixer.setTime(t);
    cloned.updateMatrixWorld(true);
    const timeRounded = Number(t.toFixed(2));
    const isEdge = s === 0 || s === sampleCount;

    for (const bname of targets) {
      const node = boneMap.get(bname);
      if (!node) continue;
      const vals: [axis: 'x' | 'y' | 'z', val: number][] = [
        ['x', Number(THREE.MathUtils.radToDeg(node.rotation.x).toFixed(1))],
        ['y', Number(THREE.MathUtils.radToDeg(node.rotation.y).toFixed(1))],
        ['z', Number(THREE.MathUtils.radToDeg(node.rotation.z).toFixed(1))],
      ];
      for (const [axis, val] of vals) {
        const key = `${bname}:${axis}`;
        const prev = lastSampled.get(key);
        if (isEdge || prev === undefined || Math.abs(val - prev) >= 0.4) {
          lastSampled.set(key, val);
          keyframes.push({
            id: `bkf_${bname}_${axis}_${s}_${Math.random().toString(36).slice(2, 6)}`,
            time: timeRounded,
            targetName: bname,
            property: 'rotation',
            axis,
            value: val,
            interpolation: 'smooth',
          });
        }
      }
    }
  }

  mixer.stopAllAction();
  return keyframes;
}
