// 圣诞魔法 · Christmas Magic
// Three.js 粒子圣诞树 + MediaPipe 手势 / 表情识别（全部在浏览器本地运行）
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = (s) => document.querySelector(s);
const TAU = Math.PI * 2;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const gauss = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * Math.random()); };
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const nowSec = () => performance.now() / 1000;

/* ============================================================
 * 状态
 * ============================================================ */
const S = {
  mode: 'idle',            // idle | camera | mouse
  morph: 0, morphTarget: 0, // 0 = 星河, 1 = 圣诞树
  rotY: 0, spin: 0, handSpin: 0,
  tilt: 0, tiltTarget: 0,
  scale: 1, scaleTarget: 1,
  bright: 1, brightTarget: 1,
  pulse: 0,
  snow: 1, snowTarget: 1, stormLock: false,
  goldLock: false,
  theme: 0,
  gesture: 'none', hands: 0,
  palm: { x: 0.5, y: 0.5 }, tip: { x: 0.5, y: 0.5 }, tipValid: false,
  face: { present: false, smile: 0, jaw: 0, brow: 0, blink: 0 },
  blinkHeld: 0, blinkFired: false, smiling: false, browUp: false, jawOpen: false,
  countdown: null, countShown: 0, photoPending: false, photoOpen: false, openHeld: 0,
  ar: false, music: true,
  cd: {},
};
function ready(key, sec) {
  const t = nowSec();
  if ((S.cd[key] || 0) > t) return false;
  S.cd[key] = t + sec;
  return true;
}

/* ============================================================
 * 渲染器 / 场景 / 后期
 * ============================================================ */
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const VERSION = 'v5';
const TOUCH = matchMedia('(pointer:coarse)').matches;   // 手机 / 平板
renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
const PR = renderer.getPixelRatio();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03050d);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 300);
camera.position.set(0, 1.2, 23);
camera.lookAt(0, 1.5, 0);
scene.add(camera);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.75, 0.35, 0.24);
composer.addPass(bloom);
// 照片挂件画在辉光之后的独立图层里，保证人脸清晰、不被冲白
const overlay = new THREE.Scene();
const overlayPass = new RenderPass(overlay, camera); overlayPass.clear = false; overlayPass.clearDepth = true;
composer.addPass(overlayPass);
composer.addPass(new OutputPass());

/* ============================================================
 * 主题配色
 * ============================================================ */
const THEMES = [
  { name: '经典红绿', fol: ['#0c6e35', '#43d17c'], orn: ['#ff2a44', '#ffcc55', '#f3f0ff'], light: '#ffcf7a', galaxy: '#6f8cff' },
  { name: '冰雪奇缘', fol: ['#1a4f96', '#8fdcff'], orn: ['#ffffff', '#6fd0ff', '#c4b0ff'], light: '#e2f6ff', galaxy: '#7fd0ff' },
  { name: '玫瑰金',   fol: ['#8f2a60', '#ff94c2'], orn: ['#ffd98a', '#ffffff', '#ff4f86'], light: '#ffe1b0', galaxy: '#ff8fd0' },
  { name: '午夜金',   fol: ['#6e5217', '#ffcf73'], orn: ['#ffffff', '#ff4155', '#ffe8a3'], light: '#fff0c4', galaxy: '#ffb85c' },
];
const themeUniformKeys = ['uFolA', 'uFolB', 'uOrnA', 'uOrnB', 'uOrnC', 'uLight', 'uGalaxy'];
function themeColors(t) {
  return {
    uFolA: new THREE.Color(t.fol[0]), uFolB: new THREE.Color(t.fol[1]),
    uOrnA: new THREE.Color(t.orn[0]), uOrnB: new THREE.Color(t.orn[1]), uOrnC: new THREE.Color(t.orn[2]),
    uLight: new THREE.Color(t.light), uGalaxy: new THREE.Color(t.galaxy),
  };
}
let themeTarget = themeColors(THEMES[0]);

/* ============================================================
 * 粒子圣诞树（同时存储“树形”和“星河”两套坐标，在 shader 中变形）
 * ============================================================ */
const N = 9000;
const TREE_BASE = -5.2, TREE_H = 10.6, TREE_R = 4.4;
const TOP_Y = TREE_BASE + TREE_H + 0.55;
const treeRadius = (h) => TREE_R * (1 - h) * (0.72 + 0.28 * (1 - ((h * 6.5) % 1))) + 0.05;

const aTree = new Float32Array(N * 3), aScatter = new Float32Array(N * 3);
const aRand = new Float32Array(N * 2), aKind = new Float32Array(N), aSize = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const r = Math.random();
  let kind, x, y, z, size;
  if (r < 0.72) {            // 针叶
    kind = 0;
    const h = 1 - Math.sqrt(Math.random());
    const ang = Math.random() * TAU;
    const rad = treeRadius(h) * Math.pow(Math.random(), 0.35);
    x = Math.cos(ang) * rad; z = Math.sin(ang) * rad; y = TREE_BASE + h * TREE_H;
    size = rand(0.9, 2.0);
  } else if (r < 0.86) {     // 螺旋灯带
    kind = 2;
    const tt = Math.random();
    const h = tt * 0.97;
    const ang = tt * TAU * 8 + (Math.random() < 0.5 ? 0 : Math.PI);
    const rad = treeRadius(h) * 1.03;
    x = Math.cos(ang) * rad; z = Math.sin(ang) * rad; y = TREE_BASE + h * TREE_H;
    size = rand(1.5, 2.6);
  } else if (r < 0.93) {     // 彩球
    kind = 1;
    const h = 1 - Math.sqrt(Math.random()) * 0.95;
    const ang = Math.random() * TAU;
    const rad = treeRadius(h) * rand(0.92, 1.02);
    x = Math.cos(ang) * rad; z = Math.sin(ang) * rad; y = TREE_BASE + h * TREE_H;
    size = rand(3.2, 5.4);
  } else {                   // 地面光环
    kind = 3;
    const rad = 2 + Math.pow(Math.random(), 0.6) * 6.5;
    const ang = Math.random() * TAU;
    x = Math.cos(ang) * rad; z = Math.sin(ang) * rad; y = TREE_BASE - 0.15 + rand(-0.05, 0.05);
    size = rand(0.7, 1.6);
  }
  aTree.set([x, y, z], i * 3);

  // 星河：三条旋臂 + 少量远处星尘（未倾斜，倾斜在 shader 里做）
  let sx, sy, sz;
  if (Math.random() < 0.9) {
    const rr = 1.2 + Math.pow(Math.random(), 0.85) * 15;
    const arm = (Math.random() * 3) | 0;
    const a = arm * TAU / 3 + rr * 0.42 + gauss() * 0.22;
    sx = Math.cos(a) * rr + gauss() * 0.5;
    sz = Math.sin(a) * rr + gauss() * 0.5;
    sy = gauss() * 0.45 * (1.2 - rr / 18);
  } else {
    const u = rand(-1, 1), th = rand(0, TAU), s = Math.sqrt(1 - u * u), R = rand(16, 26);
    sx = s * Math.cos(th) * R; sy = u * R * 0.6; sz = s * Math.sin(th) * R;
  }
  aScatter.set([sx, sy, sz], i * 3);
  aRand[i * 2] = Math.random(); aRand[i * 2 + 1] = Math.random();
  aKind[i] = kind; aSize[i] = size;
}
const treeGeo = new THREE.BufferGeometry();
treeGeo.setAttribute('position', new THREE.BufferAttribute(aTree, 3));
treeGeo.setAttribute('aTree', new THREE.BufferAttribute(aTree, 3));
treeGeo.setAttribute('aScatter', new THREE.BufferAttribute(aScatter, 3));
treeGeo.setAttribute('aRand', new THREE.BufferAttribute(aRand, 2));
treeGeo.setAttribute('aKind', new THREE.BufferAttribute(aKind, 1));
treeGeo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));

const treeUniforms = {
  uTime: { value: 0 }, uMorph: { value: 0 }, uPR: { value: PR }, uBright: { value: 1 },
  uPulse: { value: 0 }, uTilt: { value: 0.95 },
};
for (const k of themeUniformKeys) treeUniforms[k] = { value: themeTarget[k].clone() };

const treeMat = new THREE.ShaderMaterial({
  uniforms: treeUniforms,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */`
    uniform float uTime, uMorph, uPR, uBright, uPulse, uTilt;
    uniform vec3 uFolA, uFolB, uOrnA, uOrnB, uOrnC, uLight, uGalaxy;
    attribute vec3 aTree, aScatter; attribute vec2 aRand; attribute float aKind, aSize;
    varying vec3 vColor;
    mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
    void main(){
      float m = clamp((uMorph - aRand.x * 0.4) / 0.6, 0.0, 1.0);
      m = m * m * (3.0 - 2.0 * m);

      vec3 g = aScatter;
      g.xz = rot(uTime * 0.55 / (1.0 + length(g.xz) * 0.22)) * g.xz;   // 星河差速旋转
      g.yz = rot(uTilt) * g.yz;

      vec3 t = aTree;
      t.xz *= 1.0 + 0.015 * sin(uTime * 1.6 + aRand.y * 40.0);         // 呼吸

      float sw = m * (1.0 - m) * 4.0;                                    // 变形时的漩涡
      vec3 p = mix(g, t, m);
      p.xz = rot(sw * (1.5 + aRand.y * 2.5)) * p.xz;
      p.y += sw * (aRand.x - 0.5) * 3.0;

      p.xz *= 1.0 + uPulse * (0.25 + aRand.y * 0.4);                     // Ho Ho Ho 冲击波
      p.y  += uPulse * (aRand.x - 0.5) * 1.6;

      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;

      vec3 c; float tw = 1.0;
      if (aKind < 0.5) {
        c = mix(uFolA, uFolB, aRand.y) * (0.3 + 0.25 * aRand.x);
      } else if (aKind < 1.5) {
        float q = fract(aRand.y * 7.13);
        c = (q < 0.34 ? uOrnA : (q < 0.67 ? uOrnB : uOrnC)) * 0.9;
        tw = 0.85 + 0.15 * sin(uTime * 2.0 + aRand.x * 30.0);
      } else if (aKind < 2.5) {
        float s = 0.5 + 0.5 * sin(uTime * 4.0 + aRand.y * 60.0);
        c = uLight * (0.12 + 0.6 * s * s) * (0.6 + 0.5 * uBright);
        tw = 0.75 + 0.5 * s;
      } else {
        c = mix(uFolB, uLight, aRand.y) * 0.3;
      }
      vec3 gc = mix(uGalaxy, vec3(1.0, 0.95, 0.88), aRand.x * aRand.x) * (0.18 + 0.5 * aRand.y);
      c = mix(gc, c, m);
      c *= uBright;
      vColor = c;
      gl_PointSize = aSize * tw * uPR * (60.0 / -mv.z) * (0.85 + 0.15 * uBright);
    }`,
  fragmentShader: /* glsl */`
    varying vec3 vColor;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      float a = smoothstep(0.5, 0.0, d); a *= a;
      float core = smoothstep(0.14, 0.0, d);
      gl_FragColor = vec4(vColor * (1.0 + core * 1.4), a);
    }`,
});
const treeGroup = new THREE.Group();
scene.add(treeGroup);
const treePoints = new THREE.Points(treeGeo, treeMat);
treePoints.frustumCulled = false;
treeGroup.add(treePoints);

