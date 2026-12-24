import * as THREE from 'three';
import { addVaporArrows, addWaterVessel, createWaterLab } from './water-lab.js';

export function createCondensationScene({ onBoard = false, apparatusOnly = false } = {}) {
  const lab = createWaterLab({ onBoard, apparatusOnly });
  const { scene, camera, aim, mesh, standard, ring } = lab;
  const { vessel, setLevel } = addWaterVessel(lab);

  const lid = new THREE.Group();
  scene.add(lid);
  const lidMaterial = standard('#426b93', { roughness: .27, metalness: .46, emissive: '#144d7b', emissiveIntensity: .15 });
  mesh(new THREE.CylinderGeometry(.84, .86, .13, 80), lidMaterial, lid);
  ring(.851, .028, standard('#b1eafa', { metalness: .55, roughness: .2 }), lid, -.046);
  ring(.64, .008, standard('#87b9d1'), lid, .069);
  const handle = mesh(new THREE.CylinderGeometry(.196, .235, .145, 40), standard('#183750', { roughness: .34, metalness: .32 }), lid);
  handle.position.y = .126;
  ring(.197, .011, standard('#95c4d2', { metalness: .45, roughness: .3 }), lid, .195);

  const dropletShape = new THREE.LatheGeometry([[0, .58], [.31, .27], [.72, -.24], [.83, -.56], [.65, -.88], [.38, -1.04], [0, -1.1]]
    .reverse().map(([x, y]) => new THREE.Vector2(x, y)), 24);
  const dropletMaterial = new THREE.MeshPhysicalMaterial({ color: '#82ecff', roughness: .12, metalness: .23, clearcoat: 1, emissive: '#1d7896', emissiveIntensity: .57 });
  const drops = Array.from({ length: 18 }, (_, i) => {
    const object = mesh(dropletShape, dropletMaterial, lid);
    const angle = i * 2.4;
    const radius = .69 * Math.sqrt((i + 1) / 18);
    const size = .045 + .032 * (.5 + .5 * Math.sin(i * 34.1));
    object.position.set(Math.cos(angle) * radius, -.09, Math.sin(angle) * radius);
    return { object, size };
  });

  const arrows = addVaporArrows(lab);

  const startLid = apparatusOnly ? new THREE.Vector3(-1.26, .26, -.33) : new THREE.Vector3(-1.18, 2.45, -.05);
  const endLid = new THREE.Vector3(0, 1.84, 0);

  function update(showVapor, lidProgress, dropProgress, now) {
    lid.position.lerpVectors(startLid, endLid, lidProgress);
    if (apparatusOnly) lid.position.y += .78 * Math.sin(lidProgress * Math.PI);
    lid.rotation.z = apparatusOnly ? .14 * Math.sin(lidProgress * Math.PI) : (1 - lidProgress) * .18;
    lidMaterial.emissiveIntensity = lidProgress > 0 ? .55 : .15;
    drops.forEach(({ object, size }, index) => {
      const sizeFactor = size * THREE.MathUtils.smoothstep(dropProgress, index / 25, (index + 6) / 25);
      object.visible = sizeFactor > 0;
      object.scale.setScalar(sizeFactor);
    });
    arrows.forEach(({ arrow, material }, index) => {
      arrow.visible = showVapor;
      arrow.position.y = .96 + .10 * (.5 + .5 * Math.sin(now * .003 + index));
      material.opacity = (1 - .65 * dropProgress) * (.73 + .22 * Math.sin(now * .002 + index));
    });
  }

  update(false, 0, 0, 0);
  return { scene, camera, aim, lid, vessel, setLevel, update };
}
