import * as THREE from 'three';
import type { AnimatorStateName, BoneTransformOverride, RigPose, Vec3 } from '../types/engine';

export type HumanoidMoveType = 'punch' | 'kick' | 'capoeira' | 'roll';

export interface HumanoidPose extends RigPose {
  hipsPosY: number;
  hipsRot: Vec3;
  forearmL: Vec3;
  forearmR: Vec3;
  shinL: Vec3;
  shinR: Vec3;
}

export interface HumanoidVisualNodes {
  root: THREE.Group;
  hips: THREE.Group;
  bonesMap: Map<string, THREE.Group>;
  boneRestPosMap: Record<string, Vec3>;
  bodyMat: THREE.MeshLambertMaterial;
  accentMat: THREE.MeshLambertMaterial;
  skinMat: THREE.MeshLambertMaterial;
  eyeMat?: THREE.MeshBasicMaterial;
  shadowDisc: THREE.Mesh;
  lastPose: HumanoidPose;
  poseInitialized: boolean;
}

export interface SpawnerCrateVisualNodes {
  root: THREE.Group;
  crateMat: THREE.MeshLambertMaterial;
  beaconMat: THREE.MeshLambertMaterial;
  coreGroup: THREE.Group;
}

let cachedShadowTex: THREE.CanvasTexture | null = null;
function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedShadowTex) return cachedShadowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
    grad.addColorStop(0, 'rgba(0,0,0,0.58)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.24)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedShadowTex = tex;
  return tex;
}

// Geometrias e materiais compartilhados em cache para Zero-GC e altíssimo FPS
const torsoGeoCache = new Map<string, THREE.BufferGeometry>();
const limbGeoCache = new Map<string, THREE.BufferGeometry>();

interface SharedHumanoidAssets {
  shadowPlane: THREE.PlaneGeometry;
  pelvisGeo: THREE.CapsuleGeometry;
  beltGeo: THREE.CylinderGeometry;
  buckleGeo: THREE.BoxGeometry;
  chestVGeo: THREE.BoxGeometry;
  ribGeo: THREE.BoxGeometry;
  collarGeo: THREE.TorusGeometry;
  pauldronGeo: THREE.SphereGeometry;
  neckGeo: THREE.CylinderGeometry;
  craniumGeo: THREE.SphereGeometry;
  jawGeo: THREE.BoxGeometry;
  noseGeo: THREE.ConeGeometry;
  earGeo: THREE.SphereGeometry;
  scleraGeo: THREE.SphereGeometry;
  pupilGeo: THREE.SphereGeometry;
  browGeo: THREE.BoxGeometry;
  mouthGeo: THREE.BoxGeometry;
  toothGeo: THREE.BoxGeometry;
  hairTopGeo: THREE.SphereGeometry;
  hairBackGeo: THREE.BoxGeometry;
  headbandGeo: THREE.CylinderGeometry;
  knotTail1Geo: THREE.BoxGeometry;
  knotTail2Geo: THREE.BoxGeometry;
  shoulderCapGeo: THREE.SphereGeometry;
  elbowCapGeo: THREE.SphereGeometry;
  wristWrapGeo: THREE.CylinderGeometry;
  fistGeo: THREE.BoxGeometry;
  kneeCapGeo: THREE.SphereGeometry;
  bootUpperGeo: THREE.BoxGeometry;
  bootSoleGeo: THREE.BoxGeometry;
  // Materiais compartilhados estáticos
  bootMat: THREE.MeshLambertMaterial;
  soleMat: THREE.MeshLambertMaterial;
  metalMat: THREE.MeshLambertMaterial;
  ribMat: THREE.MeshLambertMaterial;
  mouthMat: THREE.MeshBasicMaterial;
  toothMat: THREE.MeshBasicMaterial;
  undershirtPlayerMat: THREE.MeshLambertMaterial;
  undershirtZombieMat: THREE.MeshLambertMaterial;
  scleraPlayerMat: THREE.MeshBasicMaterial;
  scleraZombieMat: THREE.MeshBasicMaterial;
  pupilPlayerMat: THREE.MeshBasicMaterial;
  pupilZombieMat: THREE.MeshBasicMaterial;
  skinPlayerMat: THREE.MeshLambertMaterial;
  skinZombieMat: THREE.MeshLambertMaterial;
}

