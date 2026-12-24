import * as THREE from 'three';

const DOWN = new THREE.Vector3(0, -1, 0);
const BACK = new THREE.Vector3(0, 0, -1);
const ACROSS = new THREE.Vector3(1, 0, 0);
const FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb'];
const FINGER_FLEX = [0.88, 1.12, 0.66];
const THUMB_FLEX = [0.59, 0.43, 0.30];

/** Maps the classroom's teaching joints onto the skinned character. */
export class PersonalBody {
  constructor(root, joints, names = null) {
    this.root = root;
    this.names = names;
    this.links = [];
    this.wrists = {};
    this.fingers = [];
    this.legs = [];
    this.target = new THREE.Quaternion();
    this.parent = new THREE.Quaternion();
    root.updateMatrixWorld(true);
    root.traverse(mesh => {
      if (!mesh.isSkinnedMesh) return;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });

    this.link('spine_01', joints.torso);
    this.link('neck_01', joints.neck);
    this.link('head', joints.head);
    for (const side of ['l', 'r']) {
      const suffix = side.toUpperCase();
      const thigh = this.bone(`thigh_${side}`);
      const thighAxis = BACK.clone().applyQuaternion(thigh.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
      thigh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(thighAxis, side === 'l' ? 0.09 : -0.09));
      const bones = [thigh, this.bone(`calf_${side}`), this.bone(`foot_${side}`)];
      this.legs.push(bones.map(bone => ({
        bone, rest: bone.quaternion.clone(),
        axis: ACROSS.clone().applyQuaternion(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert())
      })));
      this.link(`upperarm_${side}`, joints[`shoulder${suffix}`], `lowerarm_${side}`);
      this.link(`lowerarm_${side}`, joints[`elbow${suffix}`], `hand_${side}`);
      this.wrists[side] = this.link(`hand_${side}`, joints[`wrist${suffix}`], `middle_01_${side}`);
      this.bindFingers(side);
    }
  }

  bindFingers(side) {
    const position = bone => bone.getWorldPosition(new THREE.Vector3());
    const knuckle = name => position(this.bone(`${name}_01_${side}`));
    const center = knuckle('middle');
    const forward = center.clone().sub(position(this.wrists[side]));
    const across = knuckle('index').sub(knuckle('pinky'));
    const palm = forward.cross(across).normalize().multiplyScalar(side === 'l' ? 1 : -1);
    for (const name of FINGERS) {
      const bones = ['01', '02', '03'].map(segment => this.bone(`${name}_${segment}_${side}`));
      const base = position(bones[0]);
      const direction = position(bones[1]).sub(base).normalize();
      // Straight or slightly splayed rest poses cannot define a finger's hinge reliably.
      const inward = name === 'thumb'
        ? center.clone().sub(base).normalize().addScaledVector(palm, .55)
        : palm;
      const hinge = direction.cross(inward).normalize();
      const axes = bones.map(bone =>
        hinge.clone().applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()).invert()));
      this.fingers.push({ side, name, bones, axes, rest: bones.map(bone => bone.quaternion.clone()) });
    }
  }

  bone(name) {
    const actual = this.names?.[name] || name;
    const bone = this.root.getObjectByName(actual);
    if (!bone?.isBone) throw new Error(`模型缺少骨骼 ${actual}`);
    return bone;
  }

  link(name, source, nextName) {
    const bone = this.bone(name);
    const offset = bone.getWorldQuaternion(new THREE.Quaternion());
    if (nextName) {
      const origin = bone.getWorldPosition(new THREE.Vector3());
      const direction = this.bone(nextName).getWorldPosition(new THREE.Vector3()).sub(origin).normalize();
      offset.premultiply(new THREE.Quaternion().setFromUnitVectors(direction, DOWN));
    }
    this.links.push({ bone, source, offset });
    return bone;
  }

  setStride(phase, strength) {
    for (const [index, leg] of this.legs.entries()) {
      const cycle = phase + index * Math.PI;
      const swing = Math.sin(cycle);
      const hip = -.30 * swing * strength;
      const knee = .45 * Math.max(0, Math.cos(cycle) + .18 * swing) * strength;
      const angles = [hip, knee, -.63 * (hip + knee)];
      for (const [joint, { bone, rest, axis }] of leg.entries()) {
        this.target.setFromAxisAngle(axis, angles[joint]);
        bone.quaternion.copy(rest).premultiply(this.target);
      }
    }
  }

  update(pose, blend) {
    for (const { bone, source, offset } of this.links) {
      source.getWorldQuaternion(this.target).multiply(offset);
      bone.parent.getWorldQuaternion(this.parent).invert();
      bone.quaternion.copy(this.target.premultiply(this.parent));
    }
    for (const { side, name, bones, axes, rest } of this.fingers) {
      const closed = pose.fingers[side][name];
      const relaxed = name === 'thumb' ? 0.20 : 0.27;
      const flex = Math.max(-.07, closed - relaxed);
      const limits = name === 'thumb' ? THUMB_FLEX : FINGER_FLEX;
      for (let i = 0; i < bones.length; i++) {
        this.target.setFromAxisAngle(axes[i], flex * limits[i]);
        this.target.premultiply(rest[i]);
        bones[i].quaternion.slerp(this.target, blend);
      }
    }
  }
}

