import type {
  AnimationClipData,
  BoneTransformOverride,
  EngineEntity,
  EntityKind,
  MechanicPreset,
  MeshPrimitive,
  ScriptAsset,
  ScriptLanguage,
  TimelineKeyframe,
  Vec3,
} from '../types/engine';
import {
  BUILTIN_RIG_BONES,
  DEFAULT_RIG_POSE,
  generateGuid,
} from '../types/engine';

export interface EngineAction {
  type:
    | 'spawn_entity'
    | 'update_entity'
    | 'delete_entity'
    | 'set_bone_pose'
    | 'create_animation'
    | 'create_script'
    | 'set_material_fx'
    | 'import_tripo_model';
  payload: Record<string, unknown>;
}

function asVec3(v: unknown, fallback: Vec3): Vec3 {
  if (!v || typeof v !== 'object') return fallback;
  const o = v as Record<string, unknown>;
  return {
    x: typeof o.x === 'number' && Number.isFinite(o.x) ? o.x : fallback.x,
    y: typeof o.y === 'number' && Number.isFinite(o.y) ? o.y : fallback.y,
    z: typeof o.z === 'number' && Number.isFinite(o.z) ? o.z : fallback.z,
  };
}

export interface ActionExecutionContext {
  entities: EngineEntity[];
  scripts: ScriptAsset[];
  nextId: number;
  is2DView: boolean;
}

export interface ActionExecutionResult {
  entities: EngineEntity[];
  scripts: ScriptAsset[];
  nextId: number;
  selectedId?: number;
  summary: string;
}