let sharedAssets: SharedHumanoidAssets | null = null;
function getSharedAssets(): SharedHumanoidAssets {
  if (sharedAssets) return sharedAssets;
  sharedAssets = {
    shadowPlane: new THREE.PlaneGeometry(1.15, 1.15),
    pelvisGeo: new THREE.CapsuleGeometry(0.16, 0.14, 4, 8),
    beltGeo: new THREE.CylinderGeometry(0.185, 0.19, 0.065, 10),
    buckleGeo: new THREE.BoxGeometry(0.09, 0.075, 0.045),
    chestVGeo: new THREE.BoxGeometry(0.13, 0.26, 0.045),
    ribGeo: new THREE.BoxGeometry(0.18, 0.028, 0.04),
    collarGeo: new THREE.TorusGeometry(0.115, 0.032, 6, 10),
    pauldronGeo: new THREE.SphereGeometry(0.145, 8, 6),
    neckGeo: new THREE.CylinderGeometry(0.062, 0.075, 0.13, 8),
    craniumGeo: new THREE.SphereGeometry(0.148, 10, 8),
    jawGeo: new THREE.BoxGeometry(0.155, 0.11, 0.145),
    noseGeo: new THREE.ConeGeometry(0.024, 0.065, 5),
    earGeo: new THREE.SphereGeometry(0.035, 6, 5),
    scleraGeo: new THREE.SphereGeometry(0.028, 6, 5),
    pupilGeo: new THREE.SphereGeometry(0.015, 5, 4),
    browGeo: new THREE.BoxGeometry(0.058, 0.018, 0.026),
    mouthGeo: new THREE.BoxGeometry(0.095, 0.032, 0.025),
    toothGeo: new THREE.BoxGeometry(0.018, 0.018, 0.028),
    hairTopGeo: new THREE.SphereGeometry(0.155, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairBackGeo: new THREE.BoxGeometry(0.24, 0.14, 0.11),
    headbandGeo: new THREE.CylinderGeometry(0.147, 0.147, 0.042, 10),
    knotTail1Geo: new THREE.BoxGeometry(0.032, 0.14, 0.014),
    knotTail2Geo: new THREE.BoxGeometry(0.03, 0.11, 0.014),
    shoulderCapGeo: new THREE.SphereGeometry(0.088, 7, 6),
    elbowCapGeo: new THREE.SphereGeometry(0.054, 6, 5),
    wristWrapGeo: new THREE.CylinderGeometry(0.049, 0.047, 0.075, 8),
    fistGeo: new THREE.BoxGeometry(0.078, 0.09, 0.088),
    kneeCapGeo: new THREE.SphereGeometry(0.07, 6, 5),
    bootUpperGeo: new THREE.BoxGeometry(0.115, 0.095, 0.22),
    bootSoleGeo: new THREE.BoxGeometry(0.122, 0.032, 0.235),
    bootMat: new THREE.MeshLambertMaterial({ color: '#0F172A' }),
    soleMat: new THREE.MeshLambertMaterial({ color: '#CBD5E1' }),
    metalMat: new THREE.MeshLambertMaterial({ color: '#CBD5E1' }),
    ribMat: new THREE.MeshLambertMaterial({ color: '#D6D3D1' }),
    mouthMat: new THREE.MeshBasicMaterial({ color: '#18181B' }),
    toothMat: new THREE.MeshBasicMaterial({ color: '#FEF3C7' }),
    undershirtPlayerMat: new THREE.MeshLambertMaterial({ color: '#E2E8F0' }),
    undershirtZombieMat: new THREE.MeshLambertMaterial({ color: '#27272A' }),
    scleraPlayerMat: new THREE.MeshBasicMaterial({ color: '#F8FAFC' }),
    scleraZombieMat: new THREE.MeshBasicMaterial({ color: '#18181B' }),
    pupilPlayerMat: new THREE.MeshBasicMaterial({ color: '#0F172A' }),
    pupilZombieMat: new THREE.MeshBasicMaterial({ color: '#EF4444' }),
    skinPlayerMat: new THREE.MeshLambertMaterial({ color: '#E5B490' }),
    skinZombieMat: new THREE.MeshLambertMaterial({ color: '#769A6B' }),
  };
  return sharedAssets;
}

function getSculptedTorsoGeometry(isZombie: boolean, isBoss: boolean): THREE.BufferGeometry {
  const key = `${isZombie ? 'z' : 'h'}_${isBoss ? 'b' : 'n'}`;
  const cached = torsoGeoCache.get(key);
  if (cached) return cached;

  const widen = isBoss ? 1.18 : isZombie ? 0.94 : 1.04;
  const pts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.16 * widen, 0.02),
    new THREE.Vector2(0.155 * widen, 0.14),
    new THREE.Vector2(0.185 * widen, 0.30),
    new THREE.Vector2(0.22 * widen, 0.45),
    new THREE.Vector2(0.19 * widen, 0.54),
    new THREE.Vector2(0.085, 0.58),
    new THREE.Vector2(0.01, 0.59),
  ];
  const geo = new THREE.LatheGeometry(pts, 10);
  geo.scale(1.16, 1.0, 0.72);
  geo.computeVertexNormals();
  torsoGeoCache.set(key, geo);
  return geo;
}

function getLimbTaperGeometry(rTop: number, rBot: number, len: number): THREE.BufferGeometry {
  const key = `${rTop}_${rBot}_${len}`;
  const cached = limbGeoCache.get(key);
  if (cached) return cached;

  const pts = [
    new THREE.Vector2(0.005, 0),
    new THREE.Vector2(rTop, 0.02),
    new THREE.Vector2(rTop * 1.04, -len * 0.28),
    new THREE.Vector2((rTop + rBot) * 0.52, -len * 0.65),
    new THREE.Vector2(rBot, -len + 0.02),
    new THREE.Vector2(0.005, -len),
  ];
  const geo = new THREE.LatheGeometry(pts, 8);
  geo.computeVertexNormals();
  limbGeoCache.set(key, geo);
  return geo;
}

function createDefaultPose(): HumanoidPose {
  return {
    hipsPosY: 0.9,
    hipsRot: { x: 0, y: 0, z: 0 },
    spine: { x: 0, y: 0, z: 0 },
    head: { x: 0, y: 0, z: 0 },
    armL: { x: 0, y: 0, z: 12 },
    forearmL: { x: -45, y: 0, z: 0 },
    armR: { x: 0, y: 0, z: -12 },
    forearmR: { x: -45, y: 0, z: 0 },
    legL: { x: 0, y: 0, z: 0 },
    shinL: { x: 10, y: 0, z: 0 },
    legR: { x: 0, y: 0, z: 0 },
    shinR: { x: 10, y: 0, z: 0 },
  };
}

