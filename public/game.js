import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

(() => {
  const PALETTE = [
    '#e63946', '#00d2ff', '#f4a261', '#2ec4b6',
    '#8338ec', '#ff6b35', '#ff006e', '#f1f5f9',
  ];

  const CAR_SPECS = {
    mustang67: { name: "'67 SHOTGUN MUSTANG", maxSpeed: 240, accel: 102, grip: 1.02, url: '/cars/2022_shotgun_67_mustang_fastback_weaver_customs.glb' },
    bmw:       { name: 'BMW i4 M50',         maxSpeed: 235, accel: 108, grip: 1.08, url: '/cars/2021_bmw_i4_m50_xdrive_g26.glb' },
    eb110:     { name: 'BUGATTI EB110 SS',   maxSpeed: 265, accel: 98,  grip: 1.00, url: '/cars/1992_bugatti_eb110_ss.glb' },
    bolide:    { name: 'BUGATTI BOLIDE',     maxSpeed: 290, accel: 112, grip: 0.96, url: '/cars/2021_bugatti_bolide.glb' },
    gt3:       { name: 'FORD MUSTANG GT3',   maxSpeed: 270, accel: 104, grip: 1.05, url: '/cars/ford_mustang_gt3.glb' },
    porsche:   { name: 'PORSCHE 911 GT3 RS', maxSpeed: 275, accel: 106, grip: 1.08, url: '/cars/custom-porsche-911-gt3-rs/source/porsche%20custom%20rim%20test.glb' },
  };

  // DOM refs
  const canvas = document.getElementById('roadCanvas');
  const toastEl = document.getElementById('toast');
  const screenHome = document.getElementById('screenHome');
  const screenLobby = document.getElementById('screenLobby');
  const hud = document.getElementById('hud');

  const driverNameInput = document.getElementById('driverName');
  const carPickerEl = document.getElementById('carPicker');
  const colorPickerEl = document.getElementById('colorPicker');
  const joinCodeInput = document.getElementById('joinCode');
  const roomsWrap = document.getElementById('roomsWrap');
  const roomsList = document.getElementById('roomsList');

  const lobbyCodeEl = document.getElementById('lobbyCode');
  const lobbyPlayersEl = document.getElementById('lobbyPlayers');
  const distanceSelect = document.getElementById('distanceSelect');
  const btnReady = document.getElementById('btnReady');
  const btnStartRace = document.getElementById('btnStartRace');
  const lobbyHint = document.getElementById('lobbyHint');

  const hudCode = document.getElementById('hudCode');
  const hudPos = document.getElementById('hudPos');
  const hudBiome = document.getElementById('hudBiome');
  const hudKm = document.getElementById('hudKm');
  const progressFill = document.getElementById('progressFill');
  const progressDots = document.getElementById('progressDots');
  const miniBoard = document.getElementById('miniBoard');
  const countdownBanner = document.getElementById('countdownBanner');
  const biomeToast = document.getElementById('biomeToast');
  const speedoCanvas = document.getElementById('speedoCanvas');
  const speedoCtx = speedoCanvas.getContext('2d');
  const btnMute = document.getElementById('btnMute');
  const compassArrow = document.getElementById('compassArrow');
  const hudDisp = document.getElementById('hudDisp');

  const finishOverlay = document.getElementById('finishOverlay');
  const finishTitle = document.getElementById('finishTitle');
  const finishSub = document.getElementById('finishSub');
  const finishList = document.getElementById('finishList');
  const btnRaceAgain = document.getElementById('btnRaceAgain');
  const btnBackLobby = document.getElementById('btnBackLobby');

  const labelsLayer = document.createElement('div');
  labelsLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:8;overflow:hidden;';
  document.getElementById('app').appendChild(labelsLayer);

  // Map Loading Banner
  const mapLoaderBanner = document.createElement('div');
  mapLoaderBanner.style.cssText = 'position:fixed;bottom:18px;left:18px;z-index:30;background:rgba(8,13,24,0.88);border:1px solid rgba(0,229,255,0.4);color:#00e5ff;padding:10px 16px;border-radius:10px;font:700 13px "Segoe UI",sans-serif;';
  mapLoaderBanner.textContent = 'Loading Space Loop City 3D Map... 0%';
  document.body.appendChild(mapLoaderBanner);

  // State
  let ws = null;
  let myId = null;
  let selectedCar = localStorage.getItem('h100_car') || 'mustang67';
  if (!CAR_SPECS[selectedCar]) selectedCar = 'mustang67';
  let selectedColor = localStorage.getItem('h100_color') || PALETTE[0];
  let currentRoom = null;
  let snapshot = null;

  let roadSpawn = { x: 0, y: 0.2, z: 0 };
  let playerDist = 0;
  let carX = 0;
  let carY = 0.5;
  let carZ = 0;
  let carHeading = 0;
  let playerSpeed = 0;
  let playerSteer = 0;
  let nitro = 100;
  let boosting = false;
  let braking = false;
  let toastTimer = null;
  const keys = { left: false, right: false, gas: false, brake: false, nitro: false };

  // Full 360° Free Camera Orbit State
  let camYawOffset = 0;
  let camPitchOffset = 0.28;
  let camZoom = 9.2;
  let isDraggingCam = false;
  let lastMouseX = null;
  let lastMouseY = null;

  const savedName = localStorage.getItem('h100_name');
  if (savedName) driverNameInput.value = savedName;

  // ---------------------------------------------------------------------------
  // Three.js Renderer, Atmospheric Sky & Lighting
  // ---------------------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xb8a38f, 0.0022);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 1400);

  const skyUniforms = {
    topColor: { value: new THREE.Color(0x4b6378) },
    bottomColor: { value: new THREE.Color(0xdcc6ad) },
    sunColor: { value: new THREE.Color(0xffe1b5) },
    sunDir: { value: new THREE.Vector3(0.4, 0.32, -0.85).normalize() },
    time: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y * 1.15, 0.0, 1.0);
        vec3 col = mix(bottomColor, topColor, pow(h, 0.6));
        float sunAmt = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * (pow(sunAmt, 14.0) * 0.4 + pow(sunAmt, 360.0) * 1.25);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1100, 24, 16), skyMat);
  scene.add(skyDome);

  const pmrem = new THREE.PMREMGenerator(renderer);
  {
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12), skyMat));
    scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  }

  const hemiLight = new THREE.HemisphereLight(0xffe8cf, 0x4b433b, 1.0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffe6c7, 2.3);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 360;
  sunLight.shadow.bias = -0.0005;
  const sc = 95;
  sunLight.shadow.camera.left = -sc;
  sunLight.shadow.camera.right = sc;
  sunLight.shadow.camera.top = sc;
  sunLight.shadow.camera.bottom = -sc;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // ---------------------------------------------------------------------------
  // Load Postwar City 3D Map (/map.glb) + Raycaster Collision
  // ---------------------------------------------------------------------------
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  const mapColliders = [];
  let mapBounds = { minX: -200, maxX: 200, minZ: -200, maxZ: 200, floorY: 0 };
  let destPos = { x: 120, z: -120 };
  let initialTripDist = 170;
  let mapReady = false;

  const raycaster = new THREE.Raycaster();
  const DOWN = new THREE.Vector3(0, -1, 0);

  function getCityGroundY(wx, wz, refY = carY) {
    if (!mapReady || mapColliders.length === 0) return 0;
    // Cast downward from 3.2m above current car Y so we land on streets/ramps without snapping onto roofs!
    raycaster.set(new THREE.Vector3(wx, refY + 3.2, wz), DOWN);
    raycaster.far = 40;
    const hits = raycaster.intersectObjects(mapColliders, false);
    if (hits.length > 0) return hits[0].point.y;
    return mapBounds.floorY;
  }

  function checkWallCollision(wx, wy, wz, dirX, dirZ, distCheck = 2.4) {
    if (!mapReady || mapColliders.length === 0) return false;
    raycaster.set(new THREE.Vector3(wx, wy + 0.9, wz), new THREE.Vector3(dirX, 0, dirZ).normalize());
    raycaster.far = distCheck;
    const hits = raycaster.intersectObjects(mapColliders, false);
    return hits.length > 0;
  }

  // Destination Beacon
  const beaconGroup = new THREE.Group();
  const beaconBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 4.8, 300, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff9f1c, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
  );
  beaconBeam.position.y = 150;
  const beaconRing = new THREE.Mesh(
    new THREE.TorusGeometry(10, 1.0, 10, 32),
    new THREE.MeshBasicMaterial({ color: 0x00e5ff })
  );
  beaconRing.position.y = 10;
  beaconGroup.add(beaconBeam, beaconRing);
  scene.add(beaconGroup);

  gltfLoader.load(
    '/map.glb',
    (gltf) => {
      const city = gltf.scene;
      city.updateMatrixWorld(true);
      let box = new THREE.Box3().setFromObject(city);
      let size = box.getSize(new THREE.Vector3());

      // Ensure realistic drivable street scale (if model is small, scale up so streets fit 4.65m cars)
      const maxHoriz = Math.max(size.x, size.z, 1);
      if (maxHoriz < 140) {
        const s = 320 / maxHoriz;
        city.scale.multiplyScalar(s);
        city.updateMatrixWorld(true);
        box = new THREE.Box3().setFromObject(city);
        size = box.getSize(new THREE.Vector3());
      } else if (maxHoriz > 1600) {
        const s = 900 / maxHoriz;
        city.scale.multiplyScalar(s);
        city.updateMatrixWorld(true);
        box = new THREE.Box3().setFromObject(city);
        size = box.getSize(new THREE.Vector3());
      }

      const center = box.getCenter(new THREE.Vector3());
      city.position.x -= center.x;
      city.position.z -= center.z;
      city.position.y -= box.min.y;
      city.updateMatrixWorld(true);

      box = new THREE.Box3().setFromObject(city);
      mapBounds = {
        minX: box.min.x + 8,
        maxX: box.max.x - 8,
        minZ: box.min.z + 8,
        maxZ: box.max.z - 8,
        floorY: box.min.y,
      };

      city.traverse((obj) => {
        if (obj.isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          mapColliders.push(obj);
        }
      });

      scene.add(city);
      mapReady = true;
      mapLoaderBanner.textContent = 'Space Loop City Ready!';
      setTimeout(() => mapLoaderBanner.remove(), 2000);

      // Scan city for a flat, open-sky ROAD surface to spawn the car cleanly!
      roadSpawn = findRoadSpawn(box);
      carX = roadSpawn.x;
      carZ = roadSpawn.z;
      carY = roadSpawn.y;

      destPos = { x: mapBounds.maxX * 0.72, z: mapBounds.minZ * 0.72 };
      const destY = getCityGroundY(destPos.x, destPos.z, 20);
      beaconGroup.position.set(destPos.x, destY, destPos.z);
      initialTripDist = Math.max(100, Math.hypot(destPos.x - carX, destPos.z - carZ));
    },
    (xhr) => {
      if (xhr.total > 0) {
        const pct = Math.min(100, Math.round((xhr.loaded / xhr.total) * 100));
        mapLoaderBanner.textContent = `Loading Space Loop City 3D Map... ${pct}%`;
      }
    },
    (err) => {
      console.error('Failed to load /map.glb:', err);
      mapLoaderBanner.textContent = 'Error loading map.glb!';
    }
  );

  function findRoadSpawn(box) {
    const up = new THREE.Vector3(0, 1, 0);
    const spanX = (box.max.x - box.min.x) * 0.65;
    const spanZ = (box.max.z - box.min.z) * 0.65;
    const steps = 11;
    let best = null;
    let bestScore = -Infinity;

    for (let ix = -5; ix <= 5; ix++) {
      for (let iz = -5; iz <= 5; iz++) {
        const tx = (ix / steps) * spanX;
        const tz = (iz / steps) * spanZ;
        raycaster.set(new THREE.Vector3(tx, box.max.y + 15, tz), DOWN);
        raycaster.far = (box.max.y - box.min.y) + 40;
        const hits = raycaster.intersectObjects(mapColliders, false);
        if (!hits.length) continue;

        for (const h of hits) {
          if (!h.face) continue;
          const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
          if (n.y < 0.96) continue; // must be flat horizontal

          // Check open sky / headroom above
          raycaster.set(new THREE.Vector3(tx, h.point.y + 0.5, tz), up);
          raycaster.far = 14;
          const ceil = raycaster.intersectObjects(mapColliders, false);
          if (ceil.length > 0 && ceil[0].distance < 6) continue;

          // Check flat neighborhood (+/- 2.5m) so we don't spawn on a narrow ledge
          const h1 = getCityGroundY(tx + 2.5, tz, h.point.y);
          const h2 = getCityGroundY(tx - 2.5, tz, h.point.y);
          const h3 = getCityGroundY(tx, tz + 2.5, h.point.y);
          if (Math.abs(h1 - h.point.y) > 0.45 || Math.abs(h2 - h.point.y) > 0.45 || Math.abs(h3 - h.point.y) > 0.45) {
            continue;
          }

          const nm = ((h.object.name || '') + ' ' + (h.object.parent?.name || '')).toLowerCase();
          const isRoadName = /road|street|asphalt|track|loop|lane|highway|ground|floor|pave/.test(nm);
          const distCenter = Math.hypot(tx, tz);
          const score = (isRoadName ? 500 : 0) + (ceil.length === 0 ? 120 : 0) - h.point.y * 2 - distCenter * 0.25;
          if (score > bestScore) {
            bestScore = score;
            best = { x: tx, y: h.point.y + 0.1, z: tz };
          }
        }
      }
    }
    if (best) return best;
    const fallbackY = getCityGroundY(0, 0, box.max.y);
    return { x: 0, y: fallbackY + 0.1, z: 0 };
  }

  // ---------------------------------------------------------------------------
  // 3D Car Loader (from D:\CAR_AG) + Fallback
  // ---------------------------------------------------------------------------
  const glbCache = new Map();

  function loadNormalizedGlb(url) {
    if (glbCache.has(url)) return glbCache.get(url);
    const p = new Promise((resolve, reject) => {
      gltfLoader.load(
        url,
        (gltf) => {
          const root = gltf.scene;
          root.updateMatrixWorld(true);
          let box = new THREE.Box3().setFromObject(root);
          let size = box.getSize(new THREE.Vector3());

          if (size.x > size.z * 1.15) {
            root.rotation.y = Math.PI / 2;
            root.updateMatrixWorld(true);
            box = new THREE.Box3().setFromObject(root);
            size = box.getSize(new THREE.Vector3());
          }
          root.rotation.y += Math.PI;
          root.updateMatrixWorld(true);
          box = new THREE.Box3().setFromObject(root);
          size = box.getSize(new THREE.Vector3());

          const scale = 4.65 / Math.max(size.x, size.z, 0.001);
          root.scale.multiplyScalar(scale);
          root.updateMatrixWorld(true);

          box = new THREE.Box3().setFromObject(root);
          const center = box.getCenter(new THREE.Vector3());
          root.position.x -= center.x;
          root.position.z -= center.z;
          root.position.y -= box.min.y;

          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          resolve(root);
        },
        undefined,
        reject
      );
    });
    glbCache.set(url, p);
    return p;
  }

  function buildCarWithGlb(carType, colorHex) {
    const group = new THREE.Group();
    const spec = CAR_SPECS[carType] || CAR_SPECS.mustang67;

    // Fallback placeholder while GLB streams
    const fallback = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.9, 4.4),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(colorHex), metalness: 0.6, roughness: 0.3 })
    );
    fallback.position.y = 0.55;
    group.add(fallback);

    // Nitro exhaust flames
    const flameMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.9 });
    const flameGeo = new THREE.ConeGeometry(0.14, 1.4, 10);
    flameGeo.rotateX(Math.PI / 2);
    const flameL = new THREE.Mesh(flameGeo, flameMat);
    flameL.position.set(-0.5, 0.42, 2.8);
    flameL.visible = false;
    const flameR = flameL.clone();
    flameR.position.x = 0.5;
    group.add(flameL, flameR);

    // Contact AO shadow
    const aoCanvas = document.createElement('canvas'); aoCanvas.width = aoCanvas.height = 64;
    const aoCtx = aoCanvas.getContext('2d');
    const aoGrad = aoCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
    aoGrad.addColorStop(0, 'rgba(0,0,0,0.7)');
    aoGrad.addColorStop(1, 'rgba(0,0,0,0)');
    aoCtx.fillStyle = aoGrad;
    aoCtx.fillRect(0, 0, 64, 64);
    const contactAo = new THREE.Mesh(
      new THREE.PlaneGeometry(3.0, 5.6),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(aoCanvas), transparent: true, depthWrite: false })
    );
    contactAo.rotation.x = -Math.PI / 2;
    contactAo.position.y = 0.04;
    group.add(contactAo);

    if (spec && spec.url) {
      loadNormalizedGlb(spec.url).then((template) => {
        fallback.visible = false;
        group.add(template.clone(true));
      });
    }

    return { group, flameL, flameR };
  }

  let playerCar = buildCarWithGlb(selectedCar, selectedColor);
  scene.add(playerCar.group);
  const remoteCars = new Map();

  function rebuildPlayerCar() {
    scene.remove(playerCar.group);
    playerCar = buildCarWithGlb(selectedCar, selectedColor);
    scene.add(playerCar.group);
  }

  // ---------------------------------------------------------------------------
  // UI Pickers & Helpers
  // ---------------------------------------------------------------------------
  carPickerEl.querySelectorAll('.car-card').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.car === selectedCar);
    btn.addEventListener('click', () => {
      selectedCar = btn.dataset.car;
      localStorage.setItem('h100_car', selectedCar);
      carPickerEl.querySelectorAll('.car-card').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      rebuildPlayerCar();
      if (currentRoom) send({ type: 'update_car', carType: selectedCar, color: selectedColor });
    });
  });

  PALETTE.forEach((col) => {
    const sw = document.createElement('div');
    sw.className = 'swatch' + (col === selectedColor ? ' active' : '');
    sw.style.background = col;
    sw.style.color = col;
    sw.addEventListener('click', () => {
      selectedColor = col;
      localStorage.setItem('h100_color', col);
      colorPickerEl.querySelectorAll('.swatch').forEach((s) => s.classList.remove('active'));
      sw.classList.add('active');
      rebuildPlayerCar();
      if (currentRoom) send({ type: 'update_car', carType: selectedCar, color: selectedColor });
    });
    colorPickerEl.appendChild(sw);
  });

  function showToast(msg, bg = 'rgba(255,77,77,0.94)') {
    toastEl.textContent = msg;
    toastEl.style.background = bg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2800);
  }
  function showScreen(name) {
    screenHome.classList.toggle('hidden', name !== 'home');
    screenLobby.classList.toggle('hidden', name !== 'lobby');
    hud.classList.toggle('hidden', name !== 'race');
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function formatTime(sec) {
    return `${Math.floor(sec / 60)}:${(sec % 60).toFixed(1).padStart(4, '0')}`;
  }
  function getOrdinal(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  // Engine Audio
  let audioCtx = null, engineOsc = null, engineGain = null, muted = false;
  function initAudio() {
    if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    engineOsc = audioCtx.createOscillator();
    engineGain = audioCtx.createGain();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 55;
    engineGain.gain.value = 0;
    const f = audioCtx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 340;
    engineOsc.connect(f); f.connect(engineGain); engineGain.connect(audioCtx.destination);
    engineOsc.start();
  }
  function updateEngineSound(speed, isBoost, active) {
    if (!audioCtx || !engineOsc || !engineGain) return;
    const now = audioCtx.currentTime;
    if (!active || muted) { engineGain.gain.setTargetAtTime(0, now, 0.08); return; }
    engineOsc.frequency.setTargetAtTime(52 + (speed / 280) * 165 + (isBoost ? 40 : 0), now, 0.06);
    engineGain.gain.setTargetAtTime(0.025 + Math.min(0.04, speed / 5000), now, 0.08);
  }
  btnMute.addEventListener('click', () => { muted = !muted; btnMute.textContent = muted ? '🔇' : '🔊'; });

  // WebSocket Client
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}`);
    ws.addEventListener('message', (e) => {
      try { handleServer(JSON.parse(e.data)); } catch (_) {}
    });
    ws.addEventListener('close', () => {
      showToast('Disconnected. Reconnecting...', 'rgba(255,159,28,0.92)');
      setTimeout(connect, 1800);
    });
  }
  function send(obj) { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); }
  function getName() {
    const n = driverNameInput.value.trim() || `DRIVER${Math.floor(Math.random() * 90 + 10)}`;
    localStorage.setItem('h100_name', n);
    return n;
  }
  function clearRemoteCars() {
    for (const rc of remoteCars.values()) { scene.remove(rc.model.group); rc.labelEl.remove(); }
    remoteCars.clear();
  }

  function handleServer(msg) {
    switch (msg.type) {
      case 'welcome': myId = msg.playerId; break;
      case 'rooms_list': renderRooms(msg.rooms || []); break;
      case 'error': showToast(msg.message || 'Error'); break;
      case 'joined_room':
        myId = msg.playerId; hudCode.textContent = msg.code;
        playerDist = 0; carX = roadSpawn.x; carZ = roadSpawn.z; carY = roadSpawn.y; carHeading = 0; playerSpeed = 0; nitro = 100;
        camYawOffset = 0; camPitchOffset = 0.28;
        clearRemoteCars(); finishOverlay.classList.add('hidden'); showScreen('lobby'); break;
      case 'left_room':
        currentRoom = null; snapshot = null; clearRemoteCars();
        updateEngineSound(0, false, false); showScreen('home'); break;
      case 'room_update':
        currentRoom = msg.room; renderLobby();
        if (currentRoom.state === 'lobby') { finishOverlay.classList.add('hidden'); updateEngineSound(0, false, false); showScreen('lobby'); }
        else if (currentRoom.state === 'countdown') {
          const me = currentRoom.players.find((p) => p.id === myId);
          playerDist = 0;
          carX = roadSpawn.x + (me ? (me.wx || 0) : 0);
          carZ = roadSpawn.z;
          carY = getCityGroundY(carX, carZ, roadSpawn.y + 2);
          carHeading = 0;
          playerSpeed = 0; nitro = 100;
          camYawOffset = 0; camPitchOffset = 0.28;
          finishOverlay.classList.add('hidden'); showScreen('race');
        }
        else if (currentRoom.state === 'racing') { showScreen('race'); }
        else if (currentRoom.state === 'ended') { renderFinishOverlay(); }
        break;
      case 'snapshot':
        snapshot = msg;
        if (msg.state === 'countdown' && msg.countdown > 0) {
          countdownBanner.textContent = String(msg.countdown);
          countdownBanner.classList.remove('hidden');
        } else { countdownBanner.classList.add('hidden'); }
        updateHudFromSnapshot();
        break;
    }
  }

  function renderRooms(list) {
    if (!list.length) { roomsWrap.classList.add('hidden'); return; }
    roomsWrap.classList.remove('hidden');
    roomsList.innerHTML = '';
    for (const r of list) {
      const row = document.createElement('div');
      row.className = 'room-item';
      row.innerHTML = `<span><strong>${r.code}</strong> · ${r.count}/${r.max}</span><button class="btn btn-small btn-outline">JOIN</button>`;
      row.querySelector('button').addEventListener('click', () => {
        initAudio();
        send({ type: 'join_room', code: r.code, name: getName(), carType: selectedCar, color: selectedColor });
      });
      roomsList.appendChild(row);
    }
  }

  function renderLobby() {
    if (!currentRoom) return;
    const isHost = currentRoom.hostId === myId;
    lobbyCodeEl.textContent = currentRoom.code;
    distanceSelect.value = String(currentRoom.targetKm);
    distanceSelect.disabled = !isHost;
    btnStartRace.style.display = isHost ? 'block' : 'none';
    const me = currentRoom.players.find((p) => p.id === myId);
    btnReady.textContent = me && me.ready ? 'UNREADY' : 'READY';
    lobbyPlayersEl.innerHTML = '';
    for (const p of currentRoom.players) {
      const spec = CAR_SPECS[p.carType] || CAR_SPECS.mustang67;
      const tags = [];
      if (p.id === currentRoom.hostId) tags.push('<span class="tag host">HOST</span>');
      if (p.ready) tags.push('<span class="tag ready">READY</span>');
      const div = document.createElement('div');
      div.className = 'player-slot';
      div.innerHTML = `<div class="slot-left"><span class="dot" style="background:${p.color}; box-shadow:0 0 10px ${p.color}"></span><div><div class="slot-name">${escapeHtml(p.name)}${p.id === myId ? ' (YOU)' : ''}</div><div class="slot-car">${spec.name}</div></div></div><div style="display:flex;gap:4px">${tags.join('')}</div>`;
      lobbyPlayersEl.appendChild(div);
    }
    lobbyHint.textContent = isHost ? 'Share the 4-letter room code with friends, then click START DRIVE!' : 'Waiting for the room host to start the drive...';
  }

  function renderFinishOverlay() {
    if (!currentRoom) return;
    finishOverlay.classList.remove('hidden');
    const isHost = currentRoom.hostId === myId;
    btnRaceAgain.style.display = isHost ? 'block' : 'none';
    btnBackLobby.style.display = isHost ? 'block' : 'none';
    const sorted = [...currentRoom.players].sort((a, b) => (a.finished && b.finished ? a.finishTime - b.finishTime : a.finished ? -1 : b.finished ? 1 : b.dist - a.dist));
    const myRank = sorted.findIndex((p) => p.id === myId) + 1;
    finishTitle.textContent = myRank === 1 ? '1ST PLACE!' : `FINISHED ${getOrdinal(myRank)}`;
    finishSub.textContent = 'Reached the Postwar City Destination!';
    finishList.innerHTML = sorted.map((p, i) => `<div class="finish-row"><span style="color:${p.color}">${i + 1}. ${escapeHtml(p.name)}</span><span>${p.finished ? formatTime(p.finishTime) : Math.round(p.dist) + 'm'}</span></div>`).join('');
  }

  document.getElementById('btnCreateRoom').addEventListener('click', () => { initAudio(); send({ type: 'create_room', name: getName(), carType: selectedCar, color: selectedColor, targetKm: 100 }); });
  document.getElementById('btnQuickJoin').addEventListener('click', () => { initAudio(); send({ type: 'quick_join', name: getName(), carType: selectedCar, color: selectedColor }); });
  document.getElementById('btnJoinRoom').addEventListener('click', () => {
    initAudio();
    const code = joinCodeInput.value.trim().toUpperCase();
    if (!code) { showToast('Enter a 4-letter room code.'); return; }
    send({ type: 'join_room', code, name: getName(), carType: selectedCar, color: selectedColor });
  });
  joinCodeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('btnJoinRoom').click(); });
  document.getElementById('btnRefreshRooms').addEventListener('click', () => send({ type: 'list_rooms' }));
  document.getElementById('btnCopyCode').addEventListener('click', () => { if (!currentRoom) return; navigator.clipboard?.writeText(currentRoom.code).catch(() => {}); showToast(`Copied room code: ${currentRoom.code}`, 'rgba(0,180,160,0.95)'); });
  document.getElementById('btnLeaveRoom').addEventListener('click', () => send({ type: 'leave_room' }));
  document.getElementById('btnExitRace').addEventListener('click', () => send({ type: 'leave_room' }));
  btnReady.addEventListener('click', () => send({ type: 'toggle_ready' }));
  btnStartRace.addEventListener('click', () => send({ type: 'start_race' }));
  distanceSelect.addEventListener('change', () => send({ type: 'set_target_km', targetKm: Number(distanceSelect.value) }));
  btnRaceAgain.addEventListener('click', () => send({ type: 'start_race' }));
  btnBackLobby.addEventListener('click', () => send({ type: 'return_lobby' }));

  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'w' || k === 'arrowup') keys.gas = true;
    if (k === 's' || k === 'arrowdown') keys.brake = true;
    if (k === 'a' || k === 'arrowleft') keys.left = true;
    if (k === 'd' || k === 'arrowright') keys.right = true;
    if (k === 'c') { camYawOffset = 0; camPitchOffset = 0.28; camZoom = 9.2; }
    if (k === ' ' || k === 'shift') { e.preventDefault(); keys.nitro = true; }
  });
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'w' || k === 'arrowup') keys.gas = false;
    if (k === 's' || k === 'arrowdown') keys.brake = false;
    if (k === 'a' || k === 'arrowleft') keys.left = false;
    if (k === 'd' || k === 'arrowright') keys.right = false;
    if (k === ' ' || k === 'shift') keys.nitro = false;
  });
  window.addEventListener('blur', () => {
    keys.left = keys.right = keys.gas = keys.brake = keys.nitro = false;
    isDraggingCam = false;
  });

  // Full 360° Camera Orbit (click canvas for Pointer Lock OR move/drag mouse + scroll zoom!)
  canvas.addEventListener('click', () => {
    if (currentRoom && (currentRoom.state === 'racing' || currentRoom.state === 'countdown')) {
      canvas.requestPointerLock?.();
    }
  });
  canvas.addEventListener('mousedown', (e) => {
    isDraggingCam = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  });
  window.addEventListener('mouseup', () => {
    isDraggingCam = false;
    lastMouseX = null;
    lastMouseY = null;
  });
  window.addEventListener('mousemove', (e) => {
    const isRacing = currentRoom && (currentRoom.state === 'racing' || currentRoom.state === 'countdown');
    if (!isRacing) return;
    let dx = 0, dy = 0;
    if (document.pointerLockElement === canvas) {
      dx = e.movementX || 0;
      dy = e.movementY || 0;
    } else if (isDraggingCam || e.target === canvas) {
      if (lastMouseX !== null) {
        dx = e.clientX - lastMouseX;
        dy = e.clientY - lastMouseY;
      }
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    }
    if (dx !== 0 || dy !== 0) {
      camYawOffset -= dx * 0.0085; // high sensitivity full 360° horizontal orbit
      camPitchOffset = Math.max(-0.15, Math.min(1.15, camPitchOffset + dy * 0.0065));
    }
  });
  window.addEventListener('wheel', (e) => {
    if (currentRoom && (currentRoom.state === 'racing' || currentRoom.state === 'countdown')) {
      camZoom = Math.max(4.8, Math.min(22, camZoom + e.deltaY * 0.01));
    }
  }, { passive: true });

  function stepPhysics(dt) {
    if (!currentRoom || currentRoom.state !== 'racing') { updateEngineSound(0, false, false); return; }
    const me = currentRoom.players.find((p) => p.id === myId);
    if (me && me.finished) { playerSpeed = Math.max(0, playerSpeed - 45 * dt); updateEngineSound(playerSpeed, false, false); return; }

    const spec = CAR_SPECS[selectedCar] || CAR_SPECS.mustang67;
    boosting = keys.nitro && nitro > 2 && keys.gas;
    nitro = boosting ? Math.max(0, nitro - 30 * dt) : Math.min(100, nitro + 9 * dt);
    braking = keys.brake;

    let topSpeed = spec.maxSpeed * (boosting ? 1.24 : 1.0);
    if (keys.gas) playerSpeed += spec.accel * (boosting ? 1.5 : 1.0) * dt * (1 - playerSpeed / (topSpeed * 1.15));
    else playerSpeed -= 34 * dt;
    if (keys.brake) playerSpeed -= 145 * dt;
    playerSpeed = Math.max(0, Math.min(topSpeed, playerSpeed));

    const steerInput = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    playerSteer += (steerInput - playerSteer) * Math.min(1, dt * 8);
    const turnRate = 1.75 * Math.min(1, playerSpeed / 45) * spec.grip;
    carHeading -= playerSteer * turnRate * dt;

    const fwdX = -Math.sin(carHeading);
    const fwdZ = -Math.cos(carHeading);
    const moveDist = (playerSpeed / 3.6) * dt;
    const nextX = Math.max(mapBounds.minX, Math.min(mapBounds.maxX, carX + fwdX * moveDist));
    const nextZ = Math.max(mapBounds.minZ, Math.min(mapBounds.maxZ, carZ + fwdZ * moveDist));

    // Building / Wall Collision Check
    if (playerSpeed > 3 && checkWallCollision(carX, carY, carZ, fwdX, fwdZ, 2.5)) {
      playerSpeed = 0;
    } else {
      carX = nextX;
      carZ = nextZ;
    }
    carY = getCityGroundY(carX, carZ, carY);

    // Distance = true displacement to Destination Beacon
    const remainingM = Math.hypot(destPos.x - carX, destPos.z - carZ);
    playerDist = Math.max(0, initialTripDist - remainingM);

    const angleToDest = Math.atan2(-(destPos.x - carX), -(destPos.z - carZ));
    compassArrow.style.transform = `rotate(${(((carHeading - angleToDest) * 180) / Math.PI).toFixed(1)}deg)`;
    hudDisp.textContent = `${(remainingM / 1000).toFixed(2)} km`;

    hudBiome.textContent = 'SPACE LOOP CITY • FREE ROAM';
    hudKm.textContent = `${Math.round(playerDist)} / ${Math.round(initialTripDist)} m`;
    progressFill.style.width = `${Math.min(100, (playerDist / Math.max(1, initialTripDist)) * 100)}%`;
    drawRoundSpeedometer(playerSpeed, nitro, boosting);
    updateEngineSound(playerSpeed, boosting, true);

    if (remainingM <= 20 && (!me || !me.finished)) {
      const maxM = (currentRoom.targetKm || 100) * 1000;
      send({ type: 'telemetry', dist: maxM, wx: carX, wy: carY, wz: carZ, heading: carHeading, speed: playerSpeed, steer: playerSteer, boosting, braking });
      if (me) me.finished = true;
      renderFinishOverlay();
    }
  }

  setInterval(() => {
    if (!currentRoom || currentRoom.state !== 'racing') return;
    send({ type: 'telemetry', dist: playerDist, wx: carX, wy: carY, wz: carZ, heading: carHeading, speed: playerSpeed, steer: playerSteer, boosting, braking });
  }, 50);

  function drawRoundSpeedometer(speed, nitroVal, isBoost) {
    const w = speedoCanvas.width;
    const h = speedoCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = w * 0.44;
    const startA = Math.PI * 0.75; // 135 deg
    const endA = Math.PI * 2.25;   // 405 deg (270 deg sweep)
    const maxKmh = 320;

    speedoCtx.clearRect(0, 0, w, h);

    // Outer dark dial & metallic bezel
    const bg = speedoCtx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
    bg.addColorStop(0, 'rgba(16, 24, 46, 0.95)');
    bg.addColorStop(1, 'rgba(6, 10, 20, 0.96)');
    speedoCtx.fillStyle = bg;
    speedoCtx.beginPath();
    speedoCtx.arc(cx, cy, r, 0, Math.PI * 2);
    speedoCtx.fill();

    speedoCtx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    speedoCtx.lineWidth = 4;
    speedoCtx.stroke();

    // Curved Nitro arc along bottom-outer rim
    const nStart = Math.PI * 0.30;
    const nSpan = Math.PI * 0.40;
    speedoCtx.strokeStyle = 'rgba(255,255,255,0.12)';
    speedoCtx.lineWidth = 6;
    speedoCtx.beginPath();
    speedoCtx.arc(cx, cy, r - 8, nStart, nStart + nSpan);
    speedoCtx.stroke();

    speedoCtx.strokeStyle = isBoost ? '#ff4d8d' : '#00e5ff';
    speedoCtx.lineWidth = 6;
    speedoCtx.beginPath();
    speedoCtx.arc(cx, cy, r - 8, nStart, nStart + nSpan * (nitroVal / 100));
    speedoCtx.stroke();

    // Tick marks & speed labels (0 to 320 km/h)
    for (let kmh = 0; kmh <= maxKmh; kmh += 10) {
      const frac = kmh / maxKmh;
      const ang = startA + frac * (endA - startA);
      const isMajor = kmh % 40 === 0;
      const isRed = kmh >= 240;
      const rIn = isMajor ? r - 20 : r - 13;
      const rOut = r - 6;

      speedoCtx.strokeStyle = isRed ? '#ff3b5c' : isMajor ? '#ffffff' : 'rgba(255,255,255,0.45)';
      speedoCtx.lineWidth = isMajor ? 2.5 : 1.2;
      speedoCtx.beginPath();
      speedoCtx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
      speedoCtx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
      speedoCtx.stroke();

      if (isMajor) {
        const tx = cx + Math.cos(ang) * (r - 34);
        const ty = cy + Math.sin(ang) * (r - 34);
        speedoCtx.fillStyle = isRed ? '#ff6b81' : '#cbd5e1';
        speedoCtx.font = 'bold 11px "Segoe UI", sans-serif';
        speedoCtx.textAlign = 'center';
        speedoCtx.textBaseline = 'middle';
        speedoCtx.fillText(String(kmh), tx, ty);
      }
    }

    // Digital readout & Gear in lower center
    const spd = Math.round(speed);
    const gear = spd < 3 ? 'N' : spd < 45 ? '1' : spd < 90 ? '2' : spd < 140 ? '3' : spd < 195 ? '4' : spd < 245 ? '5' : '6';
    speedoCtx.fillStyle = '#00e5ff';
    speedoCtx.font = '900 26px "Segoe UI", sans-serif';
    speedoCtx.textAlign = 'center';
    speedoCtx.fillText(String(spd), cx, cy + 28);

    speedoCtx.fillStyle = '#9aa7c7';
    speedoCtx.font = 'bold 9px "Segoe UI", sans-serif';
    speedoCtx.fillText(`KM/H • G${gear}`, cx, cy + 44);

    // Glowing analog needle
    const needleAng = startA + Math.min(1, speed / maxKmh) * (endA - startA);
    speedoCtx.save();
    speedoCtx.translate(cx, cy);
    speedoCtx.rotate(needleAng);
    speedoCtx.shadowColor = '#ff3b5c';
    speedoCtx.shadowBlur = 12;
    speedoCtx.fillStyle = '#ff3b5c';
    speedoCtx.beginPath();
    speedoCtx.moveTo(-14, -3.5);
    speedoCtx.lineTo(r - 16, -1.2);
    speedoCtx.lineTo(r - 16, 1.2);
    speedoCtx.lineTo(-14, 3.5);
    speedoCtx.closePath();
    speedoCtx.fill();
    speedoCtx.restore();

    // Center hub cap
    speedoCtx.fillStyle = '#e2e8f0';
    speedoCtx.beginPath();
    speedoCtx.arc(cx, cy, 8, 0, Math.PI * 2);
    speedoCtx.fill();
  }

  function updateHudFromSnapshot() {
    if (!snapshot || !currentRoom) return;
    const sorted = [...snapshot.players].sort((a, b) => b.dist - a.dist);
    const rank = sorted.findIndex((p) => p.id === myId) + 1;
    hudPos.textContent = `${getOrdinal(rank || 1)} / ${sorted.length}`;
    progressDots.innerHTML = sorted.map((p) => `<div class="p-dot" style="left:${Math.max(0, Math.min(100, (p.dist / Math.max(1, initialTripDist)) * 100))}%; background:${p.color}; z-index:${p.id === myId ? 3 : 1}"></div>`).join('');
    miniBoard.innerHTML = sorted.slice(0, 5).map((p, i) => `<div class="mb-row" style="border-left:3px solid ${p.color}"><span>${i + 1}. ${escapeHtml(p.name)}</span><span style="color:${p.id === myId ? '#00e5ff' : '#9aa7c7'}">${p.id === myId ? 'YOU' : `${Math.round(p.dist)}m`}</span></div>`).join('');
  }

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let lastTime = performance.now();
  let showcaseAngle = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    const isRacing = currentRoom && (currentRoom.state === 'racing' || currentRoom.state === 'countdown');
    if (isRacing && currentRoom.state === 'racing') stepPhysics(dt);

    const activeX = isRacing ? carX : roadSpawn.x;
    const activeZ = isRacing ? carZ : roadSpawn.z;
    const activeHeading = isRacing ? carHeading : 0;
    const groundY = getCityGroundY(activeX, activeZ, isRacing ? carY : roadSpawn.y + 5);

    playerCar.group.position.set(activeX, groundY + 0.05, activeZ);
    playerCar.group.rotation.set(0, activeHeading, -playerSteer * 0.04, 'YXZ');

    skyDome.position.copy(playerCar.group.position);
    beaconRing.rotation.y += dt * 1.6;
    playerCar.flameL.visible = boosting;
    playerCar.flameR.visible = boosting;

    if (isRacing) {
      const targetFov = boosting ? 74 : 62 + Math.min(6, playerSpeed / 55);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
      camera.updateProjectionMatrix();

      // Full 360° spherical orbit around the car!
      const orbitYaw = activeHeading + camYawOffset;
      const dist = camZoom + (boosting ? 1.2 : 0);
      const horiz = Math.cos(camPitchOffset) * dist;
      const desiredCamX = playerCar.group.position.x + Math.sin(orbitYaw) * horiz;
      const desiredCamZ = playerCar.group.position.z + Math.cos(orbitYaw) * horiz;
      const desiredCamY = Math.max(
        playerCar.group.position.y + 1.3 + Math.sin(camPitchOffset) * dist,
        getCityGroundY(desiredCamX, desiredCamZ, playerCar.group.position.y) + 1.4
      );
      camera.position.lerp(new THREE.Vector3(desiredCamX, desiredCamY, desiredCamZ), Math.min(1, dt * 14));
      camera.lookAt(
        playerCar.group.position.x,
        playerCar.group.position.y + 1.45,
        playerCar.group.position.z
      );
    } else {
      showcaseAngle += dt * 0.36;
      camera.fov = 48;
      camera.updateProjectionMatrix();
      const rad = 7.6;
      camera.position.set(
        playerCar.group.position.x + Math.sin(showcaseAngle) * rad,
        playerCar.group.position.y + 2.5,
        playerCar.group.position.z + Math.cos(showcaseAngle) * rad
      );
      camera.lookAt(playerCar.group.position.x, playerCar.group.position.y + 0.95, playerCar.group.position.z);
    }

    sunLight.position.set(playerCar.group.position.x + 65, playerCar.group.position.y + 90, playerCar.group.position.z - 55);
    sunLight.target.position.copy(playerCar.group.position);

    if (isRacing && snapshot) {
      const activeIds = new Set();
      for (const op of snapshot.players) {
        if (op.id === myId) continue;
        activeIds.add(op.id);
        let rc = remoteCars.get(op.id);
        if (!rc || rc.carType !== op.carType || rc.color !== op.color) {
          if (rc) { scene.remove(rc.model.group); rc.labelEl.remove(); }
          const model = buildCarWithGlb(op.carType, op.color);
          scene.add(model.group);
          const labelEl = document.createElement('div');
          labelEl.style.cssText = 'position:absolute;transform:translate(-50%,-100%);font:700 12px "Segoe UI",sans-serif;color:#fff;text-shadow:0 1px 4px #000;background:rgba(8,13,24,0.68);padding:2px 7px;border-radius:6px;white-space:nowrap;';
          labelsLayer.appendChild(labelEl);
          rc = { model, labelEl, carType: op.carType, color: op.color };
          remoteCars.set(op.id, rc);
        }
        const rx = op.wx || 0;
        const rz = op.wz || 0;
        const ry = op.wy !== undefined ? op.wy : getCityGroundY(rx, rz, 10);
        rc.model.group.position.lerp(new THREE.Vector3(rx, ry + 0.05, rz), 0.3);
        rc.model.group.rotation.set(0, op.heading || 0, 0, 'YXZ');
        rc.model.flameL.visible = !!op.boosting;
        rc.model.flameR.visible = !!op.boosting;

        const lp = rc.model.group.position.clone().add(new THREE.Vector3(0, 2.7, 0));
        lp.project(camera);
        if (lp.z < 1 && lp.z > -1) {
          rc.labelEl.style.left = `${(lp.x * 0.5 + 0.5) * window.innerWidth}px`;
          rc.labelEl.style.top = `${(-lp.y * 0.5 + 0.5) * window.innerHeight}px`;
          rc.labelEl.style.borderBottom = `2px solid ${op.color}`;
          rc.labelEl.textContent = `${op.name}`;
          rc.labelEl.style.display = 'block';
        } else { rc.labelEl.style.display = 'none'; }
      }
      for (const [id, rc] of remoteCars.entries()) {
        if (!activeIds.has(id)) { scene.remove(rc.model.group); rc.labelEl.remove(); remoteCars.delete(id); }
      }
    }

    renderer.render(scene, camera);
  }

  connect();
  requestAnimationFrame(frame);
})();