export function applyEngineAction(ctx: ActionExecutionContext, action: EngineAction): ActionExecutionResult {
  let entities = [...ctx.entities];
  let scripts = [...ctx.scripts];
  let nextId = ctx.nextId;
  let selectedId: number | undefined;
  let summary = '';

  const p = action.payload || {};

  if (action.type === 'spawn_entity') {
    const id = nextId++;
    const kind = (['Mesh3D', 'Rig3D', 'Rig2D', 'Sprite2D', 'PointLight', 'Camera'].includes(String(p.kind))
      ? String(p.kind)
      : 'Mesh3D') as EntityKind;
    const primitive = (['Cube', 'Sphere', 'Plane', 'Cylinder', 'Cone', 'Quad2D'].includes(String(p.primitive))
      ? String(p.primitive)
      : 'Cube') as MeshPrimitive;
    const name = String(p.name || `${kind}_${id}`);
    const position = asVec3(p.position, { x: 0, y: kind === 'Rig3D' ? 0 : 0.6, z: 0 });
    const rotation = asVec3(p.rotation, { x: 0, y: 0, z: 0 });
    const scale = asVec3(p.scale, { x: 1, y: 1, z: 1 });
    const color = typeof p.color === 'string' ? p.color : '#3B82F6';
    const mechanicPreset = (typeof p.mechanicPreset === 'string' ? p.mechanicPreset : 'None') as MechanicPreset;
    const visualArchetype = (
      ['default', 'spider', 'spinning_can', 'house', 'spawner_crate', 'drone'].includes(String(p.visualArchetype))
        ? String(p.visualArchetype)
        : 'default'
    ) as EngineEntity['visualArchetype'];

    const created: EngineEntity = {
      id,
      guid: generateGuid(),
      name,
      kind,
      active: true,
      playerSlot: 1,
      visualArchetype,
      primitive: kind === 'Sprite2D' ? 'Quad2D' : primitive,
      blenderClips: [],
      activeBlenderClip: null,
      blenderClipSpeed: 1.0,
      blenderClipLoop: true,
      boneNames: kind === 'Rig3D' || kind === 'Rig2D' ? [...BUILTIN_RIG_BONES] : [],
      selectedBone: null,
      showSkeletonHelper: true,
      boneOverrides: {},
      position,
      rotation,
      scale,
      color,
      texturePreset: 'None',
      uvTiling: { x: 1, y: 1 },
      metallic: typeof p.metallic === 'number' ? p.metallic : 0.25,
      roughness: typeof p.roughness === 'number' ? p.roughness : 0.45,
      wireframe: false,
      rigPose: { ...DEFAULT_RIG_POSE },
      physics: {
        enabled: kind !== 'Camera' && kind !== 'PointLight',
        useGravity: kind === 'Rig3D' || kind === 'Rig2D',
        isStatic: primitive === 'Plane' || kind === 'Camera' || kind === 'PointLight',
        restitution: 0.35,
        velocity: { x: 0, y: 0, z: 0 },
      },
      script: {
        language: 'None',
        className: 'Controller',
        scriptAssetId: null,
        mechanicPreset,
        spinSpeedDeg: 0,
        params: { moveSpeed: 4.5, jumpForce: 6.2, rotateSpeed: 90, amplitude: 1.5 },
      },
      animator: {
        enabled: kind === 'Rig3D' || kind === 'Rig2D',
        useKeyframes: false,
        currentState: 'Idle',
        clipDuration: 2.0,
        activeClipId: null,
        clips: [],
        paramSpeed: 0,
        paramGrounded: true,
        triggerAttack: false,
        keyframes: [],
      },
      network: { replicated: false, syncRateHz: 20 },
    };

    entities.push(created);
    selectedId = id;
    summary = `Entidade '${name}' (${kind}) criada na cena.`;
  } else if (action.type === 'update_entity') {
    const targetName = String(p.targetName || '');
    const idx = entities.findIndex((e) => e.name.toLowerCase() === targetName.toLowerCase() || e.id === Number(p.entityId));
    if (idx >= 0) {
      const cur = entities[idx];
      entities[idx] = {
        ...cur,
        position: p.position ? asVec3(p.position, cur.position) : cur.position,
        rotation: p.rotation ? asVec3(p.rotation, cur.rotation) : cur.rotation,
        scale: p.scale ? asVec3(p.scale, cur.scale) : cur.scale,
        color: typeof p.color === 'string' ? p.color : cur.color,
        active: typeof p.active === 'boolean' ? p.active : cur.active,
        playClipOnStart: typeof p.playClipOnStart === 'boolean' ? p.playClipOnStart : cur.playClipOnStart,
      };
      selectedId = cur.id;
      summary = `Entidade '${cur.name}' atualizada.`;
    } else {
      summary = `Entidade '${targetName}' não encontrada.`;
    }
  } else if (action.type === 'delete_entity') {
    const targetName = String(p.targetName || '');
    const before = entities.length;
    entities = entities.filter((e) => e.name.toLowerCase() !== targetName.toLowerCase() && e.id !== Number(p.entityId));
    summary = entities.length < before ? `Entidade '${targetName}' removida.` : `Entidade '${targetName}' não encontrada.`;
  } else if (action.type === 'set_bone_pose') {
    const targetName = String(p.targetName || '');
    const idx = entities.findIndex((e) => e.name.toLowerCase() === targetName.toLowerCase());
    if (idx >= 0 && p.bones && typeof p.bones === 'object') {
      const cur = entities[idx];
      const bonesObj = p.bones as Record<string, { position?: Vec3; rotation?: Vec3; scale?: Vec3 }>;
      const nextOverrides: Record<string, BoneTransformOverride> = { ...cur.boneOverrides };
      const nextRigPose = { ...cur.rigPose };
      for (const [bName, bVal] of Object.entries(bonesObj)) {
        if (!bVal || typeof bVal !== 'object') continue;
        const rot = asVec3(bVal.rotation, nextOverrides[bName]?.rotation ?? { x: 0, y: 0, z: 0 });
        const pos = bVal.position ? asVec3(bVal.position, { x: 0, y: 0, z: 0 }) : nextOverrides[bName]?.position;
        nextOverrides[bName] = { position: pos, rotation: rot };
        if (bName in nextRigPose) {
          (nextRigPose as Record<string, Vec3>)[bName] = rot;
        }
      }
      const poseName = typeof p.poseName === 'string' ? p.poseName : `Pose_${(cur.savedPoses?.length ?? 0) + 1}`;
      const savedPose = {
        id: `pose_${Date.now()}`,
        name: poseName,
        boneOverrides: nextOverrides,
        rigPose: nextRigPose,
      };
      entities[idx] = {
        ...cur,
        boneOverrides: nextOverrides,
        rigPose: nextRigPose,
        savedPoses: [...(cur.savedPoses ?? []), savedPose],
      };
      selectedId = cur.id;
      summary = `Pose '${poseName}' aplicada e salva em '${cur.name}'.`;
    }
  } else if (action.type === 'create_animation') {
    const targetName = String(p.targetName || '');
    const idx = entities.findIndex((e) => e.name.toLowerCase() === targetName.toLowerCase());
    if (idx >= 0) {
      const cur = entities[idx];
      const clipName = String(p.clipName || `Animacao_${cur.animator.clips.length + 1}`);
      const duration = Math.max(0.4, Number(p.duration) || 1.5);
      const loop = p.loop !== false;
      const rawKfs = Array.isArray(p.keyframes) ? p.keyframes : [];
      const keyframes: TimelineKeyframe[] = rawKfs.map((kf, kIdx) => {
        const ko = kf as Record<string, unknown>;
        return {
          id: `akf_${Date.now()}_${kIdx}`,
          time: Number(ko.time) || 0,
          targetName: String(ko.targetName || '__root__'),
          property: (['position', 'rotation', 'scale'].includes(String(ko.property)) ? String(ko.property) : 'rotation') as
            | 'position'
            | 'rotation'
            | 'scale',
          axis: (['x', 'y', 'z'].includes(String(ko.axis)) ? String(ko.axis) : 'x') as 'x' | 'y' | 'z',
          value: Number(ko.value) || 0,
          interpolation: 'smooth',
        };
      });
      const newClip: AnimationClipData = {
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: clipName,
        duration,
        loop,
        keyframes,
      };
      entities[idx] = {
        ...cur,
        playClipOnStart: p.playClipOnStart !== false,
        activeBlenderClip: null,
        animator: {
          ...cur.animator,
          enabled: true,
          useKeyframes: true,
          activeClipId: newClip.id,
          clipDuration: duration,
          clipLoop: loop,
          keyframes,
          clips: [...cur.animator.clips, newClip],
        },
      };
      selectedId = cur.id;
      summary = `Animação '${clipName}' criada e pronta para rodar no Play em '${cur.name}'.`;
    }
  } else if (action.type === 'set_material_fx') {
    const targetName = String(p.targetName || '');
    const idx = entities.findIndex((e) => e.name.toLowerCase() === targetName.toLowerCase());
    if (idx >= 0) {
      const cur = entities[idx];
      entities[idx] = {
        ...cur,
        usePbrMaterial: true,
        metallic: typeof p.metallic === 'number' ? p.metallic : cur.metallic,
        roughness: typeof p.roughness === 'number' ? p.roughness : cur.roughness,
        emissiveColor: typeof p.emissiveColor === 'string' ? p.emissiveColor : cur.emissiveColor ?? cur.color,
        emissiveIntensity: typeof p.emissiveIntensity === 'number' ? p.emissiveIntensity : cur.emissiveIntensity ?? 1.2,
        opacity: typeof p.opacity === 'number' ? p.opacity : cur.opacity ?? 1,
        effectPreset: (typeof p.effectPreset === 'string' ? p.effectPreset : cur.effectPreset ?? 'EmissiveGlow') as EngineEntity['effectPreset'],
      };
      selectedId = cur.id;
      summary = `Material PBR & FX aplicado em '${cur.name}'.`;
    }
  } else if (action.type === 'create_script') {
    const name = String(p.name || `AI_Script_${scripts.length + 1}`);
    const language = (['CSharp_Mono', 'Kotlin_JNI', 'Native_CPP'].includes(String(p.language))
      ? String(p.language)
      : 'CSharp_Mono') as Exclude<ScriptLanguage, 'None'>;
    const code = String(p.code || '// Script gerado via IA');
    const created: ScriptAsset = {
      id: `scr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name,
      language,
      code,
      defaultParams: { moveSpeed: 4.5, jumpForce: 6.2, rotateSpeed: 90, amplitude: 1.5 },
    };
    scripts = [...scripts, created];
    const attachTo = typeof p.attachTo === 'string' ? p.attachTo : '';
    if (attachTo) {
      const idx = entities.findIndex((e) => e.name.toLowerCase() === attachTo.toLowerCase());
      if (idx >= 0) {
        entities[idx] = {
          ...entities[idx],
          script: {
            ...entities[idx].script,
            language: created.language,
            className: created.name,
            scriptAssetId: created.id,
          },
        };
        selectedId = entities[idx].id;
      }
    }
    summary = `Script '${name}' criado${attachTo ? ` e vinculado a '${attachTo}'` : ''}.`;
  }

  return { entities, scripts, nextId, selectedId, summary };
}