export function buildHumanoidVisual(
  entityId: number,
  options: {
    is2D: boolean;
    color: string;
    isZombie?: boolean;
    isBoss?: boolean;
    playerSlot?: 1 | 2;
  }
): HumanoidVisualNodes {
  const { is2D, color, isZombie = false, isBoss = false, playerSlot = 1 } = options;
  const assets = getSharedAssets();
  const root = new THREE.Group();
  root.userData.entityId = entityId;
  const zScale = is2D ? 0.52 : 1.0;

  const tag = <T extends THREE.Object3D>(o: T): T => {
    o.userData.entityId = entityId;
    return o;
  };

  // Apenas bodyMat é único por entidade (para flash de dano / cor customizada)
  const skinMat = isZombie ? assets.skinZombieMat : assets.skinPlayerMat;
  const bodyMat = new THREE.MeshLambertMaterial({
    color: isZombie ? color || '#3F6212' : color || '#2563EB',
  });
  const undershirtMat = isZombie ? assets.undershirtZombieMat : assets.undershirtPlayerMat;
  const pantsMat = new THREE.MeshLambertMaterial({
    color: isZombie ? '#292524' : playerSlot === 2 ? '#334155' : '#1E293B',
  });
  const accentMat = new THREE.MeshLambertMaterial({
    color: isZombie ? '#991B1B' : playerSlot === 2 ? '#F59E0B' : '#EF4444',
  });
  const hairMat = new THREE.MeshLambertMaterial({
    color: isZombie ? '#1C1917' : playerSlot === 2 ? '#451A03' : '#1E1B4B',
  });

  // Sombra de contato ultra-leve no chão (substitui Shadow Maps custosos)
  const shadowDisc = new THREE.Mesh(
    assets.shadowPlane,
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.7,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.026;
  root.add(shadowDisc);

  const hips = new THREE.Group();
  hips.name = 'hips';
  hips.position.set(0, 0.92, 0);
  root.add(hips);

  const pelvisMesh = tag(new THREE.Mesh(assets.pelvisGeo, pantsMat));
  pelvisMesh.rotation.z = Math.PI / 2;
  pelvisMesh.scale.set(1.0, 1.0, 0.76 * zScale);
  pelvisMesh.position.set(0, 0.02, 0);
  hips.add(pelvisMesh);

  const belt = tag(new THREE.Mesh(assets.beltGeo, assets.bootMat));
  belt.scale.set(1.16, 1, 0.78 * zScale);
  belt.position.set(0, 0.085, 0);
  const buckle = tag(new THREE.Mesh(assets.buckleGeo, assets.metalMat));
  buckle.position.set(0, 0.085, 0.148 * zScale);
  hips.add(belt, buckle);

  const spine = new THREE.Group();
  spine.name = 'spine';
  spine.position.set(0, 0.1, 0);
  hips.add(spine);

  const torsoMesh = tag(new THREE.Mesh(getSculptedTorsoGeometry(isZombie, isBoss), bodyMat));
  torsoMesh.scale.z *= zScale;
  spine.add(torsoMesh);

  const chestV = tag(new THREE.Mesh(assets.chestVGeo, undershirtMat));
  chestV.position.set(0, 0.41, 0.145 * zScale);
  spine.add(chestV);

  if (isZombie) {
    for (let i = 0; i < 3; i++) {
      const rib = tag(new THREE.Mesh(assets.ribGeo, assets.ribMat));
      rib.position.set(0.03, 0.28 + i * 0.06, 0.15 * zScale);
      rib.rotation.z = -0.08;
      spine.add(rib);
    }
  } else {
    const collar = tag(new THREE.Mesh(assets.collarGeo, bodyMat));
    collar.rotation.x = Math.PI / 2 + 0.25;
    collar.position.set(0, 0.54, 0.015);
    spine.add(collar);
  }

  if (isBoss) {
    for (const s of [-1, 1]) {
      const pauldron = tag(new THREE.Mesh(assets.pauldronGeo, assets.metalMat));
      pauldron.scale.set(1.15, 0.85, 1.05);
      pauldron.position.set(s * 0.28, 0.51, 0);
      spine.add(pauldron);
    }
  }

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.58, 0.01);
  spine.add(head);

  const neck = tag(new THREE.Mesh(assets.neckGeo, skinMat));
  neck.position.set(0, 0.06, 0);
  head.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.22, 0);
  headPivot.scale.set(1, 1, is2D ? 0.62 : 1);
  head.add(headPivot);

  const cranium = tag(new THREE.Mesh(assets.craniumGeo, skinMat));
  cranium.scale.set(0.92, 1.08, 1.02);
  headPivot.add(cranium);

  const jaw = tag(new THREE.Mesh(assets.jawGeo, skinMat));
  jaw.position.set(0, -0.075, 0.042);
  jaw.rotation.x = 0.18;
  headPivot.add(jaw);

  const nose = tag(new THREE.Mesh(assets.noseGeo, skinMat));
  nose.rotation.x = Math.PI / 2 - 0.15;
  nose.position.set(0, -0.015, 0.155);
  headPivot.add(nose);

  for (const s of [-1, 1]) {
    const ear = tag(new THREE.Mesh(assets.earGeo, skinMat));
    ear.scale.set(0.45, 1.1, 0.7);
    ear.position.set(s * 0.138, -0.01, -0.01);
    headPivot.add(ear);
  }

  const scleraMat = isZombie ? assets.scleraZombieMat : assets.scleraPlayerMat;
  const pupilMat = isZombie ? assets.pupilZombieMat : assets.pupilPlayerMat;
  const eyeMat = isZombie ? pupilMat : undefined;

  for (const s of [-1, 1]) {
    const sclera = new THREE.Mesh(assets.scleraGeo, scleraMat);
    sclera.scale.set(1.1, 0.78, 0.6);
    sclera.position.set(s * 0.052, 0.018, 0.132);
    const pupil = new THREE.Mesh(assets.pupilGeo, pupilMat);
    pupil.position.set(s * 0.052, 0.018, 0.145);
    const brow = tag(new THREE.Mesh(assets.browGeo, hairMat));
    brow.position.set(s * 0.054, 0.052, 0.14);
    brow.rotation.z = isZombie ? s * 0.25 : s * 0.14;
    headPivot.add(sclera, pupil, brow);
  }

  if (isZombie) {
    const mouth = new THREE.Mesh(assets.mouthGeo, assets.mouthMat);
    mouth.position.set(0, -0.08, 0.12);
    const tooth1 = new THREE.Mesh(assets.toothGeo, assets.toothMat);
    tooth1.position.set(-0.025, -0.072, 0.123);
    const tooth2 = new THREE.Mesh(assets.toothGeo, assets.toothMat);
    tooth2.position.set(0.025, -0.088, 0.123);
    headPivot.add(mouth, tooth1, tooth2);
  } else {
    const hairTop = tag(new THREE.Mesh(assets.hairTopGeo, hairMat));
    hairTop.scale.set(0.95, 1.05, 1.05);
    hairTop.position.set(0, 0.025, -0.01);
    const hairBack = tag(new THREE.Mesh(assets.hairBackGeo, hairMat));
    hairBack.position.set(0, -0.01, -0.095);
    const headband = tag(new THREE.Mesh(assets.headbandGeo, accentMat));
    headband.scale.set(0.96, 1, 1.05);
    headband.position.set(0, 0.068, 0.005);
    const knotTail1 = tag(new THREE.Mesh(assets.knotTail1Geo, accentMat));
    knotTail1.position.set(0.03, 0.02, -0.17);
    knotTail1.rotation.set(0.45, 0, -0.25);
    const knotTail2 = tag(new THREE.Mesh(assets.knotTail2Geo, accentMat));
    knotTail2.position.set(-0.02, 0.03, -0.165);
    knotTail2.rotation.set(0.35, 0, 0.3);
    headPivot.add(hairTop, hairBack, headband, knotTail1, knotTail2);
  }

  const upperArmLen = 0.28;
  const foreArmLen = 0.26;
  const upperArmGeo = getLimbTaperGeometry(0.072, 0.056, upperArmLen);
  const foreArmGeo = getLimbTaperGeometry(0.055, 0.044, foreArmLen);

  const makeArm = (side: 1 | -1, armName: string, forearmName: string) => {
    const upperPivot = new THREE.Group();
    upperPivot.name = armName;
    upperPivot.position.set(side * (isBoss ? 0.31 : 0.265), 0.5, 0);

    const shoulderCap = tag(new THREE.Mesh(assets.shoulderCapGeo, bodyMat));
    upperPivot.add(shoulderCap);

    const upperMesh = tag(new THREE.Mesh(upperArmGeo, bodyMat));
    upperMesh.scale.z *= zScale;
    upperPivot.add(upperMesh);

    const forearmPivot = new THREE.Group();
    forearmPivot.name = forearmName;
    forearmPivot.position.set(0, -upperArmLen, 0);
    upperPivot.add(forearmPivot);

    const elbowCap = tag(new THREE.Mesh(assets.elbowCapGeo, skinMat));
    forearmPivot.add(elbowCap);

    const foreMesh = tag(new THREE.Mesh(foreArmGeo, skinMat));
    foreMesh.scale.z *= zScale;
    forearmPivot.add(foreMesh);

    const wristWrap = tag(new THREE.Mesh(assets.wristWrapGeo, isZombie ? pantsMat : accentMat));
    wristWrap.position.set(0, -foreArmLen + 0.035, 0);
    const fist = tag(new THREE.Mesh(assets.fistGeo, isZombie ? skinMat : accentMat));
    fist.scale.z *= zScale;
    fist.position.set(0, -foreArmLen - 0.04, 0.012);
    forearmPivot.add(wristWrap, fist);

    return { upperPivot, forearmPivot };
  };

  const leftArm = makeArm(1, 'armL', 'forearmL');
  const rightArm = makeArm(-1, 'armR', 'forearmR');
  spine.add(leftArm.upperPivot, rightArm.upperPivot);

  const thighLen = 0.42;
  const shinLen = 0.39;
  const thighGeo = getLimbTaperGeometry(0.095, 0.072, thighLen);
  const shinGeo = getLimbTaperGeometry(0.07, 0.052, shinLen);

  const makeLeg = (side: 1 | -1, legName: string, shinName: string) => {
    const thighPivot = new THREE.Group();
    thighPivot.name = legName;
    thighPivot.position.set(side * 0.115, -0.04, 0);

    const thighMesh = tag(new THREE.Mesh(thighGeo, pantsMat));
    thighMesh.scale.z *= zScale;
    thighPivot.add(thighMesh);

    const shinPivot = new THREE.Group();
    shinPivot.name = shinName;
    shinPivot.position.set(0, -thighLen, 0);
    thighPivot.add(shinPivot);

    const kneeCap = tag(new THREE.Mesh(assets.kneeCapGeo, pantsMat));
    shinPivot.add(kneeCap);

    const shinMesh = tag(new THREE.Mesh(shinGeo, pantsMat));
    shinMesh.scale.z *= zScale;
    shinPivot.add(shinMesh);

    const bootUpper = tag(new THREE.Mesh(assets.bootUpperGeo, assets.bootMat));
    bootUpper.scale.z *= zScale;
    bootUpper.position.set(0, -shinLen - 0.02, 0.045 * zScale);
    const bootSole = tag(new THREE.Mesh(assets.bootSoleGeo, assets.soleMat));
    bootSole.scale.z *= zScale;
    bootSole.position.set(0, -shinLen - 0.068, 0.045 * zScale);
    shinPivot.add(bootUpper, bootSole);

    return { thighPivot, shinPivot };
  };

  const leftLeg = makeLeg(1, 'legL', 'shinL');
  const rightLeg = makeLeg(-1, 'legR', 'shinR');
  hips.add(leftLeg.thighPivot, rightLeg.thighPivot);

  const bonesMap = new Map<string, THREE.Group>([
    ['hips', hips],
    ['spine', spine],
    ['head', head],
    ['armL', leftArm.upperPivot],
    ['forearmL', leftArm.forearmPivot],
    ['armR', rightArm.upperPivot],
    ['forearmR', rightArm.forearmPivot],
    ['legL', leftLeg.thighPivot],
    ['shinL', leftLeg.shinPivot],
    ['legR', rightLeg.thighPivot],
    ['shinR', rightLeg.shinPivot],
  ]);

  const boneRestPosMap: Record<string, Vec3> = {};
  bonesMap.forEach((node, name) => {
    boneRestPosMap[name] = {
      x: Number(node.position.x.toFixed(3)),
      y: Number(node.position.y.toFixed(3)),
      z: Number(node.position.z.toFixed(3)),
    };
  });

  return {
    root,
    hips,
    bonesMap,
    boneRestPosMap,
    bodyMat,
    accentMat,
    skinMat,
    eyeMat,
    shadowDisc,
    lastPose: createDefaultPose(),
    poseInitialized: false,
  };
}