/* ---------- 顶部星星 ---------- */
function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,236,190,.85)');
  g.addColorStop(0.45, 'rgba(255,190,90,.22)'); g.addColorStop(1, 'rgba(255,170,60,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const starGroup = new THREE.Group();
treeGroup.add(starGroup);
{
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.34 : 0.82, a = i / 10 * TAU + Math.PI / 2;
    i ? shape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.05, bevelSegments: 2 });
  geo.center();
  var starMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.75, 0.75) }));
  starGroup.add(starMesh);
  var starGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  starGlow.scale.set(5, 5, 1);
  starGroup.add(starGlow);
}

/* ============================================================
 * 照片挂件：上传的照片挂在树上；散成星河时绕着中心飘
 * ============================================================ */
const PKEY = 'christmas-magic-photos', MAX_PHOTOS = 12;
let photoUrls = (() => { try { return JSON.parse(localStorage.getItem(PKEY)) || []; } catch { return []; } })();
const savePhotos = () => { try { localStorage.setItem(PKEY, JSON.stringify(photoUrls)); } catch (e) { console.warn(e); toast('照片太多，浏览器存不下了'); } };
Object.assign(S, { vHold: 0, vLatched: false, mouseN: null });
const photoLayer = new THREE.Group(); overlay.add(photoLayer);
const photos = [];
function photoTexture(img) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.translate(128, 128);
  const hg = x.createRadialGradient(0, 14, 60, 0, 14, 126); hg.addColorStop(0, 'rgba(255,217,138,.55)'); hg.addColorStop(1, 'rgba(255,217,138,0)'); x.fillStyle = hg; x.fillRect(-128, -128, 256, 256);
  x.save(); x.beginPath(); x.arc(0, 14, 92, 0, TAU); x.clip();
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, sc = Math.max(184 / w, 184 / h);
  x.drawImage(img, -w * sc / 2, 14 - h * sc / 2, w * sc, h * sc);
  const vg = x.createRadialGradient(0, 14, 62, 0, 14, 94); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(40,20,0,.32)'); x.fillStyle = vg; x.fillRect(-100, -90, 200, 200);
  x.restore();
  const rg = x.createLinearGradient(-90, -70, 90, 100); rg.addColorStop(0, '#fff1bf'); rg.addColorStop(0.5, '#e9a23b'); rg.addColorStop(1, '#ffe7a6');
  x.strokeStyle = rg; x.lineWidth = 11; x.beginPath(); x.arc(0, 14, 92, 0, TAU); x.stroke();
  x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 1.5; x.beginPath(); x.arc(0, 14, 85, 0, TAU); x.stroke();
  const cg = x.createLinearGradient(-16, 0, 16, 0); cg.addColorStop(0, '#b9822a'); cg.addColorStop(0.5, '#ffe7a6'); cg.addColorStop(1, '#b9822a');
  x.fillStyle = cg; x.fillRect(-15, -96, 30, 16); x.strokeStyle = '#ffd98a'; x.lineWidth = 4; x.beginPath(); x.arc(0, -106, 10, 0, TAU); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function layoutPhotos() {
  const n = photos.length;
  photos.forEach((p, i) => {
    const h = n === 1 ? 0.45 : 0.8 - 0.68 * i / (n - 1), a = i * 2.39996 + 0.5, R = TREE_R * (1 - h) * 0.9 + 0.3;   // 黄金角螺旋，由上到下均匀分布
    p.tree.set(Math.cos(a) * R, TREE_BASE + h * TREE_H, Math.sin(a) * R);
    p.a0 = i / n * TAU; p.r = 7.2 + (i % 2) * 2.6; p.y0 = ((i % 3) - 1) * 1.5;
  });
}
async function rebuildPhotos() {
  for (const p of photos) { photoLayer.remove(p.sprite); p.sprite.material.map.dispose(); p.sprite.material.dispose(); }
  photos.length = 0;
  const imgs = await Promise.all(photoUrls.map((url) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = url; })));
  imgs.forEach((im) => {
    if (!im) return;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: photoTexture(im), transparent: true, depthWrite: false, depthTest: false }));
    photoLayer.add(sprite);
    photos.push({ sprite, tree: new THREE.Vector3(), a0: 0, r: 8, y0: 0, phase: rand(0, TAU), delay: Math.random(), focus: 0, grow: 0, front: 1, mm: 0, sx: 0, sy: 0 });
  });
  layoutPhotos(); renderPhotoUI();
}
function addPhotoImage(img) {      // 统一裁成 384 的方图再存，12 张也只有几百 KB
  if (photoUrls.length >= MAX_PHOTOS) return false;
  const c = document.createElement('canvas'); c.width = c.height = 384; const x = c.getContext('2d'), w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, sc = Math.max(384 / w, 384 / h);
  x.drawImage(img, (384 - w * sc) / 2, (384 - h * sc) / 2, w * sc, h * sc);
  photoUrls.push(c.toDataURL('image/jpeg', 0.86)); return true;
}
function renderPhotoUI() {
  document.querySelectorAll('.photoList').forEach((box) => {
    box.innerHTML = '';
    photoUrls.forEach((url, i) => {
      const d = document.createElement('div'); d.className = 'ph'; d.style.backgroundImage = `url(${url})`; d.title = '点击删除';
      d.onclick = () => { photoUrls.splice(i, 1); savePhotos(); rebuildPhotos(); }; box.appendChild(d);
    });
    if (photoUrls.length < MAX_PHOTOS) { const a = document.createElement('div'); a.className = 'ph add'; a.textContent = '+'; a.title = '添加照片'; a.onclick = () => $('#file').click(); box.appendChild(a); }
  });
  $('#phCount').textContent = `${photoUrls.length} / ${MAX_PHOTOS}`;
}
$('#file').onchange = async (e) => {
  let full = false;
  for (const f of [...e.target.files]) {
    if (!f.type.startsWith('image/')) continue;
    await new Promise((res) => { const im = new Image(); im.onload = () => { if (!addPhotoImage(im)) full = true; URL.revokeObjectURL(im.src); res(); }; im.onerror = res; im.src = URL.createObjectURL(f); });
  }
  e.target.value = ''; savePhotos(); await rebuildPhotos();
  if (full) toast(`最多放 ${MAX_PHOTOS} 张照片`); else if (S.mode !== 'idle') toast('🖼️ 照片已经<b>挂上树</b>了');
};
$('#btnPhotos').onclick = () => { $('#photoPanel').classList.toggle('hide'); if (innerWidth <= 720) $('#help').classList.add('hide'); };
const _pw = new THREE.Vector3(), _pn = new THREE.Vector3();
function updatePhotos(dt, t) {
  photoLayer.rotation.copy(treeGroup.rotation); photoLayer.scale.copy(treeGroup.scale); photoLayer.updateMatrixWorld();
  if (!photos.length) return;
  // 指向哪张照片，哪张就放大（摄像头：食指；鼠标：光标）
  const fp = S.mode === 'camera' ? (S.gesture === 'point' && S.tipValid ? S.tip : null) : (S.mode === 'mouse' ? S.mouseN : null);
  const asp = innerWidth / innerHeight, ct = Math.cos(0.95), st = Math.sin(0.95); let bestI = -1, bestD = 0.1;
  photos.forEach((p, i) => {
    const m0 = clamp((S.morph - p.delay * 0.35) / 0.65, 0, 1), mm = m0 * m0 * (3 - 2 * m0);
    const a = p.a0 + t * 0.1, fx_ = Math.cos(a) * p.r, fz = Math.sin(a) * p.r, fy = p.y0 + Math.sin(t * 0.6 + p.phase) * 0.4;
    _pn.set(fx_, ct * fy + st * fz, -st * fy + ct * fz);            // 和星河同样的倾角
    p.sprite.position.lerpVectors(_pn, p.tree, mm); p.mm = mm;
    p.sprite.getWorldPosition(_pw); p.front = clamp(_pw.z / 2.5 + 0.5, 0, 1);
    _pw.project(camera); p.sx = (_pw.x + 1) / 2; p.sy = (1 - _pw.y) / 2;
    if (fp) { const d = Math.hypot((p.sx - fp.x) * asp, p.sy - fp.y); if (d < bestD && (p.front > 0.4 || mm < 0.5)) { bestD = d; bestI = i; } }
  });
  photos.forEach((p, i) => {
    p.focus += ((i === bestI ? 1 : 0) - p.focus) * Math.min(1, dt * 8); p.grow = Math.min(1, p.grow + dt * 2.5);
    const base = 3.3 + (2.0 - 3.3) * p.mm, depth = 0.76 + 0.24 * p.front;
    p.sprite.scale.setScalar(base * depth * (1 + p.focus * 1.2) * p.grow * (2 - p.grow));
    p.sprite.material.opacity = Math.max(p.focus, (0.28 + 0.72 * p.front) * p.mm + (0.6 + 0.4 * p.front) * (1 - p.mm));
    p.sprite.material.color.setScalar(0.55 + 0.45 * Math.max(p.front, p.focus));
    p.sprite.material.rotation = Math.sin(t * 1.3 + p.phase) * 0.07 * (1 - p.focus);
    p.sprite.renderOrder = p.focus > 0.3 ? 9 : (p.front > 0.5 ? 5 : 1);
  });
}

