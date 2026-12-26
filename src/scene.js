import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { W, H, ROWS } from './grid.js';
import { sun, breathsPerMinute, GB } from './data.js';

const PAD = 60;                       // sea cells kept around the land, for the surf
const ROW = 0.866;                    // rows of a staggered grid sit closer together
const DEPTH = H * ROW;
const toX = (w, h) => w + (h % 2 ? 0.5 : 0) - W / 2;
const toZ = (h) => h * ROW - DEPTH / 2;

/* ---------- land: which region each cell is in, and how far it is from the coast ---------- */
function readLand() {
  const region = new Int8Array(W * H).fill(-1);
  ROWS.split('/').forEach((row, h) => {
    let w = 0;
    for (const [, n, c] of row.matchAll(/(\d*)([a-n.])/g)) {
      const run = +(n || 1);
      if (c !== '.') region.fill(c.charCodeAt(0) - 97, h * W + w, h * W + w + run);
      w += run;
    }
  });
  const TW = W + PAD * 2, TH = H + PAD * 2;
  const isLand = (x, y) => x >= PAD && y >= PAD && x < PAD + W && y < PAD + H && region[(y - PAD) * W + x - PAD] >= 0;
  const flood = (from) => {           // distance to the nearest cell where from() is true
    const d = new Float32Array(TW * TH).fill(1e3);
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) if (from(x, y)) d[y * TW + x] = 0;
    const relax = (i, j, c) => { if (d[j] + c < d[i]) d[i] = d[j] + c; };
    for (let y = 1; y < TH; y++) for (let x = 1; x < TW - 1; x++) {
      const i = y * TW + x;
      relax(i, i - 1, 1); relax(i, i - TW, 1); relax(i, i - TW - 1, 1.41); relax(i, i - TW + 1, 1.41);
    }
    for (let y = TH - 2; y >= 0; y--) for (let x = TW - 2; x > 0; x--) {
      const i = y * TW + x;
      relax(i, i + 1, 1); relax(i, i + TW, 1); relax(i, i + TW + 1, 1.41); relax(i, i + TW - 1, 1.41);
    }
    return d;
  };
  const inland = flood((x, y) => !isLand(x, y));
  const offshore = flood(isLand);
  const cells = [];
  const dome = (w, h) => {
    if (w < 0 || h < 0 || w >= W || h >= H || region[h * W + w] < 0) return 0;
    return 8.5 * (1 - Math.exp(-inland[(h + PAD) * TW + w + PAD] / 10));
  };
  for (let h = 0; h < H; h++) for (let w = 0; w < W; w++) {
    const r = region[h * W + w];
    if (r < 0) continue;
    cells.push({ x: toX(w, h), z: toZ(h), r, dome: dome(w, h),
      nx: (dome(w - 2, h) - dome(w + 2, h)) / 4, nz: (dome(w, h - 2) - dome(w, h + 2)) / 4 });
  }
  const surf = new Uint8Array(TW * TH);
  offshore.forEach((d, i) => { surf[i] = Math.min(255, d * 5); });
  return { region, cells, surf, TW, TH };
}

/* ---------- shared shader code ---------- */
const LIFE = /* glsl */`
  uniform float uTime, uPhase, uPick;
  uniform vec4 uGrid[14];             // per region: wind, solar, gas (0 to 1), carbon (g)
  uniform float uCough[14];           // seconds since the region last coughed
  uniform vec3 uSun; uniform float uDay;
  // The land rises and falls like a chest: a slow wave from south to north.
  float rise(float dome, float z, int r) {
    float breath = 0.5 - 0.5 * cos(6.2832 * (uPhase + z * 0.0011));
    breath = pow(breath, 1.3);
    float jolt = exp(-uCough[r] * 3.2) * sin(uCough[r] * 17.0) * 0.34;
    return dome * (0.72 + 0.55 * breath + jolt) + (uPick == float(r) ? 1.6 : 0.0);
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  // Fresh grass when power is clean, straw as it gets dirtier, then scorched.
  vec3 lawn(float carbon) {
    vec3 c = mix(vec3(0.36, 0.66, 0.24), vec3(0.72, 0.70, 0.25), smoothstep(25.0, 115.0, carbon));
    c = mix(c, vec3(0.70, 0.42, 0.17), smoothstep(110.0, 200.0, carbon));
    return mix(c, vec3(0.27, 0.17, 0.13), smoothstep(200.0, 320.0, carbon));
  }
  vec3 lit(vec3 c, vec3 n) {
    float d = max(dot(normalize(n), normalize(uSun)), 0.0);
    vec3 day = c * (0.50 + 0.95 * d) * mix(vec3(1.0, 0.80, 0.62), vec3(1.0, 0.98, 0.93), smoothstep(0.0, 0.35, uDay));
    vec3 night = c * vec3(0.46, 0.60, 0.78) * (0.55 + 0.60 * d);
    return mix(night, day, smoothstep(-0.10, 0.14, uDay));
  }
  float focus(int r) { return uPick < 0.0 || uPick == float(r) ? 1.0 : 0.42; }
`;