export function evaluateRealisticHumanoidPose(params: {
  state: AnimatorStateName;
  move?: HumanoidMoveType;
  moveProgress?: number;
  comboIndex?: number;
  time: number;
  isZombie?: boolean;
  isStaggered?: boolean;
}): HumanoidPose {
  const {
    state,
    move,
    moveProgress = 0,
    comboIndex = 0,
    time,
    isZombie = false,
    isStaggered = false,
  } = params;

  if (isStaggered) {
    return {
      hipsPosY: 0.87,
      hipsRot: { x: -12, y: 8, z: 0 },
      spine: { x: -26, y: 12, z: -8 },
      head: { x: -24, y: -14, z: 10 },
      armL: { x: -28, y: 0, z: 48 },
      forearmL: { x: -45, y: 0, z: 0 },
      armR: { x: -18, y: 0, z: -52 },
      forearmR: { x: -45, y: 0, z: 0 },
      legL: { x: -12, y: 0, z: 8 },
      shinL: { x: 24, y: 0, z: 0 },
      legR: { x: 14, y: 0, z: -8 },
      shinR: { x: 22, y: 0, z: 0 },
    };
  }

  // Golpes especiais e rolamento com biomecânica completa (combo 3 hits, chute, capoeira, esquiva)
  if (move) {
    const p = Math.max(0, Math.min(1, moveProgress));
    const s = Math.sin(p * Math.PI);
    const snap = p < 0.42 ? Math.sin((p / 0.42) * (Math.PI / 2)) : Math.cos(((p - 0.42) / 0.58) * (Math.PI / 2));

    if (move === 'kick') {
      const chamber = p < 0.22 ? p / 0.22 : 1;
      const extend = p < 0.22 ? 0 : Math.sin(Math.min(1, (p - 0.22) / 0.55) * Math.PI);
      return {
        hipsPosY: 0.91 + s * 0.05,
        hipsRot: { x: -10 * s, y: 44 * snap, z: -15 * s },
        spine: { x: -20 * s, y: 28 * snap, z: -16 * s },
        head: { x: 10 * s, y: -36 * snap, z: 8 * s },
        armL: { x: -62 * s, y: 0, z: 36 },
        forearmL: { x: -92, y: 0, z: 0 },
        armR: { x: 32 * s, y: 0, z: -42 },
        forearmR: { x: -80, y: 0, z: 0 },
        legL: { x: 12 * s, y: 0, z: 8 * s },
        shinL: { x: 16 * s, y: 0, z: 0 },
        legR: { x: -108 * Math.max(chamber * 0.65, extend), y: 0, z: -22 * extend },
        shinR: { x: p < 0.24 ? 95 * chamber : 6, y: 0, z: 0 },
      };
    }

    if (move === 'capoeira') {
      return {
        hipsPosY: 0.82 - s * 0.16,
        hipsRot: { x: 20 * s, y: 0, z: 26 * s },
        spine: { x: 38 * s, y: 0, z: 38 * s },
        head: { x: -18 * s, y: 0, z: -20 * s },
        armL: { x: -95 * s, y: 0, z: 54 * s },
        forearmL: { x: -20, y: 0, z: 0 },
        armR: { x: -38 * s, y: 0, z: -68 * s },
        forearmR: { x: -30, y: 0, z: 0 },
        legL: { x: 26 * s, y: 0, z: 16 * s },
        shinL: { x: 36 * s, y: 0, z: 0 },
        legR: { x: -102 * s, y: 22 * s, z: -58 * s },
        shinR: { x: 8, y: 0, z: 0 },
      };
    }

    if (move === 'roll') {
      return {
        hipsPosY: 0.62,
        hipsRot: { x: 0, y: 0, z: 0 },
        spine: { x: 66 * s, y: 0, z: 0 },
        head: { x: 44 * s, y: 0, z: 0 },
        armL: { x: -75, y: 0, z: 16 },
        forearmL: { x: -110, y: 0, z: 0 },
        armR: { x: -75, y: 0, z: -16 },
        forearmR: { x: -110, y: 0, z: 0 },
        legL: { x: -108 * s, y: 0, z: 0 },
        shinL: { x: 120 * s, y: 0, z: 0 },
        legR: { x: -108 * s, y: 0, z: 0 },
        shinR: { x: 120 * s, y: 0, z: 0 },
      };
    }

    // Combo de 3 socos: 1=Jab Esquerdo, 2=Cruzado Direito, 3=Gancho/Uppercut Finalizador!
    const step = comboIndex % 3;
    if (step === 0 && comboIndex > 0) {
      // Uppercut explosivo!
      return {
        hipsPosY: 0.84 + snap * 0.12,
        hipsRot: { x: -10 * snap, y: 34 * snap, z: -8 * snap },
        spine: { x: -14 * snap, y: 38 * snap, z: -10 * snap },
        head: { x: -8 * snap, y: -26 * snap, z: 0 },
        armL: { x: -54, y: 0, z: 18 },
        forearmL: { x: -112, y: 0, z: 0 },
        armR: { x: -124 * snap, y: -16 * snap, z: -10 },
        forearmR: { x: -58 * snap - 25, y: 0, z: 0 },
        legL: { x: -24 * s, y: 0, z: 6 },
        shinL: { x: 32 * s, y: 0, z: 0 },
        legR: { x: 22 * s, y: 0, z: -6 },
        shinR: { x: 16 * s, y: 0, z: 0 },
      };
    }

    const isLeftPunch = step === 1;
    const dir = isLeftPunch ? 1 : -1;
    return {
      hipsPosY: 0.90 - s * 0.04,
      hipsRot: { x: 6 * s, y: -28 * snap * dir, z: 0 },
      spine: { x: 16 * s, y: -38 * snap * dir, z: 5 * s * dir },
      head: { x: 4 * s, y: 34 * snap * dir, z: 0 },
      armL: isLeftPunch ? { x: -96 * snap, y: 14 * snap, z: 10 } : { x: -48, y: 0, z: 16 },
      forearmL: isLeftPunch ? { x: -8, y: 0, z: 0 } : { x: -108, y: 0, z: 0 },
      armR: !isLeftPunch ? { x: -96 * snap, y: -14 * snap, z: -10 } : { x: -48, y: 0, z: -16 },
      forearmR: !isLeftPunch ? { x: -8, y: 0, z: 0 } : { x: -108, y: 0, z: 0 },
      legL: { x: -20 * s, y: 0, z: 6 },
      shinL: { x: 26 * s, y: 0, z: 0 },
      legR: { x: 22 * s, y: 0, z: -6 },
      shinR: { x: 18 * s, y: 0, z: 0 },
    };
  }

  if (state === 'Walk') {
    const freq = isZombie ? 4.8 : 7.4;
    const ph = time * freq;
    const sw = Math.sin(ph);
    const cw = Math.cos(ph);
    const bob = Math.abs(cw) * (isZombie ? 0.03 : 0.05);

    if (isZombie) {
      return {
        hipsPosY: 0.88 - bob,
        hipsRot: { x: 5, y: sw * 9, z: cw * 5 },
        spine: { x: 19, y: -sw * 7, z: Math.sin(ph * 0.5) * 6 },
        head: { x: 10, y: Math.sin(ph * 0.5) * 12, z: 13 * Math.sin(ph * 0.5) },
        armL: { x: -78 + sw * 12, y: 0, z: 10 },
        forearmL: { x: -24, y: 0, z: 0 },
        armR: { x: -82 - sw * 12, y: 0, z: -10 },
        forearmR: { x: -28, y: 0, z: 0 },
        legL: { x: -sw * 30, y: 0, z: 2 },
        shinL: { x: Math.max(8, (sw > 0 ? sw : 0.15) * 50), y: 0, z: 0 },
        legR: { x: sw * 30, y: 0, z: -2 },
        shinR: { x: Math.max(8, (sw < 0 ? -sw : 0.15) * 50), y: 0, z: 0 },
      };
    }

    return {
      hipsPosY: 0.90 + bob,
      hipsRot: { x: 4, y: sw * 10, z: cw * 2.5 },
      spine: { x: 9, y: -sw * 13, z: 0 },
      head: { x: -5, y: sw * 6, z: 0 },
      armL: { x: -34 + sw * 38, y: 0, z: 14 },
      forearmL: { x: -64 + Math.max(0, -sw) * 30, y: 0, z: 0 },
      armR: { x: -34 - sw * 38, y: 0, z: -14 },
      forearmR: { x: -64 + Math.max(0, sw) * 30, y: 0, z: 0 },
      legL: { x: -sw * 42, y: 0, z: 2 },
      shinL: { x: Math.max(6, Math.max(0, cw) * 58 + Math.max(0, sw) * 26), y: 0, z: 0 },
      legR: { x: sw * 42, y: 0, z: -2 },
      shinR: { x: Math.max(6, Math.max(0, -cw) * 58 + Math.max(0, -sw) * 26), y: 0, z: 0 },
    };
  }

  if (state === 'Run') {
    const ph = time * 11.2;
    const sw = Math.sin(ph);
    const cw = Math.cos(ph);
    return {
      hipsPosY: 0.88 + Math.abs(cw) * 0.075,
      hipsRot: { x: 8, y: sw * 14, z: cw * 3 },
      spine: { x: 22, y: -sw * 18, z: 0 },
      head: { x: -14, y: sw * 6, z: 0 },
      armL: { x: sw * 64 - 12, y: 0, z: 14 },
      forearmL: { x: -92, y: 0, z: 0 },
      armR: { x: -sw * 64 - 12, y: 0, z: -14 },
      forearmR: { x: -92, y: 0, z: 0 },
      legL: { x: -sw * 60, y: 0, z: 2 },
      shinL: { x: Math.max(12, Math.max(0, cw) * 84), y: 0, z: 0 },
      legR: { x: sw * 60, y: 0, z: -2 },
      shinR: { x: Math.max(12, Math.max(0, -cw) * 84), y: 0, z: 0 },
    };
  }

  if (state === 'Jump') {
    return {
      hipsPosY: 0.94,
      hipsRot: { x: 6, y: 0, z: 0 },
      spine: { x: 14, y: 0, z: 0 },
      head: { x: -8, y: 0, z: 0 },
      armL: { x: -102, y: 0, z: 28 },
      forearmL: { x: -45, y: 0, z: 0 },
      armR: { x: -102, y: 0, z: -28 },
      forearmR: { x: -45, y: 0, z: 0 },
      legL: { x: -58, y: 0, z: 4 },
      shinL: { x: 78, y: 0, z: 0 },
      legR: { x: -24, y: 0, z: -4 },
      shinR: { x: 50, y: 0, z: 0 },
    };
  }

  if (state === 'Attack') {
    const p = (time % 0.36) / 0.36;
    return evaluateRealisticHumanoidPose({ state: 'Idle', move: 'punch', moveProgress: p, time, isZombie });
  }

  const breathe = Math.sin(time * 2.6);
  if (isZombie) {
    return {
      hipsPosY: 0.90 + breathe * 0.015,
      hipsRot: { x: 2, y: 4, z: Math.sin(time * 1.1) * 3 },
      spine: { x: 15 + breathe * 3, y: -4, z: Math.sin(time * 1.1) * 4 },
      head: { x: 8, y: Math.sin(time * 1.3) * 14, z: 10 },
      armL: { x: -72 + breathe * 5, y: 0, z: 12 },
      forearmL: { x: -28, y: 0, z: 0 },
      armR: { x: -76 - breathe * 5, y: 0, z: -12 },
      forearmR: { x: -32, y: 0, z: 0 },
      legL: { x: -6, y: 0, z: 4 },
      shinL: { x: 14, y: 0, z: 0 },
      legR: { x: 8, y: 0, z: -4 },
      shinR: { x: 12, y: 0, z: 0 },
    };
  }

  return {
    hipsPosY: 0.90 + breathe * 0.022,
    hipsRot: { x: 2, y: -14, z: 0 },
    spine: { x: 6 + breathe * 2, y: 10, z: 0 },
    head: { x: -4, y: -8 + Math.sin(time * 0.9) * 6, z: 0 },
    armL: { x: -46 + breathe * 4, y: 10, z: 16 },
    forearmL: { x: -98, y: 0, z: 0 },
    armR: { x: -40 - breathe * 4, y: -10, z: -18 },
    forearmR: { x: -104, y: 0, z: 0 },
    legL: { x: -14, y: 0, z: 5 },
    shinL: { x: 18, y: 0, z: 0 },
    legR: { x: 14, y: 0, z: -5 },
    shinR: { x: 16, y: 0, z: 0 },
  };
}

