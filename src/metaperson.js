import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { PersonalBody } from './personalbody.js?v=20261213-classroom-review';

const BONE_NAMES = { spine_01: 'Spine', neck_01: 'Neck', head: 'Head' };
for (const [side, label] of [['l', 'Left'], ['r', 'Right']]) {
  for (const [joint, name] of Object.entries({
    thigh: 'UpLeg', calf: 'Leg', foot: 'Foot', upperarm: 'Arm', lowerarm: 'ForeArm', hand: 'Hand'
  })) {
    BONE_NAMES[`${joint}_${side}`] = label + name;
  }
  for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
    for (let part = 1; part <= 3; part++) {
      BONE_NAMES[`${finger.toLowerCase()}_0${part}_${side}`] = `${label}Hand${finger}${part}`;
    }
  }
}

const AVATARS = {
  default: 'metaperson-sample.glb',
  male: 'metaperson-male.glb'
};

function styleFemaleTeacher(mesh) {
  const material = mesh.material;
  switch (material?.name) {
    case 'AvatarHead':
    case 'AvatarBody':
      material.color.setHex(0xfff5f1);
      material.roughness = .86;
      material.normalScale.multiplyScalar(.54);
      break;
    case 'haircut':
      material.color.setHex(0xe5dbd6);
      material.alphaTest = .17;
      material.normalScale.multiplyScalar(.72);
      break;
    case 'AvatarLeftEyeball':
    case 'AvatarRightEyeball':
      material.roughness = .53;
      material.normalScale.multiplyScalar(.48);
      break;
    case 'outfit':
      material.normalScale.multiplyScalar(.68);
      // The model packs the shirt, denim and shoes into a single UV atlas.
      // Recolor the shirt panels in linear space and retain their folds and stitching.
      material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
          #include <map_fragment>
          #ifdef USE_MAP
            vec3 fabric = diffuseColor.rgb;
            float light = dot(fabric, vec3(0.2126, 0.7152, 0.0722));
            float torso = (1.0 - smoothstep(0.326, 0.344, vMapUv.y))
              * (1.0 - smoothstep(0.562, 0.574, vMapUv.x));
            float sleeves = (1.0 - smoothstep(0.230, 0.248, vMapUv.y))
              * smoothstep(0.557, 0.573, vMapUv.x)
              * (1.0 - smoothstep(0.774, 0.788, vMapUv.x));
            float shirtMask = max(torso, sleeves) * smoothstep(-0.014, 0.012, fabric.b - fabric.r);
            vec3 sage = vec3(0.070, 0.223, 0.173) * (0.38 + 0.90 * light);
            float denimMask = (1.0 - smoothstep(0.760, 0.810, vMapUv.x))
              * smoothstep(0.304, 0.357, vMapUv.y)
              * smoothstep(0.018, 0.080, fabric.b - fabric.r);
            vec3 denim = mix(vec3(light), fabric, 0.27) * 0.69;
            diffuseColor.rgb = mix(mix(fabric, denim, denimMask), sage, shirtMask);
          #endif
        `);
      };
      break;
  }
}

export async function loadMetaPerson(joints, avatar = 'default') {
  const asset = AVATARS[avatar];
  const { scene } = await new GLTFLoader().loadAsync(`./local-avatars/${asset}`);
  const faceTargets = new Map();
  scene.traverse(mesh => {
    if (mesh.isMesh && avatar === 'default') styleFemaleTeacher(mesh);
    for (const [name, index] of Object.entries(mesh.morphTargetDictionary || {})) {
      if (!faceTargets.has(name)) faceTargets.set(name, []);
      faceTargets.get(name).push({ weights: mesh.morphTargetInfluences, index });
    }
  });
  const targetsFor = name => faceTargets.get(name) || faceTargets.get(name.replace(/_L$/, 'Left').replace(/_R$/, 'Right'));
  for (const name of ['jawOpen', 'mouthClose', 'mouthPucker', 'eyeBlink_L', 'eyeBlink_R']) {
    if (!targetsFor(name)) throw new Error(`MetaPerson 模型缺少面部表情 ${name}`);
  }

  const bounds = new THREE.Box3().setFromObject(scene);
  const height = bounds.max.y - bounds.min.y;
  if (!Number.isFinite(height) || height <= 0) throw new Error('MetaPerson 模型没有可用的全身网格');
  scene.scale.setScalar(1.74 / height);
  scene.position.y = -bounds.min.y * scene.scale.y;
  const body = new PersonalBody(scene, joints, BONE_NAMES);
  body.shoulders = { l: body.bone('upperarm_l'), r: body.bone('upperarm_r') };
  const face = {
    morphNames: [...faceTargets.keys()],
    set(name, value) {
      const targets = targetsFor(name);
      if (!targets) return;
      const clamped = THREE.MathUtils.clamp(value, 0, 1);
      for (const { weights, index } of targets) weights[index] = clamped;
    }
  };
  return { body, face };
}
