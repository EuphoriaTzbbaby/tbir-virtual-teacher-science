import * as THREE from 'three';
import { createCondensationScene } from './condensation.js';
import { addBoilingBubbles, addWaterVessel, addVaporArrows, createWaterLab } from './water-lab.js';
import { WATER_EXPERIMENTS } from './data/water-experiments.js';

export function createWaterExperiment(kind) {
  if (kind === 'empty-cup') {
    const lab = createWaterLab({ onBoard: true, thermal: 'cold' });
    const { setLevel } = addWaterVessel(lab);
    setLevel(0);
    lab.camera.position.set(2.2, 2.85, 4.0);
    lab.camera.lookAt(0, .72, 0);
    return { scene: lab.scene, camera: lab.camera, update() {} };
  }
  if (kind === 'condensation') {
    const view = createCondensationScene({ onBoard: true });
    return { ...view, update: (progress, change, elapsed) => view.update(true, progress, change, elapsed * 1000) };
  }

  const lab = createWaterLab({ onBoard: true, thermal: WATER_EXPERIMENTS[kind].thermal });
  if (kind === 'melting' || kind === 'freezing') {
    lab.camera.position.set(2.8, 2.62, 4.95);
    lab.aim.set(0, .53, 0);
    lab.camera.lookAt(lab.aim);
  }
  const update = {
    melting: addMelting,
    freezing: addFreezing,
    vaporization: addVaporization
  }[kind](lab);
  update(0, 0, 0);
  return { scene: lab.scene, camera: lab.camera, update };
}

function addMelting(lab) {
  const { vessel, setLevel } = addWaterVessel(lab, { shallow: true });
  const outline = new THREE.Shape();
  outline.moveTo(-.22, -.22);
  outline.lineTo(.22, -.22);
  outline.lineTo(.22, .22);
  outline.lineTo(-.22, .22);
  outline.closePath();
  const geometry = new THREE.ExtrudeGeometry(outline, { depth: .4, bevelEnabled: true, bevelSize: .044, bevelThickness: .042, bevelSegments: 2, steps: 1 });
  geometry.center();
  const ice = new THREE.MeshPhysicalMaterial({ color: '#8bd8ff', roughness: .19, metalness: .14, clearcoat: 1, transparent: true, opacity: .86 });
  const edge = new THREE.LineBasicMaterial({ color: '#d6f5ff', transparent: true, opacity: .62 });
  const edgeGeometry = new THREE.EdgesGeometry(geometry, 33);
  const cubes = [[-.3, -.12, -.20], [.28, -.14, .49], [0, .3, .15]].map(([x, z, angle]) => {
    const cube = lab.mesh(geometry, ice, vessel);
    cube.add(new THREE.LineSegments(edgeGeometry, edge));
    cube.position.set(x, .56, z);
    cube.rotation.y = angle;
    cube.renderOrder = 2;
    return cube;
  });

  return (progress, change) => {
    const level = .04 + change * .47;
    setLevel(level);
    cubes.forEach((cube, i) => {
      const size = 1 - THREE.MathUtils.smoothstep(change, i * .06, .86 + i * .07);
      cube.visible = size > 0;
      cube.scale.set(size, size * 1.3, size);
      cube.position.y = .236 + level * .84 + .29 * size;
    });
  };
}

function addFreezing(lab) {
  const { vessel, setLevel } = addWaterVessel(lab, { shallow: true });
  const layer = new THREE.Group();
  vessel.add(layer);
  const material = new THREE.MeshPhysicalMaterial({ color: '#8edcff', roughness: .31, metalness: .14, clearcoat: 1, transparent: true, opacity: .9 });
  lab.mesh(new THREE.CylinderGeometry(.628, .604, .48, 48), material, layer).renderOrder = 2;

  const veins = Array.from({ length: 9 }, (_, i) => {
    const angle = i * 2.4;
    const direction = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const start = direction.clone().multiplyScalar(.11).setY(.243);
    const middle = direction.clone().multiplyScalar(.31).setY(.243);
    const end = direction.clone().multiplyScalar(.55).setY(.243);
    return [start, middle, middle, end, middle, end.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), .19)];
  }).flat();
  const frost = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(veins),
    new THREE.LineBasicMaterial({ color: '#e8fbff', transparent: true, opacity: .76 }));
  frost.renderOrder = 4;
  layer.add(frost);

  return (progress, change) => {
    setLevel(.48 * (1 - change));
    layer.visible = change > 0;
    const spread = Math.sqrt(change);
    const thickness = .16 + .84 * change;
    layer.scale.set(spread, thickness, spread);
    layer.position.y = .236 + .48 - .24 * thickness;
  };
}

function addVaporization(lab) {
  const { vessel, setLevel } = addWaterVessel(lab);
  const arrows = addVaporArrows(lab);
  const bubbleMotion = addBoilingBubbles(vessel);

  return (progress, change, elapsed) => {
    const level = .79 - change * .24;
    setLevel(level);
    bubbleMotion(level, progress, elapsed);
    arrows.forEach(({ arrow, material }, i) => {
      arrow.visible = progress > .28;
      arrow.position.y = .37 + level + .18 * (.5 + .5 * Math.sin(elapsed * 5 + i));
      material.opacity = Math.min(1, change * 1.55) * (.62 + .24 * Math.sin(elapsed * 4 + i));
    });
  };
}