const POSE_KEYS: (keyof Omit<HumanoidPose, 'hipsPosY' | 'hipsRot'>)[] = [
  'spine',
  'head',
  'armL',
  'forearmL',
  'armR',
  'forearmR',
  'legL',
  'shinL',
  'legR',
  'shinR',
];

function lerpVec3InPlace(dst: Vec3, src: Vec3, alpha: number): void {
  dst.x += (src.x - dst.x) * alpha;
  dst.y += (src.y - dst.y) * alpha;
  dst.z += (src.z - dst.z) * alpha;
}

export type HumanoidOverrideMap = {
  [boneName: string]: Vec3 | BoneTransformOverride;
};

function extractRot(ov: Vec3 | BoneTransformOverride | undefined): Vec3 | undefined {
  if (!ov) return undefined;
  return 'rotation' in ov ? ov.rotation : ov;
}

function extractPos(ov: Vec3 | BoneTransformOverride | undefined): Vec3 | undefined {
  if (!ov || !('rotation' in ov)) return undefined;
  return ov.position;
}

function extractScale(ov: Vec3 | BoneTransformOverride | undefined): Vec3 | undefined {
  if (!ov || !('rotation' in ov)) return undefined;
  return ov.scale;
}

export function blendAndApplyHumanoidPose(
  rig: HumanoidVisualNodes,
  targetPose: HumanoidPose,
  alpha: number,
  overrides?: HumanoidOverrideMap
): void {
  const lp = rig.lastPose;
  if (!rig.poseInitialized || alpha >= 0.999) {
    lp.hipsPosY = targetPose.hipsPosY;
    lp.hipsRot.x = targetPose.hipsRot.x;
    lp.hipsRot.y = targetPose.hipsRot.y;
    lp.hipsRot.z = targetPose.hipsRot.z;
    for (let i = 0; i < POSE_KEYS.length; i++) {
      const k = POSE_KEYS[i];
      const src = targetPose[k];
      lp[k].x = src.x;
      lp[k].y = src.y;
      lp[k].z = src.z;
    }
    rig.poseInitialized = true;
  } else {
    lp.hipsPosY += (targetPose.hipsPosY - lp.hipsPosY) * alpha;
    lerpVec3InPlace(lp.hipsRot, targetPose.hipsRot, alpha);
    for (let i = 0; i < POSE_KEYS.length; i++) {
      const k = POSE_KEYS[i];
      lerpVec3InPlace(lp[k], targetPose[k], alpha);
    }
  }

  const hipsOv = overrides?.hips;
  const hipsPosOv = extractPos(hipsOv);
  const hipsRotOv = extractRot(hipsOv) ?? lp.hipsRot;
  const hipsScaleOv = extractScale(hipsOv);
  rig.hips.position.set(
    hipsPosOv ? hipsPosOv.x : 0,
    hipsPosOv ? lp.hipsPosY + hipsPosOv.y : lp.hipsPosY,
    hipsPosOv ? hipsPosOv.z : 0
  );
  rig.hips.rotation.set(
    THREE.MathUtils.degToRad(hipsRotOv.x),
    THREE.MathUtils.degToRad(hipsRotOv.y),
    THREE.MathUtils.degToRad(hipsRotOv.z)
  );
  if (hipsScaleOv) rig.hips.scale.set(hipsScaleOv.x, hipsScaleOv.y, hipsScaleOv.z);
  else rig.hips.scale.set(1, 1, 1);

  for (let i = 0; i < POSE_KEYS.length; i++) {
    const b = POSE_KEYS[i];
    const node = rig.bonesMap.get(b);
    if (!node) continue;
    const ov = overrides?.[b];
    const v = extractRot(ov) ?? lp[b];
    const restPos = rig.boneRestPosMap[b];
    const posOv = extractPos(ov);
    if (restPos) {
      node.position.set(
        restPos.x + (posOv?.x ?? 0),
        restPos.y + (posOv?.y ?? 0),
        restPos.z + (posOv?.z ?? 0)
      );
    }
    const scOv = extractScale(ov);
    if (scOv) node.scale.set(scOv.x, scOv.y, scOv.z);
    else node.scale.set(1, 1, 1);
    node.rotation.set(
      THREE.MathUtils.degToRad(v.x),
      THREE.MathUtils.degToRad(v.y),
      THREE.MathUtils.degToRad(v.z)
    );
  }
}

