import * as THREE from 'three';

export function createWaterLab({ onBoard = false, thermal, apparatusOnly = false } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(onBoard ? '#0b1929' : '#142437');
  scene.fog = new THREE.Fog(scene.background, 8, 19);
  const camera = new THREE.PerspectiveCamera(onBoard ? 34 : 38, 1, 0.1, 40);
  const aim = new THREE.Vector3(0, onBoard ? 1.18 : 1.27, 0);
  camera.position.set(3.2, 2.12, 5.85);
  camera.lookAt(aim);

  const mesh = (geometry, material, parent = scene) => {
    const object = new THREE.Mesh(geometry, material);
    parent.add(object);
    return object;
  };
  const standard = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, ...extra });
  const ring = (radius, tube, material, parent, y) => {
    const band = mesh(new THREE.TorusGeometry(radius, tube, 10, 80), material, parent);
    band.rotation.x = Math.PI / 2;
    band.position.y = y;
    return band;
  };

  if (!apparatusOnly) {
    scene.add(new THREE.HemisphereLight('#c8e9ff', '#34456b', 2.1));
    const key = new THREE.DirectionalLight('#fff2df', 3.1);
    key.position.set(3, 5, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#67d9ff', 3.4);
    rim.position.set(-4, 3, -3);
    scene.add(rim);

    const floor = mesh(new THREE.PlaneGeometry(200, 200), standard(onBoard ? '#0c192b' : '#192c44', { roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -.17;
  }
  const platform = mesh(new THREE.CylinderGeometry(1.53, 1.62, .25, 96), standard(thermal === 'warm' ? '#825637' : '#385b76', { roughness: .45, metalness: .32 }));
  platform.position.y = -.03;
  const deck = mesh(new THREE.CylinderGeometry(1.48, 1.51, .07, 96), standard(thermal === 'warm' ? '#ae8866' : '#7497ac', { roughness: .47, metalness: .27 }));
  deck.position.y = .105;
  const accent = thermal === 'warm' ? '#ffb277' : thermal === 'cold' ? '#80cfff' : '#b1e7e5';
  ring(1.24, .014, standard(accent, { emissive: accent, emissiveIntensity: .45 }), scene, .146);
  ring(.92, .009, standard('#7fadb9'), scene, .147);

  return { scene, camera, aim, mesh, standard, ring };
}

export function addBoilingBubbles(vessel) {
  const shape = new THREE.SphereGeometry(.055, 12, 8);
  const material = new THREE.MeshBasicMaterial({ color: '#daffff', transparent: true, opacity: .52, depthWrite: false });
  const bubbles = Array.from({ length: 21 }, (_, i) => {
    const bubble = new THREE.Mesh(shape, material);
    const angle = i * 2.4;
    const radius = .47 * Math.sqrt((i + 1) / 21);
    bubble.position.set(Math.cos(angle) * radius, .25, Math.sin(angle) * radius);
    bubble.renderOrder = 4;
    vessel.add(bubble);
    return bubble;
  });
  return (level, strength, elapsed) => {
    bubbles.forEach((bubble, i) => {
      const travel = (elapsed * (.8 + (i % 5) * .09) + i * .171) % 1;
      bubble.visible = strength > i / 26;
      bubble.position.y = .24 + travel * level;
      bubble.scale.setScalar((.48 + (i % 4) * .12) * (1 + travel * .45));
    });
  };
}

export function addWaterVessel(lab, { shallow = false } = {}) {
  const { scene, mesh, standard, ring } = lab;
  const glass = new THREE.MeshPhysicalMaterial({ color: '#b3efff', transparent: true, opacity: .20, roughness: .15, metalness: .14, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  const glassEdge = standard('#a6d9e8', { roughness: .25, metalness: .45 });
  const cupProfile = [[0, .15], [.62, .15], [.67, .19], [.72, 1.48], [.71, 1.51], [.68, 1.51], [.67, 1.48], [.62, .23], [0, .23]];
  const vessel = new THREE.Group();
  scene.add(vessel);
  mesh(new THREE.LatheGeometry(cupProfile.map(([x, y]) => new THREE.Vector2(x, y)), 96), glass, vessel).renderOrder = 3;
  ring(.698, .025, glassEdge, vessel, 1.505);
  ring(.631, .023, glassEdge, vessel, .183);

  vessel.scale.set(shallow ? 1.38 : 1, shallow ? .64 : 1, shallow ? 1.38 : 1);

  const water = mesh(new THREE.CylinderGeometry(.648, .621, .61, 96), new THREE.MeshPhysicalMaterial({
    color: '#3daeb6', transparent: true, opacity: .8, roughness: .22, metalness: .14, clearcoat: 1, depthWrite: false
  }), vessel);
  water.renderOrder = 2;
  const surface = ring(.635, .013, standard('#96ffff', { emissive: '#36a3a0', emissiveIntensity: .35 }), vessel, .85);

  function setLevel(height) {
    water.visible = surface.visible = height > .025;
    water.scale.y = height / .61;
    water.position.y = .236 + height / 2;
    surface.position.y = .236 + height;
  }

  setLevel(.61);
  return { vessel, setLevel };
}

export function addVaporArrows({ scene, mesh }) {
  return [[-.29, .04], [.28, -.24], [.13, .32]].map(([x, z]) => {
    const arrow = new THREE.Group();
    arrow.position.set(x, .99, z);
    scene.add(arrow);
    const material = new THREE.MeshBasicMaterial({ color: '#adfbf0', transparent: true, opacity: 0, depthWrite: false });
    for (let j = 0; j < 3; j++) {
      const dash = mesh(new THREE.CylinderGeometry(.014, .014, .062, 8), material, arrow);
      dash.position.y = .105 * j;
      dash.renderOrder = 4;
    }
    const tip = mesh(new THREE.ConeGeometry(.055, .106, 18), material, arrow);
    tip.position.y = .34;
    tip.renderOrder = 4;
    return { arrow, material };
  });
}