export function createScene(canvas, { onPick, still }) {
  const land = readLand();
  const small = Math.min(innerWidth, innerHeight) < 600;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.75 : 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 10, 3000);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enablePan: false, enableDamping: true, dampingFactor: 0.06, rotateSpeed: 0.45,
    minPolarAngle: 0.15, maxPolarAngle: 1.25, minAzimuthAngle: -1.1, maxAzimuthAngle: 1.1 });

  const u = {
    uTime: { value: 0 }, uPhase: { value: 0 }, uPick: { value: -1 }, uDay: { value: 1 },
    uSun: { value: new THREE.Vector3(0.4, 1, 0.3) },
    uGrid: { value: Array.from({ length: 14 }, () => new THREE.Vector4()) },
    uCough: { value: new Array(14).fill(99) },
    uSea: { value: new THREE.Color() }, uFoam: { value: 1 },
  };

  /* ---------- soil: one hexagon per cell ---------- */
  const { cells } = land;
  const hex = new THREE.CylinderGeometry(0.62, 0.62, 1, 6, 1).translate(0, -0.5, 0);
  const soil = new THREE.InstancedBufferGeometry();
  soil.index = hex.index; soil.setAttribute('position', hex.attributes.position); soil.setAttribute('normal', hex.attributes.normal);
  const put = (geo, name, size, list) => geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(list), size));
  put(soil, 'aSpot', 4, cells.flatMap((c) => [c.x, c.z, c.dome, c.r]));
  put(soil, 'aTilt', 2, cells.flatMap((c) => [c.nx, c.nz]));
  soil.instanceCount = cells.length;
  const ground = new THREE.Mesh(soil, new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: LIFE + /* glsl */`
      attribute vec4 aSpot; attribute vec2 aTilt; varying vec3 vCol;
      void main() {
        int r = int(aSpot.w + 0.5);
        float top = rise(aSpot.z, aSpot.y, r) + 1.2;
        vec3 p = vec3(aSpot.x + position.x, position.y < -0.5 ? -1.0 : top, aSpot.y + position.z);
        float wall = 1.0 - step(0.5, normal.y);
        vec3 base = mix(lawn(uGrid[r].w) * 0.42, vec3(0.40, 0.29, 0.19), wall);
        vCol = lit(base, mix(vec3(aTilt.x, 1.0, aTilt.y), normal + vec3(0, 0.3, 0), wall)) * focus(r);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `varying vec3 vCol; void main() { gl_FragColor = vec4(vCol, 1.0); }`,
  }));
  ground.frustumCulled = false; scene.add(ground);

  /* ---------- grass: a few blades per cell, bent by each region's wind power ---------- */
  const blade = new THREE.BufferGeometry();
  const SEG = 3, bp = [], bi = [];
  for (let i = 0; i < SEG; i++) { const t = i / SEG, half = 0.5 * (1 - t * 0.55); bp.push(-half, t, 0, half, t, 0); }
  bp.push(0, 1, 0);
  for (let i = 0; i < SEG - 1; i++) { const a = i * 2; bi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  bi.push(SEG * 2 - 2, SEG * 2 - 1, SEG * 2);
  const grass = new THREE.InstancedBufferGeometry();
  grass.setIndex(bi); grass.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  const per = small ? 4 : 7, spot = [], look = [], tilt = [];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const c of cells) for (let i = 0; i < per; i++) {
    spot.push(c.x + (rnd() - 0.5) * 1.1, c.z + (rnd() - 0.5) * 1.0, c.dome, c.r);
    look.push(rnd() * 6.283, 0.65 + rnd() * 0.7, rnd()); tilt.push(c.nx, c.nz);
  }
  put(grass, 'aSpot', 4, spot); put(grass, 'aLook', 3, look); put(grass, 'aTilt', 2, tilt);
  grass.instanceCount = cells.length * per;
  const lawn = new THREE.Mesh(grass, new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide,
    vertexShader: LIFE + /* glsl */`
      attribute vec4 aSpot; attribute vec3 aLook; attribute vec2 aTilt; varying vec3 vCol;
      void main() {
        int r = int(aSpot.w + 0.5); vec4 g = uGrid[r]; float t = position.y;
        // Gusts roll across the country from the south west.
        vec2 way = normalize(vec2(0.86, -0.5));
        vec2 at = aSpot.xy * 0.045 - way * uTime * (0.25 + 1.15 * g.x);
        float gust = noise(at) * 0.72 + noise(at * 2.7 + 9.0) * 0.28;
        float bend = 0.10 + g.x * (0.25 + 1.55 * smoothstep(0.32, 0.85, gust)) + 0.10 * sin(uTime * 1.7 + aLook.x * 5.0) * (0.3 + g.x);
        float len = 3.3 * aLook.y * mix(1.0, 0.62, smoothstep(170.0, 320.0, g.w)) * smoothstep(0.0, 2.5, aSpot.z + 0.8);
        vec2 side = vec2(cos(aLook.x), sin(aLook.x));
        float wide = 0.52 * position.x;
        vec2 lean = way * bend + side.yx * 0.22;
        float k = t * t;
        vec3 p = vec3(aSpot.x, rise(aSpot.z, aSpot.y, r) + 1.1, aSpot.y);
        p.xz += side * wide + lean * k * len * 0.85;
        p.y += len * t * (1.0 - 0.38 * min(bend, 1.6) * t);
        vec3 c = lawn(g.w) * (0.80 + 0.36 * aLook.z);
        vec3 tip = mix(c * 1.32 + 0.05, vec3(0.96, 0.97, 0.80), 0.44 * g.x * smoothstep(0.45, 0.9, gust));
        tip = mix(tip, vec3(1.0, 0.80, 0.22), clamp(g.y * 3.2, 0.0, 0.85) * step(0.35, aLook.z));   // solar gilds the tips
        vCol = lit(mix(c * 0.40, tip, pow(t, 0.8)), vec3(aTilt.x, 0.9, aTilt.y) + vec3(lean.x, 0.0, lean.y) * 0.25) * focus(r);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `varying vec3 vCol; void main() { gl_FragColor = vec4(vCol, 1.0); }`,
  }));
  lawn.frustumCulled = false; scene.add(lawn);

  /* ---------- sea ---------- */
  const surf = new THREE.DataTexture(land.surf, land.TW, land.TH, THREE.RedFormat);
  surf.magFilter = surf.minFilter = THREE.LinearFilter; surf.unpackAlignment = 1; surf.needsUpdate = true;
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { ...u, uSurf: { value: surf } },
    vertexShader: `varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: LIFE.replace(/float rise[\s\S]*?\n  }\n/, '') + /* glsl */`
      varying vec3 vP; uniform sampler2D uSurf; uniform vec3 uSea; uniform float uFoam;
      void main() {
        vec2 uv = vec2((vP.x + ${(W / 2 + PAD).toFixed(1)}) / ${land.TW}.0, (vP.z / ${ROW} + ${(H / 2 + PAD).toFixed(1)}) / ${land.TH}.0);
        float d = texture2D(uSurf, clamp(uv, 0.0, 1.0)).r * 51.0;
        float wob = noise(vP.xz * 0.12 + uTime * 0.05) * 2.6;
        float ring = smoothstep(0.80, 1.0, sin((d + wob) * 0.95 - uPhase * 6.2832)) * exp(-d * 0.085);
        float shelf = exp(-d * 0.07);
        vec3 c = uSea * (1.0 + 0.30 * shelf) + ring * 0.20 * uFoam;
        c += (noise(vP.xz * vec2(0.05, 0.16) + uTime * 0.12) - 0.5) * 0.022;
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  sea.position.y = -0.8; scene.add(sea);

  /* ---------- smoke: more of it where more gas is burning ---------- */
  const puffs = small ? 1800 : 3600, sp = [], sl = [];
  for (let i = 0; i < puffs; i++) {
    const c = cells[Math.floor(rnd() * cells.length)];
    sp.push(c.x, c.dome, c.z); sl.push(rnd(), rnd(), rnd(), c.r);
  }
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  smokeGeo.setAttribute('aLot', new THREE.Float32BufferAttribute(sl, 4));
  const uSize = { value: 1 };
  const smoke = new THREE.Points(smokeGeo, new THREE.ShaderMaterial({
    uniforms: { ...u, uSize }, transparent: true, depthWrite: false,
    vertexShader: LIFE + /* glsl */`
      attribute vec4 aLot; uniform float uSize; varying float vA;
      void main() {
        int r = int(aLot.w + 0.5); vec4 g = uGrid[r];
        float age = fract(uTime * (0.045 + 0.03 * aLot.y) + aLot.x);
        float burst = exp(-uCough[r] * 0.9);
        float amount = step(aLot.z, clamp(g.z * 1.35 + burst * 0.25, 0.0, 1.0)) * step(0.03, g.z);
        vec3 p = position; p.y = rise(position.y, position.z, r) + 3.0 + age * (17.0 + 12.0 * aLot.y);
        p.xz += vec2(0.86, -0.5) * age * age * (6.0 + 34.0 * g.x);
        p.xz += (vec2(noise(vec2(age * 4.0, aLot.x * 90.0)), noise(vec2(aLot.y * 90.0, age * 4.0))) - 0.5) * 7.0 * age;
        vA = amount * smoothstep(0.0, 0.12, age) * pow(1.0 - age, 1.4) * (0.42 + 0.35 * burst) * focus(r);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = vA > 0.001 ? uSize * (3.5 + 17.0 * age) / -mv.z : 0.0;
      }`,
    fragmentShader: `varying float vA; uniform float uDay;
      void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = vA * smoothstep(1.0, 0.1, d);
        gl_FragColor = vec4(mix(vec3(0.50, 0.55, 0.60), vec3(0.90, 0.87, 0.82), smoothstep(-0.1, 0.2, uDay)), a); }`,
  }));
  smoke.frustumCulled = false; scene.add(smoke);

  /* ---------- camera ---------- */
  let frame = { left: 0, right: 0, top: 0, bottom: 0 };
  const fit = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const fw = Math.max(80, w - frame.left - frame.right), fh = Math.max(80, h - frame.top - frame.bottom);
    // Far enough back for the whole island to fit in the free part of the screen.
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const dist = Math.max((DEPTH * 0.93) / (2 * half * (fh / h)), (W * 1.30) / (2 * half * camera.aspect * (fw / w)));
    controls.minDistance = dist * 0.25; controls.maxDistance = dist * 1.25;
    const dir = camera.position.lengthSq() ? camera.position.clone().sub(controls.target).normalize() : new THREE.Vector3(0.0, 0.80, 0.60).normalize();
    controls.target.set(0, 0, 0);
    camera.position.copy(dir.multiplyScalar(dist));
    camera.setViewOffset(w, h, -(frame.left - frame.right) / 2, -(frame.top - frame.bottom) / 2, w, h);
    uSize.value = h * renderer.getPixelRatio() * 1.9;
    controls.update();
  };
  const ro = new ResizeObserver(fit); ro.observe(canvas);

  /* ---------- tapping a region ---------- */
  const ray = new THREE.Raycaster(), hit = new THREE.Vector3(), level = new THREE.Plane(new THREE.Vector3(0, 1, 0), -7);
  let down = null;
  const regionAt = (e) => {
    const b = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), camera);
    if (!ray.ray.intersectPlane(level, hit)) return -1;
    const h = Math.round((hit.z + DEPTH / 2) / ROW), w = Math.round(hit.x + W / 2 - (h % 2 ? 0.5 : 0));
    for (let ring = 0; ring < 4; ring++) for (let dy = -ring; dy <= ring; dy++) for (let dx = -ring; dx <= ring; dx++) {
      const x = w + dx, y = h + dy;
      if (x >= 0 && y >= 0 && x < W && y < H && land.region[y * W + x] >= 0) return land.region[y * W + x];
    }
    return -1;
  };
  const onDown = (e) => { down = [e.clientX, e.clientY]; };
  const onUp = (e) => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 7) onPick(regionAt(e));
    down = null;
  };
  canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointerup', onUp);

  /* ---------- time ---------- */
  const want = Array.from({ length: 14 }, () => new THREE.Vector4());
  const sky = { carbon: 60, day: 1, sun: new THREE.Vector3(0.3, 1, 0.4) };
  const next = Array.from({ length: 14 }, () => 2 + rnd() * 8);
  const CLEAN = new THREE.Color(0.055, 0.33, 0.40), DIRTY = new THREE.Color(0.40, 0.29, 0.18), NIGHT = new THREE.Color(0.030, 0.105, 0.150);
  let carbon = null, day = 1, last = 0, raf = 0, clock = 0;
  const listeners = { breath: null, cough: null };

  const tick = (ms) => {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (ms - last) / 1000 || 0.016); last = ms;
    const ease = carbon === null ? 1 : 1 - Math.exp(-dt * 4);
    if (carbon === null) { carbon = sky.carbon; day = sky.day; u.uSun.value.copy(sky.sun); }
    want.forEach((v, i) => u.uGrid.value[i].lerp(v, ease));
    carbon += (sky.carbon - carbon) * ease; day += (sky.day - day) * ease; u.uSun.value.lerp(sky.sun, ease); u.uDay.value = day;
    if (!still) {
      clock += dt; u.uTime.value = clock;
      u.uPhase.value += (dt * breathsPerMinute(carbon)) / 60;
      for (let r = 0; r < 14; r++) {                // the more gas, the more often it coughs
        u.uCough.value[r] += dt; next[r] -= dt * Math.max(0, u.uGrid.value[r].z - 0.12) * 3;
        if (next[r] <= 0) { u.uCough.value[r] = 0; next[r] = 2.5 + Math.random() * 6; listeners.cough?.(u.uGrid.value[r].z); }
      }
    } else { u.uTime.value = 12; u.uPhase.value = 0.4; }
    const light = THREE.MathUtils.smoothstep(day, -0.10, 0.16);
    u.uSea.value.copy(CLEAN).lerp(DIRTY, THREE.MathUtils.smoothstep(carbon, 70, 240)).lerp(NIGHT, (1 - light) * 0.78);
    u.uFoam.value = 0.45 + 0.55 * light;
    listeners.breath?.(0.5 - 0.5 * Math.cos(6.2832 * u.uPhase.value), u.uGrid.value);
    controls.update(); renderer.render(scene, camera);
  };
  fit(); raf = requestAnimationFrame(tick);

  return {
    show(step) {
      step.places.slice(0, 14).forEach((p, i) => want[i].set(p.mix.wind / 100, p.mix.solar / 100, p.mix.gas / 100, p.carbon));
      sky.carbon = step.places[GB].carbon;
      const s = sun(step.time); sky.day = s.height;
      sky.sun.set(s.height > -0.05 ? s.east * 0.9 : 0.5, Math.max(0.35, s.height * 1.3 + 0.25), 0.55);
    },
    pick(r) { u.uPick.value = r; },
    inset(f) { frame = f; fit(); },
    on(name, fn) { listeners[name] = fn; },
    stop() {
      cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose();
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointerup', onUp);
    },
  };
}