export function applyHumanoidPose(
  rig: HumanoidVisualNodes,
  pose: HumanoidPose,
  overrides?: HumanoidOverrideMap
): void {
  blendAndApplyHumanoidPose(rig, pose, 1, overrides);
}

interface SharedCrateAssets {
  shadowPlane: THREE.PlaneGeometry;
  coreBoxGeo: THREE.BoxGeometry;
  capGeo: THREE.BoxGeometry;
  postGeo: THREE.BoxGeometry;
  barGeo: THREE.BoxGeometry;
  orbGeo: THREE.SphereGeometry;
  crystalGeo: THREE.OctahedronGeometry;
  haloGeo: THREE.TorusGeometry;
  ironMat: THREE.MeshLambertMaterial;
}

let sharedCrateAssets: SharedCrateAssets | null = null;
function getSharedCrateAssets(): SharedCrateAssets {
  if (sharedCrateAssets) return sharedCrateAssets;
  sharedCrateAssets = {
    shadowPlane: new THREE.PlaneGeometry(2.1, 2.1),
    coreBoxGeo: new THREE.BoxGeometry(1.18, 1.08, 1.18),
    capGeo: new THREE.BoxGeometry(1.3, 0.12, 1.3),
    postGeo: new THREE.BoxGeometry(0.14, 1.14, 0.14),
    barGeo: new THREE.BoxGeometry(1.12, 0.11, 0.06),
    orbGeo: new THREE.SphereGeometry(0.11, 6, 5),
    crystalGeo: new THREE.OctahedronGeometry(0.26, 0),
    haloGeo: new THREE.TorusGeometry(0.38, 0.04, 5, 12),
    ironMat: new THREE.MeshLambertMaterial({ color: '#334155' }),
  };
  return sharedCrateAssets;
}