/* ============================================================
 * 通用点精灵材质（雪花 / 星空 / 特效）
 * ============================================================ */
function makePointsMaterial(twinkle = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { uPR: { value: PR }, uTime: { value: 0 }, uTwinkle: { value: twinkle } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
      uniform float uPR, uTime, uTwinkle;
      varying vec3 vColor; varying float vAlpha;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 1.0 - uTwinkle * 0.5 * (1.0 + sin(uTime * 2.3 + position.x * 12.7 + position.y * 7.3));
        vColor = aColor; vAlpha = aAlpha * tw;
        gl_PointSize = aSize * uPR * (60.0 / -mv.z);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vColor; varying float vAlpha;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.0, d); a *= a;
        float core = smoothstep(0.12, 0.0, d);
        gl_FragColor = vec4(vColor * (1.0 + core * 1.2), a * vAlpha);
      }`,
  });
}
function pointsGeometry(n, dynamic) {
  const g = new THREE.BufferGeometry();
  const mk = (k, size) => {
    const a = new THREE.BufferAttribute(new Float32Array(n * size), size);
    if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(k, a); return a.array;
  };
  return { g, pos: mk('position', 3), col: mk('aColor', 3), size: mk('aSize', 1), alpha: mk('aAlpha', 1) };
}

/* ---------- 远景星空 ---------- */
const skyMat = makePointsMaterial(0.8);
{
  const n = 1600, P = pointsGeometry(n, false);
  for (let i = 0; i < n; i++) {
    const u = rand(-1, 1), th = rand(0, TAU), s = Math.sqrt(1 - u * u), R = rand(70, 110);
    P.pos.set([s * Math.cos(th) * R, u * R * 0.7 + 10, s * Math.sin(th) * R - 30], i * 3);
    const w = rand(0.5, 1); P.col.set([w * 0.8, w * 0.85, w], i * 3);
    P.size[i] = rand(1.5, 4.5); P.alpha[i] = rand(0.25, 0.9);
  }
  const sky = new THREE.Points(P.g, skyMat); sky.frustumCulled = false; scene.add(sky);
}

/* ---------- 雪花 ---------- */
const SNOW_N = 5000, SNOW_BASE = 1800;
const snowMat = makePointsMaterial(0);
const snow = pointsGeometry(SNOW_N, true);
const snowSpeed = new Float32Array(SNOW_N), snowPhase = new Float32Array(SNOW_N), snowAlpha0 = new Float32Array(SNOW_N);
for (let i = 0; i < SNOW_N; i++) {
  snow.pos.set([rand(-30, 30), rand(-10, 16), rand(-18, 12)], i * 3);
  snow.col.set([0.85, 0.9, 1.0], i * 3);
  snow.size[i] = rand(1.2, 3.2);
  snowSpeed[i] = rand(0.8, 2.2); snowPhase[i] = rand(0, TAU); snowAlpha0[i] = rand(0.35, 0.85);
}
const snowPoints = new THREE.Points(snow.g, snowMat); snowPoints.frustumCulled = false; scene.add(snowPoints);

/* ---------- 粒子特效池（烟花 / 魔法棒 / 金雨） ---------- */
class FX {
  constructor(cap) {
    this.cap = cap; this.i = 0;
    this.P = pointsGeometry(cap, true);
    this.vel = new Float32Array(cap * 3); this.life = new Float32Array(cap); this.max = new Float32Array(cap);
    this.grav = new Float32Array(cap); this.drag = new Float32Array(cap); this.size0 = new Float32Array(cap); this.flick = new Uint8Array(cap);
    this.points = new THREE.Points(this.P.g, makePointsMaterial(0));
    this.points.frustumCulled = false;
  }
  spawn(x, y, z, vx, vy, vz, c, size, life, grav = 0, drag = 0.98, flicker = 0) {
    const i = this.i; this.i = (i + 1) % this.cap; const k = i * 3;
    this.P.pos[k] = x; this.P.pos[k + 1] = y; this.P.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.P.col[k] = c.r; this.P.col[k + 1] = c.g; this.P.col[k + 2] = c.b;
    this.size0[i] = size; this.life[i] = this.max[i] = life; this.grav[i] = grav; this.drag[i] = drag; this.flick[i] = flicker;
  }
  update(dt, t) {
    const { pos, size, alpha } = this.P;
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) { alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const k = i * 3, d = Math.pow(this.drag[i], dt * 60);
      this.vel[k + 1] -= this.grav[i] * dt;
      this.vel[k] *= d; this.vel[k + 1] *= d; this.vel[k + 2] *= d;
      pos[k] += this.vel[k] * dt; pos[k + 1] += this.vel[k + 1] * dt; pos[k + 2] += this.vel[k + 2] * dt;
      const f = Math.max(this.life[i], 0) / this.max[i];
      let a = f < 0.35 ? f / 0.35 : 1;
      if (this.flick[i] && f < 0.6) a *= 0.35 + 0.65 * (Math.sin(t * 40 + i) > 0 ? 1 : 0);
      alpha[i] = a;
      size[i] = this.size0[i] * (0.35 + 0.65 * f);
    }
    for (const k of ['position', 'aColor', 'aSize', 'aAlpha']) this.P.g.attributes[k].needsUpdate = true;
  }
}
const fx = new FX(9000);
scene.add(fx.points);

const tmpC = new THREE.Color();
const themeColorList = () => { const t = THEMES[S.theme]; return [t.orn[0], t.orn[1], t.orn[2], t.light, t.fol[1]]; };

/* ---------- 烟花 ---------- */
const rockets = [];
function launchFirework(x = rand(-9, 9), targetY = rand(3, 9), z = rand(-4, 2)) {
  rockets.push({ x, y: TREE_BASE - 1, z, vx: rand(-0.6, 0.6), vy: rand(14, 17), targetY, color: new THREE.Color(pick(themeColorList())) });
  sfx.whoosh();
}
function burst(x, y, z, color, n = 170, speed = 6) {
  const alt = new THREE.Color(pick(themeColorList()));
  for (let i = 0; i < n; i++) {
    const u = rand(-1, 1), th = rand(0, TAU), s = Math.sqrt(1 - u * u), sp = speed * rand(0.75, 1.05);
    tmpC.copy(Math.random() < 0.8 ? color : alt).multiplyScalar(rand(1.2, 2.2));
    fx.spawn(x, y, z, s * Math.cos(th) * sp, u * sp, s * Math.sin(th) * sp, tmpC, rand(2.2, 3.6), rand(1.3, 2.2), 3.2, 0.962, Math.random() < 0.4 ? 1 : 0);
  }
  tmpC.setRGB(3, 2.6, 2.2);
  fx.spawn(x, y, z, 0, 0, 0, tmpC, 34, 0.18, 0, 1);
  sfx.pop();
}
function updateRockets(dt) {
  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    r.vy -= 6 * dt; r.x += r.vx * dt; r.y += r.vy * dt;
    tmpC.setRGB(2, 1.6, 1.1);
    for (let j = 0; j < 3; j++) fx.spawn(r.x + rand(-0.05, 0.05), r.y, r.z, rand(-0.4, 0.4), rand(-2, 0), rand(-0.4, 0.4), tmpC, rand(1.2, 2), rand(0.3, 0.6), 1, 0.95);
    if (r.y >= r.targetY || r.vy < 3) { burst(r.x, r.y, r.z, r.color); rockets.splice(i, 1); }
  }
}

/* ---------- 魔法棒 / 金雨 ---------- */
const gold = new THREE.Color('#ffcf6b');
let lastWand = null, lastNoteAt = 0;
function wand(p, strength = 1, musical = false) {
  const c = tmpC;
  for (let i = 0; i < 4 * strength; i++) {
    c.copy(Math.random() < 0.7 ? gold : new THREE.Color(pick(themeColorList()))).multiplyScalar(rand(1.2, 2.2));
    fx.spawn(p.x + rand(-0.08, 0.08), p.y + rand(-0.08, 0.08), p.z, rand(-0.6, 0.6), rand(-0.2, 0.8), rand(-0.6, 0.6), c, rand(1.4, 2.8), rand(0.7, 1.5), 1.4, 0.96, 1);
  }
  tmpC.setRGB(2.2, 1.9, 1.4);
  fx.spawn(p.x, p.y, p.z, 0, 0, 0, tmpC, 9 * strength, 0.06, 0, 1);
  if (musical && lastWand) {
    const dist = p.distanceTo(lastWand), t = nowSec();
    if (dist > 0.45 && t - lastNoteAt > 0.09) {
      lastNoteAt = t;
      const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];
      const idx = clamp(Math.floor(((p.y + 5) / 13) * scale.length), 0, scale.length - 1);
      sfx.bell(scale[idx], 0.07);
    }
  }
  lastWand = p.clone();
}
const starWorld = new THREE.Vector3();
function goldRain(rate) {
  starGroup.getWorldPosition(starWorld);
  for (let i = 0; i < rate; i++) {
    const u = rand(-1, 1), th = rand(0, TAU), s = Math.sqrt(1 - u * u), sp = rand(2, 5);
    tmpC.copy(gold).multiplyScalar(rand(1.2, 2.4));
    fx.spawn(starWorld.x, starWorld.y, starWorld.z, s * Math.cos(th) * sp, Math.abs(u) * sp * 0.8 + 1, s * Math.sin(th) * sp, tmpC, rand(1.6, 3), rand(1.6, 2.6), 2.6, 0.97, 1);
  }
}

/* ============================================================
 * 声音：Web Audio 合成（八音盒《Jingle Bells》+ 音效）
 * ============================================================ */
const sfx = (() => {
  let ctx = null, master, reverb, musicTimer = null, nextT = 0, idx = 0, musicBus = null, ducked = false;
  const BEAT = 0.27;
  const NOTE = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, C3: 130.81, D3: 146.83, F3: 174.61, G3: 196.0 };
  const A = [['E4', 1, 'C3'], ['E4', 1], ['E4', 2], ['E4', 1, 'C3'], ['E4', 1], ['E4', 2],
             ['E4', 1, 'C3'], ['G4', 1], ['C4', 1.5], ['D4', 0.5], ['E4', 4, 'C3']];
  const B1 = [['F4', 1, 'F3'], ['F4', 1], ['F4', 1.5], ['F4', 0.5], ['F4', 1, 'C3'], ['E4', 1], ['E4', 1], ['E4', 0.5], ['E4', 0.5],
              ['E4', 1, 'D3'], ['D4', 1], ['D4', 1], ['E4', 1], ['D4', 2, 'G3'], ['G4', 2]];
  const B2 = [['F4', 1, 'F3'], ['F4', 1], ['F4', 1], ['F4', 1], ['F4', 1, 'C3'], ['E4', 1], ['E4', 1], ['E4', 0.5], ['E4', 0.5],
              ['G4', 1, 'G3'], ['G4', 1], ['F4', 1], ['D4', 1], ['C4', 4, 'C3']];
  const MELODY = [...A, ...B1, ...A, ...B2];

  // 手机浏览器里声音默认是锁住的：必须在用户点击 / 触摸的那一刻 resume 才会出声，
  // 切到后台、来电、开摄像头之后还可能再被挂起，所以每次触摸都顺手解锁一次
  const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || new URLSearchParams(location.search).has('ios');
  const dbg = { resume: '-', silent: '-', unlocks: 0 };
  // iPhone 的静音拨片会把网页合成的声音整个静掉。循环播放一段无声的 <audio>，
  // 系统就会把这个页面当成“正在播放媒体”，合成的声音也跟着走媒体通道，不再受拨片影响
  let silent = null;
  function makeSilent() {
    const n = 8000, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
    const w = (o, str) => { for (let i = 0; i < str.length; i++) b[o + i] = str.charCodeAt(i); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
    b.fill(128, 44);
    const a = document.createElement('audio');
    a.setAttribute('x-webkit-airplay', 'deny'); a.setAttribute('playsinline', ''); a.disableRemotePlayback = true;
    a.preload = 'auto'; a.loop = true; a.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
    return a;
  }
  // 手机浏览器里声音默认是锁住的：必须在用户点击 / 触摸的那一刻解锁才会出声，
  // 切到后台、来电、开摄像头之后还可能再被挂起，所以每次触摸都顺手解锁一次
  function unlock() {
    if (!ctx) return;
    dbg.unlocks++;
    if (IOS && !document.hidden) {
      if (!silent) silent = makeSilent();
      if (silent.paused) silent.play().then(() => { dbg.silent = 'playing'; }, (e) => { dbg.silent = e.name; });
    }
    if (ctx.state !== 'running') {
      ctx.resume().then(() => { dbg.resume = 'ok'; }, (e) => { dbg.resume = e.name; });
      // 老办法：在手势里播一个空采样，有些版本的 Safari 只认这个
      try { const src = ctx.createBufferSource(); src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate); src.connect(ctx.destination); src.start(0); } catch {}
    }
  }
  for (const ev of ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown']) addEventListener(ev, unlock, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) silent?.pause(); else unlock(); });
  function init() {
    if (ctx) { unlock(); return; }
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctx.onstatechange = () => { if (ctx.state !== 'running' && !document.hidden) dbg.resume = ctx.state; };
    unlock();
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = TOUCH ? 1.3 : 0.55; master.connect(comp);   // 手机喇叭小，整体调响
    reverb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.6, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    reverb.buffer = buf;
    const rv = ctx.createGain(); rv.gain.value = 0.32; reverb.connect(rv); rv.connect(comp);
  }
  // 背景旋律单独走一条总线，这样弹奏音符时可以只把它压下去
  const MUSIC_VOL = TOUCH ? 1.7 : 1;
  const bus = () => { if (!musicBus) { musicBus = ctx.createGain(); musicBus.gain.value = MUSIC_VOL; musicBus.connect(master); musicBus.connect(reverb); } return musicBus; };
  function tone(f, t, dur, vol, type = 'sine', dest = null) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); if (dest) g.connect(dest); else { g.connect(master); g.connect(reverb); }
    o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(t, dur, vol, freq, type = 'bandpass', q = 1, freqEnd) {
    const len = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master); g.connect(reverb); src.start(t);
  }
  const on = () => ctx && ctx.state === 'running';
  function bell(f, vol = 0.12, t = ctx?.currentTime) {
    if (!on()) return;
    tone(f, t, 1.6, vol); tone(f * 2, t, 0.9, vol * 0.3); tone(f * 3.01, t, 0.45, vol * 0.12);
  }
  function schedule() {
    if (ctx.state !== 'running') return;                                        // 声音还没解锁：先不排音符
    if (ducked) { nextT = Math.max(nextT, ctx.currentTime + 0.35); return; }   // 弹奏期间旋律暂停在原处，不往下走
    if (nextT < ctx.currentTime) nextT = ctx.currentTime + 0.12;               // 挂起后恢复：从现在接着弹，不把落下的音符一口气补上
    const m = bus();
    while (nextT < ctx.currentTime + 0.3) {
      const [n, b, bass] = MELODY[idx];
      tone(NOTE[n] * 2, nextT, 1.3, 0.075, 'sine', m); tone(NOTE[n] * 4, nextT, 0.5, 0.018, 'sine', m);
      if (bass) { tone(NOTE[bass], nextT, 1.2, 0.05, 'triangle', m); tone(NOTE[bass] * 1.5, nextT + BEAT * 2, 0.8, 0.025, 'triangle', m); }
      nextT += b * BEAT;
      idx = (idx + 1) % MELODY.length;
      if (idx === 0) nextT += BEAT * 4;
    }
  }
  return {
    init,
    bell,
    startMusic() { if (!ctx || musicTimer) return; nextT = ctx.currentTime + 0.2; idx = 0; musicTimer = setInterval(schedule, 60); },
    stopMusic() { clearInterval(musicTimer); musicTimer = null; },
    state() { return { ducked, musicGain: musicBus ? +musicBus.gain.value.toFixed(3) : null, noteIdx: idx, running: ctx ? ctx.state : 'none' }; },
    debug() {
      return { ctx: ctx ? ctx.state : 'none', time: ctx ? +ctx.currentTime.toFixed(1) : 0, rate: ctx?.sampleRate, note: idx, timer: !!musicTimer,
        ios: IOS, session: navigator.audioSession ? navigator.audioSession.type : 'n/a', silent: silent ? (silent.paused ? 'paused' : 'playing') + '/' + dbg.silent : '-',
        resume: dbg.resume, unlocks: dbg.unlocks };
    },
    testBeep() { if (!ctx) return; const t = ctx.currentTime; for (let i = 0; i < 3; i++) tone(880 * (1 + i * 0.25), t + i * 0.18, 0.5, 0.3); },
    duck(on) {
      if (!ctx || on === ducked) return; ducked = on;
      const g = bus().gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setTargetAtTime(on ? 0 : MUSIC_VOL, t, on ? 0.07 : 0.3);
    },
    sleigh() {
      if (!on()) return; const t = ctx.currentTime;
      for (let i = 0; i < 14; i++) { const o = t + i * 0.07 + rand(0, 0.03); for (let j = 0; j < 3; j++) tone(rand(2600, 5200), o, 0.18, 0.018); }
    },
    whoosh() { if (on()) noise(ctx.currentTime, 0.7, 0.05, 400, 'bandpass', 2, 2600); },
    pop() {
      if (!on()) return; const t = ctx.currentTime;
      noise(t, 0.5, 0.35, 900, 'lowpass', 0.7); tone(70, t, 0.35, 0.25);
      for (let i = 0; i < 6; i++) noise(t + 0.25 + rand(0, 0.5), 0.06, 0.05, 4000, 'highpass');
    },
    hoho() {
      if (!on()) return; const t = ctx.currentTime;
      [0, 0.36, 0.72].forEach((d, i) => { bell([196, 174.61, 146.83][i], 0.2, t + d); tone([98, 87.3, 73.4][i], t + d, 0.5, 0.12, 'triangle'); });
      this.sleigh();
    },
    beep(f = 880) { if (on()) tone(f, ctx.currentTime, 0.25, 0.12, 'square'); },
    shutter() { if (on()) { const t = ctx.currentTime; noise(t, 0.05, 0.4, 3000, 'highpass'); noise(t + 0.08, 0.06, 0.3, 2000, 'highpass'); } },
    blip() { if (on()) tone(1318.5, ctx.currentTime, 0.3, 0.04); },
    chord(fs) { if (on()) fs.forEach((f, i) => bell(f, 0.06, ctx.currentTime + i * 0.06)); },
  };
})();

/* ============================================================
 * UI 辅助
 * ============================================================ */
function toast(html) {
  const el = document.createElement('div');
  el.className = 'toast glass'; el.innerHTML = html;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 2700);
}
const GESTURES = {
  none: { icon: '🤚', name: '等待手势', desc: '把手举到摄像头前' },
  unknown: { icon: '🤔', name: '没看懂', desc: '换个清晰的手势试试' },
  fist: { icon: '✊', name: '握拳', desc: '聚合圣诞树' },
  open: { icon: '🖐️', name: '张开手掌', desc: '散成星河 · 左右移动旋转' },
  point: { icon: '☝️', name: '魔法棒', desc: '挥动画星光、弹音符' },
  ok: { icon: '👌', name: 'OK', desc: '发射烟花' },
  victory: { icon: '✌️', name: '比耶', desc: '保持 1 秒开始合影' },
  zoom: { icon: '🙌', name: '双手缩放', desc: '拉远放大 · 靠近缩小' },
};
function updateGestureUI(key) {
  const g = GESTURES[key] || GESTURES.none;
  const icon = $('#gIcon');
  if (icon.textContent !== g.icon) { icon.textContent = g.icon; icon.classList.remove('pop'); void icon.offsetWidth; icon.classList.add('pop'); }
  $('#gName').textContent = g.name; $('#gDesc').textContent = g.desc;
}
function updateHint() {
  let h = '';
  if (S.mode === 'camera') {
    if (!S.hands) h = S.morph < 0.5 ? '✊ 握拳，把星河召唤成圣诞树' : '😊 笑一个，或者 ✌️ 比耶保持 1 秒来张合影';
    else if (S.gesture === 'open') h = '左右移动手掌旋转星河 · ✊ 握拳聚合';
    else if (S.gesture === 'fist') h = '🖐️ 张开手掌，让圣诞树散成星河';
    else if (S.gesture === 'point') h = '上下挥动食指弹奏音符 🎵';
    else h = '';
  } else if (S.mode === 'mouse') {
    h = TOUCH ? '拖动旋转 · 双指缩放 · 点一下放烟花 · 双击聚合/散开' : '拖拽旋转 · 单击放烟花 · 空格聚合/散开 · H / S / G / C 试试';
  }
  const el = $('#hint');
  if (el.textContent !== h) el.textContent = h;
}
const meterEls = {};
document.querySelectorAll('.meter').forEach((m) => { meterEls[m.dataset.k] = { root: m, bar: m.querySelector('i b'), val: m.querySelector('em') }; });
const TH = { smile: 0.5, jaw: 0.5, brow: 0.5, blink: 0.6 };
function updateMeters() {
  for (const k in meterEls) {
    const v = S.face[k] || 0, m = meterEls[k];
    m.bar.style.width = (v * 100).toFixed(0) + '%';
    m.val.textContent = (v * 100).toFixed(0);
    m.root.classList.toggle('on', v > TH[k]);
  }
  $('#noface').style.display = S.face.present ? 'none' : 'block';
}

/* ============================================================
 * 交互动作
 * ============================================================ */
function setMorph(target) { S.morphTarget = target; }
function hoho() {
  if (!ready('hoho', 2.6)) return;
  const el = $('#hoho'); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  S.pulse = 1;
  sfx.hoho();
  const cols = ['#ff2a44', '#ffffff', '#43d17c'];
  cols.forEach((c, i) => setTimeout(() => burst(rand(-7, 7), rand(0, 7), rand(-3, 2), new THREE.Color(c), 140, 5.5), 120 + i * 260));
}
function nextTheme() {
  S.theme = (S.theme + 1) % THEMES.length;
  themeTarget = themeColors(THEMES[S.theme]);
  toast(`🎨 配色切换：<b>${THEMES[S.theme].name}</b>`);
  sfx.chord([659.25, 830.61, 987.77]);
}
function setStorm(on, quiet) {
  S.snowTarget = on ? 6 : 1;
  if (on && !quiet && ready('stormToast', 5)) toast('❄️ <b>暴风雪</b>来啦');
}
function startCountdown() {
  if (S.countdown !== null || S.photoOpen || !ready('photo', 2)) return;
  S.countdown = 3.0; S.countShown = 0;
  const cam = S.mode === 'camera' && video.videoWidth > 0;
  $('#finder').classList.toggle('show', cam);
  toast(cam ? '📸 看取景框，摆好姿势' : '📸 准备拍照');
}
function showCount(n) {
  const el = $('#countdown span');
  el.textContent = n; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
  sfx.beep(n === 1 ? 1320 : 880);
}
let photoFile = null;
function openPhoto(url) {
  $('#photoImg').src = url; $('#photoSave').href = url;
  photoFile = null;
  try {
    const bin = atob(url.split(',')[1]), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    photoFile = new File([u8], 'merry-christmas-2026.jpg', { type: 'image/jpeg' });
  } catch {}
  $('#photo').classList.add('show'); S.photoOpen = true; S.openHeld = 0;
}
function closePhoto() { $('#photo').classList.remove('show'); S.photoOpen = false; }
// 手机上“保存照片”走系统分享面板（可以存进相册）；不支持时退回普通下载，或长按图片保存
$('#photoSave').addEventListener('click', (e) => {
  if (!TOUCH || !photoFile || !navigator.canShare?.({ files: [photoFile] })) return;
  e.preventDefault();
  navigator.share({ files: [photoFile] }).catch(() => {});
});
$('#photoClose').onclick = closePhoto;
$('#photoRetake').onclick = () => { closePhoto(); S.cd.photo = 0; startCountdown(); };

// 以人脸为中心的方形取景：取景框和最终照片用同一套裁切，所见即所得
const cropS = { cx: 0.5, cy: 0.46, size: 0.86, init: false };
function updateCrop(dt) {
  let cx = 0.5, cy = 0.46, size = 0.86;
  if (lastFacePts) {
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    for (let i = 0; i < lastFacePts.length; i += 5) { const p = lastFacePts[i]; if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
    cx = (x0 + x1) / 2; cy = (y0 + y1) / 2 - (y1 - y0) * 0.06; size = clamp((y1 - y0) * 2.25, 0.4, 1);
  }
  const k = cropS.init ? Math.min(1, dt * 5) : 1; cropS.init = true;
  cropS.cx += (cx - cropS.cx) * k; cropS.cy += (cy - cropS.cy) * k; cropS.size += (size - cropS.size) * k;
}
function drawPortrait(x, dx, dy, d) {
  const vw = video.videoWidth, vh = video.videoHeight; if (!vw) return;
  const sh = Math.min(cropS.size * vh, vw), sx = clamp(cropS.cx * vw - sh / 2, 0, vw - sh), sy = clamp(cropS.cy * vh - sh / 2, 0, vh - sh);
  x.save(); x.beginPath(); x.arc(dx + d / 2, dy + d / 2, d / 2, 0, TAU); x.clip();
  x.translate(dx + d, dy); x.scale(-1, 1); x.filter = 'brightness(1.06) contrast(1.05) saturate(1.12)';
  x.drawImage(video, sx, sy, sh, sh, 0, 0, d, d); x.restore(); x.filter = 'none';
}
const finderC = $('#finder canvas'), finderX = finderC.getContext('2d');

function capturePhoto() {
  $('#finder').classList.remove('show');
  const land = canvas.width >= canvas.height, W = land ? 1800 : 1200, H = land ? 1125 : 1800, u = (land ? H : W) / 1000;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const cam = S.mode === 'camera' && video.videoWidth > 0;

  // 1) 场景：有人像时把树让到一侧，给人像和祝福语留出位置
  const sc = Math.max(W / canvas.width, H / canvas.height) * (cam ? (land ? 1.24 : 1.2) : 1);
  const dw = canvas.width * sc, dh = canvas.height * sc;
  x.fillStyle = '#03050d'; x.fillRect(0, 0, W, H);
  x.drawImage(canvas, (W - dw) / 2 - (cam && land ? W * 0.11 : 0), (H - dh) / 2 - (cam && !land ? H * 0.09 : 0), dw, dh);
  const vg = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  vg.addColorStop(0, 'rgba(3,5,13,0)'); vg.addColorStop(1, 'rgba(3,5,13,.7)'); x.fillStyle = vg; x.fillRect(0, 0, W, H);

  let tx = W / 2, ty = H - 120 * u, tw = W * 0.8;
  if (cam) {
    // 2) 人像：做成一枚从画面顶端垂下来的大号金框挂件
    const d = (land ? 0.42 : 0.34) * (land ? H : W) * (land ? 1 : 1.6), cx = land ? W * 0.79 : W / 2, cy = land ? H * 0.42 : H * 0.68;
    const side = land ? x.createLinearGradient(W * 0.52, 0, W, 0) : x.createLinearGradient(0, H * 0.45, 0, H);
    side.addColorStop(0, 'rgba(3,5,13,0)'); side.addColorStop(1, 'rgba(3,5,13,.72)'); x.fillStyle = side; x.fillRect(0, 0, W, H);
    const gl = x.createRadialGradient(cx, cy, d * 0.3, cx, cy, d * 0.95); gl.addColorStop(0, 'rgba(255,200,110,.42)'); gl.addColorStop(1, 'rgba(255,200,110,0)'); x.fillStyle = gl; x.fillRect(cx - d, cy - d, d * 2, d * 2);
    x.strokeStyle = 'rgba(255,217,138,.6)'; x.lineWidth = 2 * u; x.beginPath(); x.moveTo(cx, 0); x.lineTo(cx, cy - d / 2 - 44 * u); x.stroke();
    drawPortrait(x, cx - d / 2, cy - d / 2, d);
    const iv = x.createRadialGradient(cx, cy, d * 0.3, cx, cy, d * 0.5); iv.addColorStop(0, 'rgba(0,0,0,0)'); iv.addColorStop(1, 'rgba(40,20,0,.35)');
    x.save(); x.beginPath(); x.arc(cx, cy, d / 2, 0, TAU); x.clip(); x.fillStyle = iv; x.fillRect(cx - d / 2, cy - d / 2, d, d); x.restore();
    const rg = x.createLinearGradient(cx - d / 2, cy - d / 2, cx + d / 2, cy + d / 2); rg.addColorStop(0, '#fff1bf'); rg.addColorStop(0.5, '#e9a23b'); rg.addColorStop(1, '#ffe7a6');
    x.strokeStyle = rg; x.lineWidth = d * 0.04; x.beginPath(); x.arc(cx, cy, d / 2, 0, TAU); x.stroke();
    x.strokeStyle = 'rgba(255,255,255,.4)'; x.lineWidth = 1.5 * u; x.beginPath(); x.arc(cx, cy, d / 2 - d * 0.03, 0, TAU); x.stroke();
    const cg = x.createLinearGradient(cx - 22 * u, 0, cx + 22 * u, 0); cg.addColorStop(0, '#b9822a'); cg.addColorStop(0.5, '#ffe7a6'); cg.addColorStop(1, '#b9822a');
    x.fillStyle = cg; x.fillRect(cx - 20 * u, cy - d / 2 - 26 * u, 40 * u, 24 * u);
    x.strokeStyle = '#ffd98a'; x.lineWidth = 5 * u; x.beginPath(); x.arc(cx, cy - d / 2 - 38 * u, 13 * u, 0, TAU); x.stroke();
    tx = cx; ty = cy + d / 2 + 104 * u; tw = land ? W * 0.38 : W * 0.84;
  }

  // 3) 祝福语和日期
  x.textAlign = 'center'; x.shadowColor = 'rgba(255,180,80,.55)'; x.shadowBlur = 26 * u;
  let fs = 80 * u; x.font = `italic ${fs}px Georgia, "Times New Roman", serif`;
  while (x.measureText('Merry Christmas').width > tw && fs > 20) { fs *= 0.94; x.font = `italic ${fs}px Georgia, "Times New Roman", serif`; }
  const tg = x.createLinearGradient(0, ty - fs, 0, ty + fs * 0.2); tg.addColorStop(0, '#fff7e0'); tg.addColorStop(1, '#e9a23b'); x.fillStyle = tg;
  x.fillText('Merry Christmas', tx, ty);
  x.shadowBlur = 0; x.fillStyle = 'rgba(244,236,223,.78)'; x.font = `${21 * u}px "Microsoft YaHei", "PingFang SC", sans-serif`;
  const d8 = new Date(); x.fillText(`${d8.getFullYear()} . ${String(d8.getMonth() + 1).padStart(2, '0')} . ${String(d8.getDate()).padStart(2, '0')}`, tx, ty + 46 * u);

  // 4) 细金线边框
  x.strokeStyle = 'rgba(255,217,138,.55)'; x.lineWidth = 2 * u; x.strokeRect(24 * u, 24 * u, W - 48 * u, H - 48 * u);
  x.strokeStyle = 'rgba(255,217,138,.22)'; x.lineWidth = 1 * u; x.strokeRect(34 * u, 34 * u, W - 68 * u, H - 68 * u);
  openPhoto(c.toDataURL('image/jpeg', 0.93));
}

/* ============================================================
 * 摄像头 + MediaPipe
 * ============================================================ */
const video = $('#video');
const preview = $('#preview'), pctx = preview.getContext('2d');
let handLm = null, faceLm = null, HAND_CONNECTIONS = [];
let lastVideoTime = -1, visionFrame = 0, lastHands = [], lastFacePts = null;
let gCand = 'none', gCandN = 0;
let videoTex = null, bgPlane = null;

function setStatus(msg, err) { const el = $('#status'); el.textContent = msg; el.classList.toggle('err', !!err); }

function fitPreview() {
  const vw = video.videoWidth, vh = video.videoHeight; if (!vw) return;
  preview.width = 320; preview.height = Math.round(320 * vh / vw);
  preview.style.aspectRatio = vw + ' / ' + vh; preview.style.height = 'auto';
}
/* ---------- 识别模型下载：显示进度、卡住自动重试、下好的文件不重复下 ---------- */
// 一共约 21 MB（识别库 9.5 MB + 手势模型 7.8 MB + 表情模型 3.8 MB），网络慢的手机要等一会儿，
// 所以页面打开后就在后台开始下载，点按钮时往往已经下了一部分
const WASM_DIR = new URL('./node_modules/@mediapipe/tasks-vision/wasm', location.href).href;
const SIZES = { wasm: 9574032, wasmNoSimd: 9448638, hand: 7819105, face: 3758596 };
const dl = { got: { wasm: 0, hand: 0, face: 0 }, total: SIZES.wasm + SIZES.hand + SIZES.face, stage: '', retries: 0 };
const fileP = {};
async function fetchBytes(key, url, tries = 3) {
  for (let a = 1; ; a++) {
    const ctrl = new AbortController(); let last = performance.now();
    const dog = setInterval(() => { if (performance.now() - last > 20000) ctrl.abort(); }, 2000);   // 20 秒没收到数据就当卡住了
    try {
      dl.got[key] = 0;
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      if (!res.body) { const b = new Uint8Array(await res.arrayBuffer()); dl.got[key] = b.length; return b; }
      const reader = res.body.getReader(), chunks = []; let got = 0;
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        chunks.push(value); got += value.length; dl.got[key] = got; last = performance.now();
      }
      const out = new Uint8Array(got); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
      return out;
    } catch (e) {
      dl.got[key] = 0;
      if (a >= tries) throw Object.assign(new Error('download'), { name: 'DownloadError', cause: e });
      dl.retries++; await new Promise((r) => setTimeout(r, 1000 * a));
    } finally { clearInterval(dog); }
  }
}
function getFile(key, url) {
  if (!fileP[key]) { fileP[key] = fetchBytes(key, url); fileP[key].catch(() => { delete fileP[key]; }); }   // 失败了下次重新下
  return fileP[key];
}
let libP = null;
function loadVision() {
  if (!libP) {
    libP = (async () => {
      dl.stage = 'lib';
      const mod = await import('@mediapipe/tasks-vision');
      const fileset = await mod.FilesetResolver.forVisionTasks(WASM_DIR);   // 只是判断用哪个版本的识别库，不下载
      return { mod, fileset };
    })();
    libP.catch(() => { libP = null; });
  }
  return libP.then(async ({ mod, fileset }) => {
    const noSimd = fileset.wasmBinaryPath.includes('nosimd');
    dl.total = (noSimd ? SIZES.wasmNoSimd : SIZES.wasm) + SIZES.hand + SIZES.face;
    dl.stage = 'files';
    const [wasm, hand, face] = await Promise.all([
      getFile('wasm', fileset.wasmBinaryPath), getFile('hand', './models/hand_landmarker.task'), getFile('face', './models/face_landmarker.task'),
    ]);
    if (!loadVision.wasmUrl) loadVision.wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
    return { mod, fileset: { ...fileset, wasmBinaryPath: loadVision.wasmUrl }, hand, face };
  });
}
// 页面打开 1.5 秒后开始在后台预先下载（开了省流量模式就不预下）
if (!navigator.connection?.saveData) setTimeout(() => loadVision().catch(() => {}), 1500);

const mb = (n) => (n / 1048576).toFixed(1);
function dlText() {
  const got = dl.got.wasm + dl.got.hand + dl.got.face;
  if (dl.stage !== 'files') return '正在加载识别库…';
  return `正在下载识别模型 ${mb(got)} / ${mb(dl.total)} MB（${Math.floor(got / dl.total * 100)}%）` + (dl.retries ? ' · 网络不稳，正在重试' : '');
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), ms))]);

let camRun = 0;   // 每次点“开启摄像头”加一；用户中途改成触屏体验时，旧的那次启动就作废
function stopStream() { video.srcObject?.getTracks().forEach((t) => t.stop()); video.srcObject = null; }
async function startCamera() {
  const run = ++camRun;
  const alive = () => { if (run !== camRun) throw Object.assign(new Error('cancelled'), { name: 'Cancelled' }); };
  if (!navigator.mediaDevices?.getUserMedia) throw new Error(TOUCH ? '这个浏览器不让网页用摄像头，请点右上角选择“在浏览器中打开”，或先用触屏体验' : '当前浏览器不支持摄像头（请用 Chrome / Edge，并通过 https 或 localhost 打开）');
  setStatus('正在请求摄像头权限…');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false });
  if (run !== camRun) { stream.getTracks().forEach((t) => t.stop()); alive(); }
  video.srcObject = stream;
  await video.play();
  fitPreview(); video.addEventListener('resize', fitPreview);
  alive();

  dl.retries = 0;   // 只提示这一次点击里发生的重试
  const tick = setInterval(() => { if (run === camRun) setStatus(dlText()); }, 250);
  let v;
  try { setStatus(dlText()); v = await loadVision(); } finally { clearInterval(tick); }
  alive();

  const { mod: { HandLandmarker, FaceLandmarker }, fileset, hand, face } = v;
  const create = (delegate) => Promise.all([
    HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: new Uint8Array(hand), delegate },
      runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    }),
    FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: new Uint8Array(face), delegate },
      runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true,
    }),
  ]);
  // 有些手机的 GPU 初始化会一直卡着不报错，所以给它限时，超时就改用 CPU
  setStatus('正在启动识别（GPU）…'); dl.stage = 'gpu';
  try { [handLm, faceLm] = await withTimeout(create('GPU'), 15000); }
  catch (e) {
    console.warn('GPU 初始化失败，改用 CPU', e); alive();
    setStatus('这台设备 GPU 不可用，改用 CPU 启动识别…'); dl.stage = 'cpu';
    [handLm, faceLm] = await withTimeout(create('CPU'), 40000);
  }
  alive();
  dl.stage = 'ready';
  HAND_CONNECTIONS = HandLandmarker.HAND_CONNECTIONS;
  setupAR();
}

function setupAR() {
  videoTex = new THREE.VideoTexture(video);
  videoTex.colorSpace = THREE.SRGBColorSpace;
  videoTex.wrapS = THREE.RepeatWrapping; videoTex.repeat.x = -1; videoTex.offset.x = 1;
  bgPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: videoTex, color: new THREE.Color(0.2, 0.2, 0.24), depthWrite: false }));
  bgPlane.position.z = -120; bgPlane.renderOrder = -1; bgPlane.visible = S.ar;
  camera.add(bgPlane);
  sizeBg();
  $('#btnAR').disabled = false; $('#btnAR').classList.toggle('off', !S.ar);
}
function sizeBg() {
  if (!bgPlane) return;
  const h = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 120, w = h * camera.aspect;
  const va = (video.videoWidth || 4) / (video.videoHeight || 3);
  if (va > camera.aspect) bgPlane.scale.set(h * va, h, 1); else bgPlane.scale.set(w, w / va, 1);
}

function classify(lm) {
  const va = (video.videoWidth || 4) / (video.videoHeight || 3);   // 归一化坐标按画面宽高比还原，竖屏横屏判定一致
  const d = (a, b) => Math.hypot((lm[a].x - lm[b].x) * va, lm[a].y - lm[b].y);
  const size = d(0, 9) || 1e-3;
  const ext = (tip, pip) => d(tip, 0) > d(pip, 0) * 1.12;
  const idx = ext(8, 6), mid = ext(12, 10), rng = ext(16, 14), pky = ext(20, 18);
  if (d(4, 8) / size < 0.33 && mid && rng && pky) return 'ok';
  const n = idx + mid + rng + pky;
  if (n === 4) return 'open';
  if (n === 0) return 'fist';
  if (idx && !mid && !rng && !pky) return 'point';
  if (idx && mid && !rng && !pky) return 'victory';
  return 'unknown';
}

function onGestureChange(g, prev) {
  if (g === 'fist') setMorph(1);
  if (g === 'open') setMorph(0);
  if (g === 'ok') S.cd.fw = 0;
  if (g !== 'none' && g !== 'unknown' && g !== prev) sfx.blip();
  if (g !== 'point') lastWand = null;
}

function processHands(res) {
  const hands = res.landmarks || [];
  lastHands = hands;
  S.hands = hands.length;
  if (!hands.length) {
    gCand = 'none'; gCandN = 0;
    if (S.gesture !== 'none') { const p = S.gesture; S.gesture = 'none'; onGestureChange('none', p); }
    S.tipValid = false;
    updateGestureUI('none');
    return;
  }
  // 第一只检测到的手作为主手
  const lm = hands[0];
  let g = classify(lm);
  if (hands.length >= 2) {
    const g2 = classify(hands[1]);
    if (g === 'open' && g2 === 'open') {
      g = 'zoom';
      const dx = hands[0][9].x - hands[1][9].x, dy = hands[0][9].y - hands[1][9].y;
      S.scaleTarget = clamp(0.45 + Math.hypot(dx, dy) * 1.9, 0.55, 1.8);
    }
  }
  if (g === gCand) gCandN++; else { gCand = g; gCandN = 1; }
  if (gCandN >= 3 && g !== S.gesture) { const p = S.gesture; S.gesture = g; onGestureChange(g, p); }
  updateGestureUI(S.gesture);

  const k = 0.35;
  S.palm.x += ((1 - lm[9].x) - S.palm.x) * k; S.palm.y += (lm[9].y - S.palm.y) * k;
  const tx = 1 - lm[8].x, ty = lm[8].y;
  if (!S.tipValid) { S.tip.x = tx; S.tip.y = ty; } else { S.tip.x += (tx - S.tip.x) * 0.55; S.tip.y += (ty - S.tip.y) * 0.55; }
  S.tipValid = true;
}

function processFace(res) {
  const cats = res.faceBlendshapes?.[0]?.categories;
  lastFacePts = res.faceLandmarks?.[0] || null;
  if (!cats) { S.face.present = false; for (const k of ['smile', 'jaw', 'brow', 'blink']) S.face[k] *= 0.8; return; }
  const m = {}; for (const c of cats) m[c.categoryName] = c.score;
  const f = S.face, a = 0.45;
  f.present = true;
  f.smile += (((m.mouthSmileLeft + m.mouthSmileRight) / 2) - f.smile) * a;
  f.jaw += (m.jawOpen - f.jaw) * a;
  f.brow += (Math.max(m.browInnerUp, (m.browOuterUpLeft + m.browOuterUpRight) / 2) - f.brow) * a;
  f.blink += (Math.min(m.eyeBlinkLeft, m.eyeBlinkRight) - f.blink) * 0.6;
}

function drawPreview() {
  const w = preview.width, h = preview.height;
  pctx.save();
  pctx.translate(w, 0); pctx.scale(-1, 1);
  pctx.drawImage(video, 0, 0, w, h);
  pctx.fillStyle = 'rgba(3,5,13,.35)'; pctx.fillRect(0, 0, w, h);
  if (lastFacePts) {
    pctx.fillStyle = 'rgba(140,200,255,.75)';
    for (let i = 0; i < lastFacePts.length; i += 3) { const p = lastFacePts[i]; pctx.fillRect(p.x * w - 0.8, p.y * h - 0.8, 1.6, 1.6); }
  }
  for (const lm of lastHands) {
    pctx.strokeStyle = 'rgba(255,217,138,.9)'; pctx.lineWidth = 2;
    pctx.beginPath();
    for (const c of HAND_CONNECTIONS) { const a = lm[c.start], b = lm[c.end]; pctx.moveTo(a.x * w, a.y * h); pctx.lineTo(b.x * w, b.y * h); }
    pctx.stroke();
    pctx.fillStyle = '#fff';
    for (const p of lm) { pctx.beginPath(); pctx.arc(p.x * w, p.y * h, 2.4, 0, TAU); pctx.fill(); }
  }
  pctx.restore();
}

function runVision() {
  if (!handLm || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  const ts = performance.now();
  try {
    processHands(handLm.detectForVideo(video, ts));
    if (++visionFrame % 2 === 0) processFace(faceLm.detectForVideo(video, ts));
  } catch (e) { console.warn(e); }
  drawPreview();
}

/* ============================================================
 * 屏幕坐标 → 世界坐标（落在 z = Z 平面）
 * ============================================================ */
const _v = new THREE.Vector3();
function screenToWorld(nx, ny, Z = 3) {
  _v.set(nx * 2 - 1, -(ny * 2 - 1), 0.5).unproject(camera).sub(camera.position).normalize();
  const t = (Z - camera.position.z) / _v.z;
  return camera.position.clone().add(_v.multiplyScalar(t));
}

/* ============================================================
 * 每帧交互逻辑
 * ============================================================ */
let wasAssembled = false;
function updateInteractions(dt, t) {
  // --- 手势（持续效果） ---
  S.handSpin *= Math.exp(-dt * 3);
  if (S.mode === 'camera' && S.hands) {
    const g = S.gesture;
    if (g === 'open' || g === 'fist') {
      const dx = S.palm.x - 0.5;
      const target = Math.abs(dx) > 0.08 ? (dx - Math.sign(dx) * 0.08) * 6 : 0;
      S.handSpin += (target - S.handSpin) * Math.min(1, dt * 5);
      S.tiltTarget = (S.palm.y - 0.5) * 0.5;
    }
    if (g === 'point' && S.tipValid) wand(screenToWorld(S.tip.x, S.tip.y, 3), 1, true);
    if (g === 'ok' && ready('fw', 0.55)) {
      const p = screenToWorld(S.palm.x, S.palm.y, 0);
      launchFirework(clamp(p.x, -11, 11), clamp(p.y + 2, 1, 10));
    }
    if (S.photoOpen && g === 'open') { S.openHeld += dt; if (S.openHeld > 1.1) closePhoto(); } else S.openHeld = 0;
    // ✌ 要稳稳保持 1.2 秒才开始倒计时；拍完必须先松开手势才能再次触发，避免换手势时误触
    if (g === 'victory' && !S.photoOpen && S.countdown === null && !S.vLatched) { S.vHold += dt; if (S.vHold >= 1.2) { S.vLatched = true; S.vHold = 0; startCountdown(); } }
    else { S.vHold = Math.max(0, S.vHold - dt * 3); if (g !== 'victory') S.vLatched = false; }
  } else {
    S.tiltTarget *= Math.exp(-dt * 2);
    S.vHold = 0; S.vLatched = false;
  }
  // 用魔法棒弹音符时，背景音乐让路；停手 1.5 秒后淡入继续
  if (S.mode === 'camera' && S.hands && S.gesture === 'point') S.duckUntil = t + 1.5;
  sfx.duck(t < (S.duckUntil || 0));
  const hold = $('#hold'); hold.classList.toggle('show', S.vHold > 0.1); hold.style.setProperty('--p', clamp(S.vHold / 1.2, 0, 1).toFixed(3));

  // --- 表情 ---
  const f = S.face;
  if (S.mode === 'camera' && f.present) {
    const smiling = f.smile > TH.smile;
    if (smiling && !S.smiling && ready('smileToast', 6)) { toast('😊 你的笑容<b>点亮了圣诞树</b>'); sfx.chord([783.99, 987.77, 1174.66, 1567.98]); }
    S.smiling = smiling;

    const jaw = f.jaw > TH.jaw;
    if (jaw && !S.jawOpen) hoho();
    S.jawOpen = jaw;

    const brow = f.brow > TH.brow;
    if (brow !== S.browUp && !S.stormLock) setStorm(brow);
    S.browUp = brow;

    if (f.blink > TH.blink && f.smile < 0.45) {
      S.blinkHeld += dt;
      if (S.blinkHeld > 0.6 && !S.blinkFired) { S.blinkFired = true; nextTheme(); }
    } else if (f.blink < 0.35) { S.blinkHeld = 0; S.blinkFired = false; }
  } else {
    S.smiling = false;
  }
  const gl = S.smiling || S.goldLock;
  S.brightTarget = gl ? 1.75 : 1;
  if (gl && S.morph > 0.6) goldRain(Math.round(90 * dt * 2));

  // --- 拍照倒计时 ---
  if (S.countdown !== null) {
    S.countdown -= dt;
    const n = Math.ceil(S.countdown);
    if (n > 0 && n !== S.countShown) { S.countShown = n; showCount(n); }
    if (S.countdown <= 0) {
      S.countdown = null; S.photoPending = true;
      const fl = $('#flash'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
      sfx.shutter();
    }
  }

  // --- 树聚合完成 ---
  const assembled = S.morph >= 0.999;
  if (assembled && !wasAssembled && ready('assembled', 8)) { toast('🎄 <b>Merry Christmas!</b>'); sfx.sleigh(); }
  wasAssembled = assembled;
}

/* ============================================================
 * 鼠标 / 键盘
 * ============================================================ */
let drag = null, pinch = 0, lastTap = 0, lastPointerType = 'mouse';
const pts = new Map();   // 当前按在屏幕上的手指
const pinchDist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
canvas.addEventListener('pointerdown', (e) => {
  lastPointerType = e.pointerType;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, moved: 0 };
  else if (pts.size === 2) { pinch = pinchDist(); if (drag) drag.moved = 99; }   // 双指是缩放，不算点击
});
canvas.addEventListener('pointermove', (e) => {
  S.mouseN = { x: e.clientX / innerWidth, y: e.clientY / innerHeight };
  if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (S.mode === 'idle') return;
  if (pts.size >= 2) {
    const d = pinchDist();
    if (pinch > 0 && d > 0) S.scaleTarget = clamp(S.scaleTarget * d / pinch, 0.55, 1.8);
    pinch = d;
  } else if (drag) {
    const dx = e.clientX - drag.x; drag.moved += Math.abs(dx) + Math.abs(e.clientY - drag.y);
    drag.x = e.clientX; drag.y = e.clientY;
    S.rotY += dx * 0.006; S.spin = dx * 0.25;
  } else if (e.pointerType === 'mouse') {
    wand(screenToWorld(e.clientX / innerWidth, e.clientY / innerHeight, 3), 0.5, false);
  }
});
function pointerEnd(e) {
  pts.delete(e.pointerId);
  if (pts.size < 2) pinch = 0;
  if (pts.size === 1) { const p = [...pts.values()][0]; if (drag) { drag.x = p.x; drag.y = p.y; } return; }   // 还剩一根手指：接着拖
  if (pts.size) return;
  if (e.type === 'pointerup' && drag && drag.moved < 6 && S.mode !== 'idle') {
    const now = performance.now();
    if (e.pointerType !== 'mouse' && now - lastTap < 320) { lastTap = 0; setMorph(S.morphTarget > 0.5 ? 0 : 1); }   // 触屏双击：聚合 / 散开
    else {
      lastTap = now;
      const p = screenToWorld(e.clientX / innerWidth, e.clientY / innerHeight, 0);
      launchFirework(clamp(p.x, -12, 12), clamp(p.y, -2, 11));
    }
  }
  drag = null;
}
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', pointerEnd);
canvas.addEventListener('wheel', (e) => { S.scaleTarget = clamp(S.scaleTarget * Math.exp(-e.deltaY * 0.001), 0.55, 1.8); }, { passive: true });
canvas.addEventListener('dblclick', () => { if (lastPointerType === 'mouse') setMorph(S.morphTarget > 0.5 ? 0 : 1); });

addEventListener('keydown', (e) => {
  if (S.mode === 'idle') return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); setMorph(S.morphTarget > 0.5 ? 0 : 1); }
  else if (k === 'f') launchFirework();
  else if (k === 'h') hoho();
  else if (k === 's') { S.stormLock = !S.stormLock; setStorm(S.stormLock); }
  else if (k === 'g') { S.goldLock = !S.goldLock; if (S.goldLock) toast('✨ <b>金色星雨</b>'); }
  else if (k === 'c') nextTheme();
  else if (k === 'p') startCountdown();
  else if (k === 'm') toggleMusic();
  else if (k === 'a') toggleAR();
  else if (k === 'escape') closePhoto();
});

function toggleMusic() {
  S.music = !S.music;
  S.music ? sfx.startMusic() : sfx.stopMusic();
  $('#btnMusic').classList.toggle('off', !S.music);
}
function toggleAR() {
  if (!bgPlane) return;
  S.ar = !S.ar; bgPlane.visible = S.ar;
  $('#btnAR').classList.toggle('off', !S.ar);
  toast(S.ar ? '🪞 镜像背景：<b>开</b>' : '🪞 镜像背景：<b>关</b>');
}
$('#btnMusic').onclick = toggleMusic;
$('#btnTheme').onclick = nextTheme;
$('#btnAR').onclick = toggleAR;
$('#btnPhoto').onclick = startCountdown;
$('#btnHelp').onclick = () => { $('#help').classList.toggle('hide'); if (innerWidth <= 720) $('#photoPanel').classList.add('hide'); };
if (innerWidth <= 720) $('#help').classList.add('hide');
if (TOUCH) {
  $('#startMouse').textContent = '只用触屏体验';
  $('#help h3:last-of-type').textContent = '触 屏';
  $('#help .keys').innerHTML = '拖动旋转 · 双指缩放<br>点一下放烟花 · 双击聚合/散开';
  $('#photo .row small').textContent = '长按图片也能保存 · 张开手掌保持 1 秒关闭';
}

/* ============================================================
 * 启动
 * ============================================================ */
function begin(mode) {
  S.mode = mode; document.body.dataset.mode = mode;
  sfx.init();
  if (S.music) sfx.startMusic();
  $('#intro').classList.add('hide');
  $('#photoPanel').classList.add('hide');
  if (mode === 'camera') {
    $('#cam').classList.add('show');
    $('#btnPhoto').dataset.tip = '圣诞合影 (P / ✌️ 保持 1 秒)';
  } else {
    setTimeout(() => setMorph(1), 900);
  }
  if (innerWidth < 1100) $('#help').classList.add('hide');
  setTimeout(() => { if (S.music && sfx.state().running !== 'running') toast('🔔 点一下屏幕，打开声音'); }, 1200);
}
$('#startCam').onclick = async () => {
  $('#startCam').disabled = true;   // 加载期间“只用触屏体验”保持可点，等不及可以先玩
  sfx.init();
  try {
    await startCamera();
    begin('camera');
  } catch (e) {
    if (e.name === 'Cancelled') return;
    console.error(e);
    stopStream();
    const msg = e.name === 'NotAllowedError' ? '摄像头权限被拒绝了，可以在浏览器设置里允许后重试，或先不开摄像头体验'
      : e.name === 'NotFoundError' ? '没有找到摄像头，先不开摄像头体验吧'
      : e.name === 'DownloadError' ? '网络不太好，识别模型没下载下来。再点一次会接着下，也可以先用' + (TOUCH ? '触屏' : '鼠标') + '体验'
      : e.name === 'TimeoutError' ? '这台设备启动识别太慢了，可以再试一次，或先用' + (TOUCH ? '触屏' : '鼠标') + '体验'
      : '启动失败：' + (e.message || e);
    setStatus(msg, true);
    $('#startCam').disabled = false;
  }
};
$('#startMouse').onclick = () => {
  if ($('#startCam').disabled) { camRun++; stopStream(); $('#startCam').disabled = false; setStatus(''); }   // 正在开摄像头：取消
  begin('mouse');
};
$('#ver').textContent = VERSION;

// 排查用：网址后面加 ?debug 会在左上角显示声音状态，点一下那块区域会响三声测试音
if (new URLSearchParams(location.search).has('debug')) {
  const el = document.createElement('pre');
  el.style.cssText = 'position:fixed;left:6px;top:6px;z-index:99;margin:0;padding:6px 8px;font:11px/1.45 ui-monospace,Menlo,monospace;color:#9f9;background:rgba(0,0,0,.78);border-radius:6px;white-space:pre-wrap;max-width:62vw';
  document.body.appendChild(el);
  el.onclick = () => sfx.testBeep();
  setInterval(() => {
    const d = sfx.debug();
    const g = dl.got, dlInfo = `dl:${dl.stage || '-'} wasm:${mb(g.wasm)} hand:${mb(g.hand)} face:${mb(g.face)}/${mb(dl.total)} retry:${dl.retries}`;
    el.textContent = VERSION + ' music:' + (S.music ? 'on' : 'off') + ' mode:' + S.mode + '\n' + Object.entries(d).map(([k, v]) => k + ':' + v).join(' ') + '\n' + dlInfo + '\n点这里播放测试音';
  }, 400);
}

/* ============================================================
 * 尺寸适配
 * ============================================================ */
function resize() {
  const w = innerWidth, h = innerHeight, a = w / h;
  renderer.setSize(w, h); composer.setSize(w, h); bloom.setSize(w, h);
  camera.aspect = a;
  camera.position.z = a < 1 ? 23 + (1 / a - 1) * 16 : 23;
  camera.updateProjectionMatrix();
  sizeBg();
}
addEventListener('resize', resize);
resize();

/* ============================================================
 * 主循环
 * ============================================================ */
let last = performance.now(), hudTick = 0;
const starTop = new THREE.Vector3(0, TOP_Y, 0);
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  const t = now / 1000;

  runVision();
  updateInteractions(dt, t);

  // 变形
  if (S.morph < S.morphTarget) S.morph = Math.min(S.morphTarget, S.morph + dt * 0.55);
  else if (S.morph > S.morphTarget) S.morph = Math.max(S.morphTarget, S.morph - dt * 0.55);

  // 旋转 / 倾斜 / 缩放
  S.spin *= Math.exp(-dt * 1.5);
  S.rotY += (0.14 + S.spin + S.handSpin) * dt;
  S.tilt += (S.tiltTarget - S.tilt) * Math.min(1, dt * 3);
  S.scale += (S.scaleTarget - S.scale) * Math.min(1, dt * 4);
  treeGroup.rotation.set(S.tilt, S.rotY, 0);
  treeGroup.scale.setScalar(S.scale);

  // shader 参数
  S.bright += (S.brightTarget - S.bright) * Math.min(1, dt * 3);
  S.pulse *= Math.exp(-dt * 2.6);
  treeUniforms.uTime.value = t;
  treeUniforms.uMorph.value = S.morph;
  treeUniforms.uBright.value = S.bright;
  treeUniforms.uPulse.value = S.pulse;
  const lt = 1 - Math.exp(-dt * 2.5);
  for (const k of themeUniformKeys) treeUniforms[k].value.lerp(themeTarget[k], lt);
  skyMat.uniforms.uTime.value = t;

  // 星星：树顶 ↔ 星河核心
  const m = S.morph * S.morph * (3 - 2 * S.morph);
  starGroup.position.lerpVectors(new THREE.Vector3(0, 0, 0), starTop, m);
  starMesh.rotation.y = t * 1.3;
  starMesh.scale.setScalar(0.4 + 0.6 * m);
  const gs = (2.6 + 0.6 * Math.sin(t * 2.2)) * (0.8 + 0.35 * S.bright) * (1.6 - 0.6 * m);
  starGlow.scale.set(gs, gs, 1);
  starGroup.quaternion.copy(treeGroup.quaternion).invert();   // 星星始终正对镜头

  // 雪
  S.snow += (S.snowTarget - S.snow) * Math.min(1, dt * 1.5);
  const wind = (S.snow - 1) * 1.6, storm = clamp((S.snow - 1) / 4, 0, 1);
  for (let i = 0; i < SNOW_N; i++) {
    const k = i * 3;
    snow.pos[k + 1] -= snowSpeed[i] * dt * (0.55 + S.snow * 0.45);
    snow.pos[k] += (Math.sin(t * 0.8 + snowPhase[i]) * 0.35 + wind * snowSpeed[i]) * dt;
    if (snow.pos[k + 1] < -10) { snow.pos[k + 1] = 16; snow.pos[k] = rand(-30, 30); }
    if (snow.pos[k] > 32) snow.pos[k] = -32; else if (snow.pos[k] < -32) snow.pos[k] = 32;
    snow.alpha[i] = i < SNOW_BASE ? snowAlpha0[i] : snowAlpha0[i] * storm;
  }
  snow.g.attributes.position.needsUpdate = true;
  snow.g.attributes.aAlpha.needsUpdate = true;

  updateRockets(dt);
  fx.update(dt, t);
  updatePhotos(dt, t);
  if (S.countdown !== null && S.mode === 'camera') { updateCrop(dt); drawPortrait(finderX, 0, 0, finderC.width); }

  composer.render();
  if (S.photoPending) { S.photoPending = false; capturePhoto(); }

  if (++hudTick % 4 === 0) { if (S.mode === 'camera') updateMeters(); updateHint(); }
}
rebuildPhotos();
requestAnimationFrame(animate);
window.__magic = { S, sfx, photos, addPhotoImage, rebuildPhotos, savePhotos, startCountdown, get photoUrls() { return photoUrls; }, set photoUrls(v) { photoUrls = v; } };

// 开场：让星河自己转一会儿；没点开始前也有一点点烟花
setTimeout(() => { if (S.mode === 'idle') burst(-6, 6, -2, new THREE.Color('#ffcc55'), 120, 5); }, 1200);
