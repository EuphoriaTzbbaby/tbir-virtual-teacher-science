/**
 * 三维科学教室的场景、灯光与机位预设。
 */
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xe5efeb);

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    this.camera.position.set(0.05, 1.60, 4.38);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(-0.30, 1.45, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.0;
    this.controls.maxDistance = 7.5;
    this.controls.minPolarAngle = 0.35;
    this.controls.maxPolarAngle = 1.62;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.7;

    this._buildLights();
    this._buildRoom();

    this.camTween = null;
    this.views = {
      medium: { pos: new THREE.Vector3(0.05, 1.60, 4.38), target: new THREE.Vector3(-0.30, 1.45, 0) },
      close: { pos: new THREE.Vector3(0.62, 1.60, 1.15), target: new THREE.Vector3(0.55, 1.48, 0.05) },
      // 面部特写（口型/表情验收用）
      face: { pos: new THREE.Vector3(0.60, 1.56, 1.02), target: new THREE.Vector3(0.52, 1.50, 0.02) },
      wide: { pos: new THREE.Vector3(0.40, 2.30, 6.10), target: new THREE.Vector3(-0.25, 1.40, -0.30) },
      // 被试模式：画面更宽，把板书与教师拉近一点，避免大片空场
      subject: { pos: new THREE.Vector3(0.20, 1.66, 3.52), target: new THREE.Vector3(-0.28, 1.50, 0) }
    };
    this.setView('medium', true);
    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
  }

  setPersonalComposition(board, teacher) {
    board.position.set(-1.04, 1.42, -0.88);
    board.rotation.y = 0.09;
    board.scale.setScalar(0.83);
    teacher.position.set(0.41, 0, 0.20);
    teacher.rotation.y = -0.10;
    this.views.medium.pos.set(-0.27, 1.43, 3.60);
    this.views.medium.target.set(-0.40, 1.01, -0.22);
    this.views.close.pos.set(0.51, 1.55, 1.75);
    this.views.close.target.set(0.28, 1.34, 0.20);
    this.setView('medium', true);
  }

  /** 画质档位：high / low（低配机自动降级，保证帧率与稳定） */
  setQuality(level = 'high', silent = false) {
    const low = level === 'low';
    this.quality = level;
    this.renderer.setPixelRatio(low ? 1 : Math.min(devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !low;
    this.scene.traverse((o) => {
      if (o.isMesh && o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => { m.needsUpdate = true; });
      }
    });
    this.lowSpec = low;
    if (!silent) console.info('[stage] quality ->', level);
  }

  resize() {
    const el = this.canvas.parentElement;
    const w = el.clientWidth, h = el.clientHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    const framing = this.controls.enabled ? Math.max(1, 1.55 / Math.max(this.camera.aspect, .72)) : 1;
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(18)) * framing));
    this.camera.updateProjectionMatrix();
  }

  setView(name, instant = false) {
    const v = this.views[name];
    if (!v) return;
    this.viewName = name;
    this.boardFocused = false;
    if (instant) {
      this.camTween = null;
      this.camera.position.copy(v.pos);
      this.controls.target.copy(v.target);
      this.controls.update();
      return;
    }
    this._tweenView(v.pos, v.target);
  }

  focusBoard(screen) {
    const target = screen.getWorldPosition(new THREE.Vector3());
    const normal = screen.getWorldDirection(new THREE.Vector3());
    const scale = screen.getWorldScale(new THREE.Vector3());
    const { width, height } = screen.geometry.parameters;
    const fitHeight = Math.max(height * scale.y * 1.18, width * scale.x * 1.08 / this.camera.aspect);
    const distance = fitHeight / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.boardFocused = true;
    this._tweenView(target.clone().addScaledVector(normal, distance), target);
  }

  restoreView() {
    if (this.boardFocused) this.setView(this.viewName);
  }

  _tweenView(position, target) {
    this.camTween = {
      t: 0,
      fromPos: this.camera.position.clone(),
      fromTgt: this.controls.target.clone(),
      toPos: position.clone(),
      toTgt: target.clone()
    };
  }

  _buildLights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xf0f8ff, 0xc3a783, 1.28));

    const key = new THREE.DirectionalLight(0xfff3df, 1.55);
    key.position.set(2.6, 4.2, 4.2);
    key.target.position.set(0.5, 1.2, 0);
    s.add(key.target);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -3;
    key.shadow.camera.right = 3;
    key.shadow.camera.top = 3.4;
    key.shadow.camera.bottom = -1;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 14;
    key.shadow.bias = -0.0012;
    key.shadow.normalBias = 0.02;
    s.add(key);
    const fill = new THREE.DirectionalLight(0xe4f3ff, .44);
    fill.position.set(-3, 2.4, .9);
    s.add(fill);
  }

  _gradientTexture(stops, w = 512, h = 512) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, h);
    stops.forEach(([p, col]) => g.addColorStop(p, col));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _radialTexture(inner = 'rgba(127,212,232,1)', outer = 'rgba(0,0,0,0)') {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 126);
    g.addColorStop(0, inner);
    g.addColorStop(0.55, inner.replace(/,\s*1\)$/, ',0.22)'));
    g.addColorStop(1, outer);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  _buildRoom() {
    const room = this.scene;
    const matte = color => new THREE.MeshStandardMaterial({ color, roughness: .86 });
    const box = (size, position, material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
      mesh.position.set(...position);
      room.add(mesh);
      return mesh;
    };
    const ivory = matte(0xfff7e7);
    const wood = matte(0xd7a574);
    const mint = matte(0x8ab9aa);
    const frame = matte(0xf7fcf4);

    const floorCanvas = document.createElement('canvas');
    floorCanvas.width = floorCanvas.height = 256;
    const floorContext = floorCanvas.getContext('2d');
    const planks = ['#dfbb94', '#e9c6a1', '#e1bc96', '#ecc9a5'];
    planks.forEach((color, index) => {
      const y = index * 64;
      floorContext.fillStyle = color;
      floorContext.fillRect(0, y, 256, 64);
      floorContext.fillStyle = '#b48b663a';
      floorContext.fillRect(0, y, 256, 2);
      floorContext.fillRect(index % 2 ? 140 : 36, y, 2, 64);
    });
    const floorMap = new THREE.CanvasTexture(floorCanvas);
    floorMap.colorSpace = THREE.SRGBColorSpace;
    floorMap.wrapS = floorMap.wrapT = THREE.RepeatWrapping;
    floorMap.repeat.set(8, 14);
    floorMap.anisotropy = 4;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24),
      new THREE.MeshStandardMaterial({ map: floorMap, roughness: .85 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    room.add(floor);

    box([16, 6, .14], [0, 3, -3.45], ivory).receiveShadow = true;
    box([16, .93, .09], [0, .47, -3.345], mint).receiveShadow = true;
    box([16, .054, .12], [0, .943, -3.30], frame);
    box([16, .10, .12], [0, .05, -3.27], wood);

    const skyMap = this._gradientTexture([[0, '#acd7ed'], [.67, '#d9f1f7'], [1, '#f2f8df']]);
    box([2.36, 1.70, .085], [1.65, 1.96, -3.33], frame);
    box([2.18, 1.50, .018], [1.65, 1.96, -3.28],
      new THREE.MeshBasicMaterial({ map: skyMap, toneMapped: false }));
    box([.045, 1.56, .035], [1.65, 1.96, -3.25], frame);
    box([2.22, .045, .035], [1.65, 2.02, -3.25], frame);
    box([2.45, .065, .22], [1.65, 1.10, -3.23], wood);

    box([1.33, .57, .49], [2.11, .39, -2.98], mint);
    box([1.42, .063, .54], [2.11, .70, -2.98], wood);
    for (const x of [1.78, 2.44]) {
      box([.61, .47, .037], [x, .38, -2.715], matte(0xc2dfd3));
      box([.12, .032, .035], [x, .48, -2.685], ivory);
    }

    const pot = new THREE.Mesh(new THREE.CylinderGeometry(.15, .105, .21, 20), matte(0xce795d));
    pot.position.set(2.54, .835, -2.98);
    room.add(pot);
    const leafGeo = new THREE.SphereGeometry(1, 10, 6);
    const leafMaterial = matte(0x578f62);
    for (const [x, y, angle] of [[-.14, 1.04, .83], [-.10, 1.16, .67], [0, 1.29, .08], [.11, 1.10, -.72], [.13, 1.23, -.61]]) {
      const leaf = new THREE.Mesh(leafGeo, leafMaterial);
      leaf.scale.set(.06, .16, .032);
      leaf.position.set(2.54 + x, y, -2.97);
      leaf.rotation.z = angle;
      room.add(leaf);
    }

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, .95), new THREE.MeshBasicMaterial({
      map: this._radialTexture('rgba(33,42,26,1)', 'rgba(33,42,26,0)'), transparent: true, opacity: .26, depthWrite: false
    }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(.50, .012, .22);
    room.add(shadow);
  }

  update(dt) {
    if (this.camTween) {
      this.camTween.t += dt / 0.9;
      const k = 1 - Math.pow(1 - Math.min(1, this.camTween.t), 3);
      this.camera.position.lerpVectors(this.camTween.fromPos, this.camTween.toPos, k);
      this.controls.target.lerpVectors(this.camTween.fromTgt, this.camTween.toTgt, k);
      if (this.camTween.t >= 1) this.camTween = null;
    }
    this.controls.update();

  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