export function buildSpawnerCrateVisual(entityId: number, color: string): SpawnerCrateVisualNodes {
  const assets = getSharedCrateAssets();
  const root = new THREE.Group();
  root.userData.entityId = entityId;
  const tag = <T extends THREE.Object3D>(o: T): T => {
    o.userData.entityId = entityId;
    return o;
  };

  const shadowDisc = new THREE.Mesh(
    assets.shadowPlane,
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.026;
  root.add(shadowDisc);

  const crateMat = new THREE.MeshLambertMaterial({
    color: color || '#7C2D12',
  });
  const beaconMat = new THREE.MeshLambertMaterial({
    color: '#EF4444',
    emissive: '#DC2626',
    emissiveIntensity: 0.9,
  });

  const coreBox = tag(new THREE.Mesh(assets.coreBoxGeo, crateMat));
  coreBox.position.y = 0.56;
  root.add(coreBox);

  const capTop = tag(new THREE.Mesh(assets.capGeo, assets.ironMat));
  capTop.position.y = 1.12;
  const capBot = tag(new THREE.Mesh(assets.capGeo, assets.ironMat));
  capBot.position.y = 0.06;
  root.add(capTop, capBot);

  for (const sx of [-0.57, 0.57]) {
    for (const sz of [-0.57, 0.57]) {
      const post = tag(new THREE.Mesh(assets.postGeo, assets.ironMat));
      post.position.set(sx, 0.58, sz);
      root.add(post);
    }
  }

  for (let side = 0; side < 4; side++) {
    const faceGrp = new THREE.Group();
    faceGrp.position.y = 0.58;
    faceGrp.rotation.y = (side * Math.PI) / 2;
    const bar1 = tag(new THREE.Mesh(assets.barGeo, assets.ironMat));
    bar1.position.z = 0.59;
    bar1.rotation.z = 0.68;
    const bar2 = tag(new THREE.Mesh(assets.barGeo, assets.ironMat));
    bar2.position.z = 0.59;
    bar2.rotation.z = -0.68;
    const orb = tag(new THREE.Mesh(assets.orbGeo, beaconMat));
    orb.position.z = 0.6;
    faceGrp.add(bar1, bar2, orb);
    root.add(faceGrp);
  }

  const coreGroup = new THREE.Group();
  coreGroup.position.y = 1.48;
  const crystal = tag(new THREE.Mesh(assets.crystalGeo, beaconMat));
  const halo = tag(new THREE.Mesh(assets.haloGeo, beaconMat));
  halo.rotation.x = Math.PI / 2;
  coreGroup.add(crystal, halo);
  root.add(coreGroup);

  return { root, crateMat, beaconMat, coreGroup };
}
