/**
 * Realistic-proportion 3D football player (Three.js), built from code (no external model files).
 * Human proportions (about 7.5 heads tall), a shaped head with jaw, eyes with iris texture and eyelids, nose,
 * lips, ears, brows, hair grown from a scalp patch with a real hairline, hands with fingers, and the club kit:
 * jersey in the club colour with badge and number, shorts, socks and boots.
 *
 * Loaded lazily (dynamic import) so three.js is only fetched when a "Nhân vật" card or the 3D viewer is used.
 * Look comes from PBR materials, an image-based environment light, soft shadows and filmic tone mapping.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { inkFor } from './clubs';
import { shade } from './character';

const INK = '#1f2f66';

/* ---------- textures ---------- */

function canvasTexture(canvas, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** Fine speckle used as a bump map on skin (pores). */
let poreTex = null;
function poreTexture() {
  if (poreTex) return poreTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, 256, 256);
  const r = rng(7);
  for (let i = 0; i < 5200; i++) {
    const v = 90 + Math.floor(r() * 90);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(r() * 256, r() * 256, 1.4, 1.4);
  }
  poreTex = canvasTexture(c, false);
  poreTex.wrapS = poreTex.wrapT = THREE.RepeatWrapping;
  poreTex.repeat.set(5, 5);
  return poreTex;
}

/** Hair strands running top to bottom: light/dark streaks. */
let strandTex = null;
function strandTexture() {
  if (strandTex) return strandTex;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b8b8b8'; ctx.fillRect(0, 0, 512, 512);
  const r = rng(11);
  for (let i = 0; i < 1100; i++) {
    const v = 70 + Math.floor(r() * 185);
    ctx.strokeStyle = `rgb(${v},${v},${v})`;
    ctx.lineWidth = 0.8 + r() * 2.2;
    const x = r() * 512;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + (r() - 0.5) * 14, 512); ctx.stroke();
  }
  strandTex = canvasTexture(c);
  strandTex.wrapS = strandTex.wrapT = THREE.RepeatWrapping;
  strandTex.repeat.set(2, 1);
  return strandTex;
}

/** Repeating blue-black pattern for tattoos. */
function inkPatternTexture(rx = 2) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = INK; ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.globalAlpha = 0.9;
  for (let row = 0; row < 3; row++) {
    ctx.beginPath();
    for (let x = 0; x <= 256; x += 32) ctx.lineTo(x, 22 + row * 42 + (x / 32 % 2 ? 16 : -16));
    ctx.stroke();
  }
  ctx.fillStyle = INK;
  for (let x = 16; x < 256; x += 64) { ctx.beginPath(); ctx.arc(x, 64, 6, 0, Math.PI * 2); ctx.fill(); }
  const t = canvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(rx, 1);
  return t;
}

function blushTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(225,95,100,.42)'); g.addColorStop(0.6, 'rgba(225,100,105,.16)'); g.addColorStop(1, 'rgba(225,100,105,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return canvasTexture(c);
}

/** Texture of an eyeball: sclera, iris with a darker rim, pupil. The iris faces +z (u = 0.25, v = 0.5 on a sphere). */
function eyeTexture(iris) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const ctx = c.getContext('2d');
  const sc = ctx.createLinearGradient(0, 0, 0, 512);
  sc.addColorStop(0, '#d9d2cf'); sc.addColorStop(0.5, '#f6f3f1'); sc.addColorStop(1, '#e4dedb');
  ctx.fillStyle = sc; ctx.fillRect(0, 0, 1024, 512);
  const cx = 256, cy = 256, R = 80;
  const ig = ctx.createRadialGradient(cx, cy, 8, cx, cy, R);
  ig.addColorStop(0, shade(iris, 0.35)); ig.addColorStop(0.55, iris); ig.addColorStop(0.92, shade(iris, -0.45)); ig.addColorStop(1, shade(iris, -0.75));
  ctx.fillStyle = ig; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
  const r = rng(3);
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 70; i++) { // fibres
    const a = r() * Math.PI * 2;
    ctx.strokeStyle = r() > 0.5 ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.2)';
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30); ctx.lineTo(cx + Math.cos(a) * (R - 6), cy + Math.sin(a) * (R - 6)); ctx.stroke();
  }
  ctx.fillStyle = '#060606'; ctx.beginPath(); ctx.arc(cx, cy, 33, 0, Math.PI * 2); ctx.fill();
  return canvasTexture(c);
}

/** The jersey wrapped around the torso: u = 0.25 is the front, 0.75 the back (seam under the left arm). */
function jerseyTexture({ color, ink, crest, number, name }) {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color; ctx.fillRect(0, 0, W, H);
  // subtle knit shading
  ctx.globalAlpha = 0.05; ctx.fillStyle = '#000';
  for (let x = 0; x < W; x += 6) ctx.fillRect(x, 0, 2, H);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.fillStyle = ink;
  const font = (px) => `800 ${px}px 'Barlow Condensed', 'Oswald', Impact, sans-serif`;
  // front: badge on the left chest (viewer's left), number below
  const fx = W * 0.25;
  if (crest) {
    const s = 66, k = Math.min(s / crest.width, s / crest.height);
    ctx.drawImage(crest, fx - 54 - (crest.width * k) / 2, 168 - (crest.height * k) / 2, crest.width * k, crest.height * k);
  } else {
    ctx.globalAlpha = 0.4; ctx.beginPath(); ctx.arc(fx - 54, 168, 24, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
  }
  if (number !== null && number !== undefined) { ctx.font = font(104); ctx.fillText(String(number), fx, 322); }
  // back: name above a big number
  const bx = W * 0.75;
  if (name) {
    ctx.font = font(38);
    let label = name.toUpperCase();
    while (ctx.measureText(label).width > 230 && label.length > 3) label = label.slice(0, -1);
    ctx.fillText(label, bx, 118);
  }
  if (number !== null && number !== undefined) { ctx.font = font(190); ctx.fillText(String(number), bx, 300); }
  return canvasTexture(c);
}

function loadImage(src, timeout = 3000) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), timeout);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = src;
  });
}

/* ---------- materials ---------- */

const std = (color, roughness = 0.6, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });

function skinMat(hex) {
  return new THREE.MeshPhysicalMaterial({
    color: hex, roughness: 0.58, metalness: 0, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(shade(hex, 0.3)),
    bumpMap: poreTexture(), bumpScale: 0.35,
  });
}
const clothMat = (hex, rough = 0.85, extra = {}) => new THREE.MeshPhysicalMaterial({ color: hex, roughness: rough, metalness: 0, sheen: 0.6, sheenRoughness: 0.6, sheenColor: new THREE.Color(shade(hex, 0.25)), ...extra });
function hairMat(hex, extra = {}) {
  return new THREE.MeshPhysicalMaterial({
    color: hex, map: strandTexture(), bumpMap: strandTexture(), bumpScale: 1.2, roughness: 0.5, metalness: 0,
    clearcoat: 0.25, clearcoatRoughness: 0.45, sheen: 0.5, sheenRoughness: 0.4, sheenColor: new THREE.Color(shade(hex, 0.45)), ...extra,
  });
}

/* ---------- geometry helpers ---------- */

function ball(mat, r, x, y, z, sx = 1, sy = 1, sz = 1, seg = 24) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.75)), mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}
const tube = (pts, r, mat, seg) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg || Math.max(14, pts.length * 3), r, 8, false), mat);
const cyl = (mat, rt, rb, h, x, y, z, seg = 24, open = false) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), mat);
  m.position.set(x, y, z);
  return m;
};

/** Surface of revolution from [y, r] control points, resampled at even heights (so v is linear in y). */
function lathe(ctrl, { segments = 48, rows = 40, phiStart = 0 } = {}) {
  const curve = new THREE.SplineCurve(ctrl.map(([y, r]) => new THREE.Vector2(y, r)));
  const dense = curve.getPoints(400);
  const y0 = ctrl[0][0], y1 = ctrl[ctrl.length - 1][0];
  const pts = [];
  let j = 0;
  for (let i = 0; i <= rows; i++) {
    const y = y0 + ((y1 - y0) * i) / rows;
    while (j < dense.length - 2 && dense[j + 1].x < y) j++;
    const a = dense[j], b = dense[j + 1];
    const t = b.x === a.x ? 0 : (y - a.x) / (b.x - a.x);
    pts.push(new THREE.Vector2(a.y + (b.y - a.y) * t, y));
  }
  return new THREE.LatheGeometry(pts, segments, phiStart, Math.PI * 2);
}

/* ---------- head ---------- */

const RX = 0.081, RY = 0.106, RZ = 0.095; // skull half-sizes (m)
const jawX = (yn) => (yn < 0 ? 1 - 0.3 * Math.pow(-yn, 1.5) : 1 - 0.05 * yn * yn);
const jawZ = (yn) => (yn < 0 ? 1 - 0.12 * -yn : 1);

function headGeometry() {
  const g = new THREE.SphereGeometry(1, 128, 96);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, x * RX * jawX(y), y * RY, z * RZ * jawZ(y));
  }
  g.computeVertexNormals();
  return g;
}

/** z of the face surface at (x, y), head space. */
function surfZ(x, y) {
  const yn = y / RY;
  if (Math.abs(yn) >= 1) return 0;
  const xn = x / (RX * jawX(yn));
  const inside = 1 - xn * xn - yn * yn;
  return inside <= 0 ? 0 : Math.sqrt(inside) * RZ * jawZ(yn);
}
const onHead = (x, y, off = 0) => new THREE.Vector3(x, y, surfZ(x, y) + off);
function normalAt(x, y) {
  const e = 0.002;
  const dzdx = (surfZ(x + e, y) - surfZ(x - e, y)) / (2 * e);
  const dzdy = (surfZ(x, y + e) - surfZ(x, y - e)) / (2 * e);
  return new THREE.Vector3(-dzdx, -dzdy, 1).normalize();
}
const quatAt = (x, y) => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normalAt(x, y));

/** A shell made of the head triangles whose centre (in unit-head coordinates) satisfies `pred`, pushed out by `offset`. */
function regionShell(headGeo, pred, offset) {
  const pos = headGeo.attributes.position, nrm = headGeo.attributes.normal, uv = headGeo.attributes.uv, index = headGeo.index;
  const keep = [];
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t), b = index.getX(t + 1), c = index.getX(t + 2);
    const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3 / RX;
    const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3 / RY;
    const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3 / RZ;
    if (pred(cx, cy, cz)) keep.push(a, b, c);
  }
  const g = new THREE.BufferGeometry();
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    out[i * 3] = pos.getX(i) + nrm.getX(i) * offset;
    out[i * 3 + 1] = pos.getY(i) + nrm.getY(i) * offset;
    out[i * 3 + 2] = pos.getZ(i) + nrm.getZ(i) * offset;
  }
  g.setAttribute('position', new THREE.BufferAttribute(out, 3));
  g.setAttribute('normal', nrm.clone());
  g.setAttribute('uv', uv.clone());
  g.setIndex(keep);
  return g;
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Scalp region with a hairline: high on the forehead, low at the temples and nape. */
const scalp = ({ front = 0.5, nape = -0.5, temple = 0.05 } = {}) => (x, y, z) => {
  const f = smooth(-0.35, 0.65, z);
  let hl = nape + (front - nape) * f;
  hl -= (front - temple) * smooth(0.5, 0.95, Math.abs(x)) * smooth(-0.55, 0.1, z) * (1 - smooth(0.5, 0.95, z));
  return y > hl;
};

/* ---------- hair ---------- */

function buildHair(style, color, headGeo) {
  const g = new THREE.Group();
  const mat = hairMat(color);
  const shell = (pred, off = 0.0065, m = mat) => new THREE.Mesh(regionShell(headGeo, pred, off), m);
  const vol = (r, x, y, z, sx, sy, sz, rot = [0, 0, 0]) => { const b = ball(mat, r, x, y, z, sx, sy, sz, 28); b.rotation.set(...rot); return b; };
  switch (style) {
    case 0: g.add(shell(scalp())); g.add(vol(0.05, 0, 0.082, 0.03, 1.3, 0.4, 1.35)); break;
    case 1: g.add(shell(scalp({ front: 0.4, nape: -0.1, temple: 0.25 }), 0.0025)); break;
    case 2: // swept quiff
      g.add(shell(scalp({ front: 0.46 })));
      g.add(vol(0.05, 0.014, 0.088, 0.062, 1.5, 0.5, 1.5, [0.55, 0, -0.35]));
      g.add(vol(0.04, -0.022, 0.086, 0.07, 1.2, 0.45, 1.2, [0.6, 0, 0.4]));
      break;
    case 3: { // curls
      const base = shell(scalp({ front: 0.4 }), 0.004);
      g.add(base);
      const pos = base.geometry.attributes.position, idx = base.geometry.index;
      const seen = new Set();
      for (let i = 0; i < idx.count; i += 7) {
        const v = idx.getX(i);
        if (seen.has(v)) continue;
        seen.add(v);
        g.add(ball(mat, 0.015, pos.getX(v), pos.getY(v), pos.getZ(v), 1, 1, 1, 12));
      }
      break;
    }
    case 4: { // long hair falling behind the shoulders
      g.add(shell(scalp({ front: 0.5, nape: -0.62 })));
      const back = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.082, 0.3, 36, 1, true, Math.PI / 2 + 0.3, Math.PI - 0.6), hairMat(color, { side: THREE.DoubleSide }));
      back.position.set(0, -0.14, -0.012);
      g.add(back);
      break;
    }
    case 5: { // mohawk
      g.add(shell(scalp({ front: 0.4, nape: -0.1, temple: 0.25 }), 0.0018));
      g.add(shell((x, y, z) => y > 0.1 && Math.abs(x) < 0.2 && z > -0.78, 0.012));
      for (let i = -4; i <= 4; i++) { const a = i * 0.2; g.add(vol(0.02, 0, Math.cos(a) * 0.113, Math.sin(a) * 0.1 - 0.005, 0.6, 1.7, 1.4)); }
      break;
    }
    case 6: g.add(ball(mat, 0.122, 0, 0.058, -0.052, 1.05, 0.98, 1, 40)); break;
    case 8: g.add(shell(scalp())); g.add(vol(0.035, 0, 0.125, -0.045, 1, 1, 1)); break;
    case 9: {
      g.add(shell(scalp({ nape: -0.45 })));
      const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.17, 8, 14), mat);
      tail.position.set(0, -0.02, -0.12); tail.rotation.x = 0.42;
      g.add(tail);
      break;
    }
    case 10: // fringe
      g.add(shell(scalp({ front: 0.1, temple: 0.0 })));
      g.add(vol(0.05, 0, 0.082, 0.05, 1.5, 0.6, 1.05, [0.7, 0, 0]));
      break;
    case 11: // undercut
      g.add(shell(scalp({ front: 0.4, nape: -0.05, temple: 0.28 }), 0.0022));
      g.add(vol(0.07, 0, 0.09, 0.0, 1.0, 0.85, 1.35));
      break;
    case 12: { // spiky
      const base = shell(scalp({ front: 0.45 }), 0.004);
      g.add(base);
      const pos = base.geometry.attributes.position, idx = base.geometry.index, nrm = base.geometry.attributes.normal;
      const seen = new Set();
      for (let i = 0; i < idx.count; i += 14) {
        const v = idx.getX(i);
        if (seen.has(v) || pos.getY(v) < 0.05) continue;
        seen.add(v);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.045, 10), mat);
        const dir = new THREE.Vector3(nrm.getX(v), nrm.getY(v), nrm.getZ(v)).normalize();
        cone.position.set(pos.getX(v), pos.getY(v), pos.getZ(v)).addScaledVector(dir, 0.016);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        g.add(cone);
      }
      break;
    }
    case 13:
      g.add(shell((x, y, z) => y > -0.45 && y < 0.2 && z < 0.15 && (Math.abs(x) > 0.55 || z < -0.3), 0.006));
      g.add(shell((x, y, z) => y > 0.62 && z > -0.5, 0.003));
      break;
    default: break; // 7: bald
  }
  return g;
}

/* ---------- face ---------- */

/** Expressions, index = FACES in character.ts. */
const EXPR = [
  /* 0 Cười */ { mouth: 'smile', depth: 0.0095, w: 0.026, browTilt: 0.03, browLift: 0 },
  /* 1 Nghiêm */ { mouth: 'flat', w: 0.022, browTilt: 0, browLift: -0.002 },
  /* 2 Toe toét */ { eyes: 'happy', mouth: 'open', w: 0.03, browTilt: 0.08, browLift: 0.006 },
  /* 3 Tự tin */ { mouth: 'smirk', depth: 0.008, w: 0.026, browTilt: 0.02, browLift: 0, browR: 0.006 },
  /* 4 Ngạc nhiên */ { wide: true, mouth: 'o', w: 0.01, browTilt: 0.08, browLift: 0.013 },
  /* 5 Ria */ { mouth: 'smile', depth: 0.007, w: 0.024, browTilt: 0.03, browLift: 0, mustache: true },
  /* 6 Nhếch mép */ { mouth: 'smirk', depth: 0.005, w: 0.022, browTilt: 0, browLift: 0, browL: 0.007 },
  /* 7 Buồn */ { mouth: 'frown', depth: 0.007, w: 0.022, browTilt: 0.34, browLift: 0.002, tear: true, lidDrop: 0.15 },
  /* 8 Nháy mắt */ { eyes: 'wink', mouth: 'smile', depth: 0.01, w: 0.028, browTilt: 0.03, browLift: 0, browR: 0.004 },
  /* 9 Râu quai nón */ { mouth: 'smile', depth: 0.007, w: 0.024, browTilt: 0.03, browLift: 0, beard: true },
  /* 10 Ngượng */ { mouth: 'smile', depth: 0.005, w: 0.016, browTilt: 0.14, browLift: 0.003, shy: true },
  /* 11 Cau có */ { mouth: 'frown', depth: 0.005, w: 0.02, browTilt: -0.4, browLift: -0.004 },
];

const EX = 0.031, EY = 0.004, EYE_R = 0.0118;

function buildEye(side, look, skin, lashMat, closed, wide, lidDrop = 0) {
  const g = new THREE.Group();
  g.position.set(side * EX, EY, surfZ(side * EX, EY) - 0.0055);
  const eyeMat = new THREE.MeshPhysicalMaterial({ map: eyeTexture(look.eyeColor), roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 });
  g.add(new THREE.Mesh(new THREE.SphereGeometry(EYE_R, 36, 28), eyeMat));
  const lidTop = closed ? 1.7 : wide ? 1.12 : 1.27 + lidDrop;
  const lidBot = closed ? 1.45 : wide ? 2.2 : 2.0;
  g.add(new THREE.Mesh(new THREE.SphereGeometry(EYE_R * 1.07, 30, 20, 0, Math.PI * 2, 0, lidTop), skin));
  g.add(new THREE.Mesh(new THREE.SphereGeometry(EYE_R * 1.07, 30, 20, 0, Math.PI * 2, lidBot, Math.PI - lidBot), skin));
  // lash line along the upper lid edge
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const a = -0.95 + (i / 12) * 1.9;
    const th = lidTop;
    pts.push(new THREE.Vector3(Math.sin(a) * Math.sin(th) * EYE_R * 1.085, Math.cos(th) * EYE_R * 1.085, Math.cos(a) * Math.sin(th) * EYE_R * 1.085));
  }
  g.add(tube(pts, 0.0011, lashMat, 20));
  return g;
}

function buildFace(look, headGeo, skin) {
  const e = EXPR[look.face] || EXPR[0];
  const g = new THREE.Group();
  const lashMat = std('#14100e', 0.5);
  const browMat = hairMat(shade(look.hairColor, -0.12));
  const lipTone = new THREE.Color(shade(look.skin, -0.05)).lerp(new THREE.Color('#b25460'), 0.5);
  const lipMat = new THREE.MeshPhysicalMaterial({ color: lipTone, roughness: 0.4, clearcoat: 0.25, sheen: 0.5, sheenColor: lipTone });
  const darkMat = std('#4a1f22', 0.5);

  [-1, 1].forEach((side) => {
    const ex = side * EX;
    const happy = e.eyes === 'happy' || (e.eyes === 'wink' && side === 1);
    if (happy) {
      g.add(buildEye(side, look, skin, lashMat, true, false));
      const pts = [];
      for (let i = 0; i <= 10; i++) { const t = (i / 10) * 2 - 1; pts.push(onHead(ex + t * 0.016, EY - 0.002 + 0.0075 * (1 - t * t), 0.0105)); }
      g.add(tube(pts, 0.0016, lashMat));
    } else {
      g.add(buildEye(side, look, skin, lashMat, false, Boolean(e.wide), e.lidDrop || 0));
    }
    // brow
    const lift = (e.browLift || 0) + (side === -1 ? (e.browL || 0) : (e.browR || 0));
    const by = EY + 0.027 + lift;
    const tilt = -side * (e.browTilt || 0);
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const t = (i / 8) * 2 - 1;
      const lx = t * 0.0235, ly = 0.0045 * (1 - t * t);
      pts.push(onHead(ex + lx * Math.cos(tilt) - ly * Math.sin(tilt), by + lx * Math.sin(tilt) + ly * Math.cos(tilt), 0.0045));
    }
    const brow = tube(pts, 0.0036, browMat);
    brow.scale.z = 0.7;
    g.add(brow);
  });

  // nose
  const nz = (y) => surfZ(0, y);
  g.add(ball(skin, 0.0105, 0, -0.034, nz(-0.034) + 0.011, 1, 0.95, 1.05, 20));
  [-1, 1].forEach((s) => {
    g.add(ball(skin, 0.0075, s * 0.0105, -0.032, nz(-0.032) + 0.0035, 1, 1, 0.9, 16));
    g.add(ball(std('#3a1f1c', 0.8), 0.0028, s * 0.0058, -0.0405, nz(-0.0405) + 0.0105, 1, 0.7, 0.9, 10));
  });
  const bridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.0072, 0.036, 6, 12), skin);
  bridge.position.set(0, -0.006, nz(-0.006) + 0.003);
  bridge.rotation.x = -0.2;
  g.add(bridge);

  // mouth
  const my = -0.064;
  const curve = (kind, w, depth, off) => {
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const t = (i / 16) * 2 - 1;
      let y = 0;
      if (kind === 'smile') y = -depth * (1 - t * t);
      if (kind === 'frown') y = depth * (1 - t * t);
      if (kind === 'smirk') y = -depth * (1 - t * t) + 0.0055 * t;
      pts.push(onHead(t * w, my + y + off, 0.0045));
    }
    return pts;
  };
  if (['smile', 'frown', 'smirk', 'flat'].includes(e.mouth)) {
    g.add(tube(curve(e.mouth, e.w, e.depth || 0, 0), 0.0011, darkMat));
    const up = tube(curve(e.mouth, e.w * 0.92, (e.depth || 0) * 0.85, 0.0042), 0.0031, lipMat);
    up.scale.z = 0.8;
    g.add(up);
    const lo = tube(curve(e.mouth, e.w * 0.85, (e.depth || 0) * 1.1, -0.0048), 0.0042, lipMat);
    lo.scale.z = 0.8;
    g.add(lo);
  } else if (e.mouth === 'open') {
    const m = new THREE.Mesh(new THREE.CircleGeometry(e.w, 28, Math.PI, Math.PI), new THREE.MeshStandardMaterial({ color: '#5a1d22', roughness: 0.45, side: THREE.DoubleSide }));
    m.position.copy(onHead(0, my + 0.003, 0.0035));
    m.quaternion.copy(quatAt(0, my));
    m.scale.set(1, 0.95, 1);
    g.add(m);
    const teeth = new THREE.Mesh(new THREE.PlaneGeometry(e.w * 1.5, 0.0055), new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.3 }));
    teeth.position.copy(onHead(0, my + 0.0005, 0.0042));
    teeth.quaternion.copy(quatAt(0, my));
    g.add(teeth);
    const upTube = tube(curve('smile', e.w * 1.02, 0.0016, 0.0042), 0.0031, lipMat); upTube.scale.z = 0.8; g.add(upTube);
    const loTube = tube(curve('smile', e.w * 0.95, 0.011, -0.0048), 0.004, lipMat); loTube.scale.z = 0.8; g.add(loTube);
  } else if (e.mouth === 'o') {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.0095, 24), new THREE.MeshStandardMaterial({ color: '#4a1a1e', roughness: 0.45 }));
    m.position.copy(onHead(0, my - 0.004, 0.0045));
    m.quaternion.copy(quatAt(0, my));
    m.scale.set(0.9, 1.25, 1);
    g.add(m);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0105, 0.0032, 10, 28), lipMat);
    ring.position.copy(onHead(0, my - 0.004, 0.0045));
    ring.quaternion.copy(quatAt(0, my));
    ring.scale.set(0.9, 1.25, 0.8);
    g.add(ring);
  }

  // cheeks
  const blushMat = new THREE.MeshBasicMaterial({ map: blushTexture(), transparent: true, depthWrite: false, opacity: e.shy ? 1 : 0.55 });
  [-1, 1].forEach((side) => {
    const cx = side * 0.046, cy = -0.03;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(e.shy ? 0.07 : 0.055, e.shy ? 0.05 : 0.04), blushMat);
    m.position.copy(onHead(cx, cy, 0.0015));
    m.quaternion.copy(quatAt(cx, cy));
    g.add(m);
  });
  if (e.tear) g.add(ball(std('#9bd3ff', 0.05, { transparent: true, opacity: 0.85 }), 0.0036, -0.037, -0.021, surfZ(-0.037, -0.021) + 0.0018, 1, 1.6, 0.8, 10));

  const hair = hairMat(look.hairColor);
  if (e.mustache) {
    [-1, 1].forEach((side) => {
      const s = ball(hair, 0.0085, side * 0.0115, -0.052, nz(-0.052) + 0.0085, 1.9, 0.62, 0.8, 14);
      s.rotation.z = -side * 0.28;
      g.add(s);
    });
  }
  if (e.beard) {
    g.add(new THREE.Mesh(regionShell(headGeo, (x, y, z) => z > -0.2 && (y < -0.52 || (y < -0.3 && Math.abs(x) > 0.5)), 0.0055), hairMat(look.hairColor, { side: THREE.DoubleSide })));
    [-1, 1].forEach((side) => g.add(ball(hair, 0.0085, side * 0.0125, -0.05, nz(-0.05) + 0.008, 1.9, 0.62, 0.8, 14)));
  }
  return g;
}

function buildGlasses(kind) {
  const g = new THREE.Group();
  if (!kind) return g;
  const frame = std('#16161b', 0.35, { metalness: 0.3 });
  const lens = kind === 3
    ? new THREE.MeshPhysicalMaterial({ color: '#0b0b0d', roughness: 0.06, metalness: 0.1, clearcoat: 1 })
    : new THREE.MeshPhysicalMaterial({ color: '#d6ecff', roughness: 0.04, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false });
  const rx = kind === 1 ? 0.0295 : 0.0325, ry = kind === 1 ? 0.0295 : 0.0235;
  [-1, 1].forEach((side) => {
    const ex = side * EX;
    const grp = new THREE.Group();
    grp.position.copy(onHead(ex, EY, 0.014));
    grp.quaternion.copy(quatAt(ex, EY));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 14, 56), frame);
    ring.scale.set(rx, ry, 0.07);
    grp.add(ring);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 40), lens);
    disc.scale.set(rx, ry, 1);
    grp.add(disc);
    g.add(grp);
    const from = onHead(side * (EX + rx), EY + 0.003, 0.014);
    const to = new THREE.Vector3(side * 0.079, -0.004, -0.005);
    const len = from.distanceTo(to);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0013, 0.0013, len, 8), frame);
    arm.position.copy(from.clone().add(to).multiplyScalar(0.5));
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    g.add(arm);
  });
  const bridge = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0013, 8, 16, Math.PI), frame);
  bridge.position.copy(onHead(0, EY + 0.005, 0.015));
  g.add(bridge);
  return g;
}

/* ---------- hands ---------- */

function makeHand(mat, side) {
  const g = new THREE.Group();
  g.add(ball(mat, 0.0365, 0, -0.045, 0, 1, 1.25, 0.46, 20)); // palm
  const lens = [0.036, 0.04, 0.037, 0.03], offs = [-0.0235, -0.0078, 0.0078, 0.0235];
  lens.forEach((len, i) => {
    const f = new THREE.Group();
    f.position.set(offs[i], -0.088, 0);
    f.rotation.x = -0.22 - i * 0.03;
    const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, len * 0.55, 4, 10), mat);
    a.position.y = -len * 0.28;
    f.add(a);
    const f2 = new THREE.Group();
    f2.position.y = -len * 0.55;
    f2.rotation.x = -0.45;
    const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.0078, len * 0.45, 4, 10), mat);
    b.position.y = -len * 0.24;
    f2.add(b);
    f.add(f2);
    g.add(f);
  });
  const th = new THREE.Group();
  th.position.set(side * 0.034, -0.05, 0.004);
  th.rotation.set(-0.3, 0, side * 0.55);
  const t1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.03, 4, 10), mat);
  t1.position.y = -0.02;
  th.add(t1);
  const t2g = new THREE.Group();
  t2g.position.y = -0.04; t2g.rotation.x = -0.25;
  const t2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.022, 4, 10), mat);
  t2.position.y = -0.015;
  t2g.add(t2);
  th.add(t2g);
  g.add(th);
  g.rotation.y = -side * Math.PI / 2;
  return g;
}

/* ---------- the player ---------- */

const HEAD_Y = 1.64;

/**
 * Builds the player. Resolves to { group, dispose }.
 * @param {{look: object, color: string, crestSrc?: string, number: number|null, name?: string}} o
 */
export async function createPlayer({ look, color, crestSrc, number, name }) {
  const ink = inkFor(color);
  const crest = await loadImage(crestSrc);
  const root = new THREE.Group();
  const skin = skinMat(look.skin);
  const skinDark = skinMat(shade(look.skin, -0.08));
  const shorts = clothMat(shade(color, -0.5));
  const sock = clothMat(color, 0.9);
  const trim = clothMat(ink, 0.8);
  const boot = new THREE.MeshPhysicalMaterial({ color: '#16181d', roughness: 0.38, clearcoat: 0.55 });
  const sole = std('#f0f0f0', 0.6);
  const inkMat = std(INK, 0.6);

  /* legs */
  [-1, 1].forEach((s) => {
    const leg = new THREE.Group();
    leg.position.x = s * 0.092;
    // boot (foot points forward, slightly out)
    const foot = new THREE.Group();
    foot.rotation.y = s * 0.12;
    foot.add(ball(boot, 0.05, 0, 0.05, 0.025, 1, 0.95, 2.3, 28));
    foot.add(ball(boot, 0.045, 0, 0.038, 0.115, 1, 0.8, 1.1, 20));
    const sl = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.016, 0.285), sole);
    sl.position.set(0, 0.008, 0.045);
    foot.add(sl);
    leg.add(foot);
    // sock over the calf
    leg.add(new THREE.Mesh(lathe([[0.07, 0.04], [0.1, 0.039], [0.18, 0.046], [0.27, 0.056], [0.34, 0.058], [0.41, 0.052], [0.47, 0.05]], { segments: 36, rows: 20 }), sock));
    leg.add(cyl(trim, 0.0525, 0.0525, 0.024, 0, 0.456, 0, 36));
    // knee + thigh (skin) under the shorts
    leg.add(ball(skin, 0.056, 0, 0.5, 0.004, 1, 1.0, 1, 24));
    leg.add(new THREE.Mesh(lathe([[0.5, 0.054], [0.56, 0.062], [0.64, 0.072], [0.72, 0.078]], { segments: 32, rows: 12 }), skin));
    if (look.tattoo === 3) {
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0645, 0.059, 0.1, 32, 1, true), new THREE.MeshStandardMaterial({ map: inkPatternTexture(3), transparent: true, roughness: 0.7 }));
      wrap.position.y = 0.56;
      leg.add(wrap);
    }
    // shorts leg
    leg.add(new THREE.Mesh(lathe([[0.6, 0.1], [0.68, 0.096], [0.76, 0.095], [0.82, 0.092]], { segments: 36, rows: 10 }), shorts));
    root.add(leg);
  });
  const hipMesh = new THREE.Mesh(lathe([[0.74, 0.122], [0.8, 0.146], [0.86, 0.15], [0.94, 0.144], [1.0, 0.138]], { segments: 40, rows: 14 }), shorts);
  hipMesh.scale.z = 0.62;
  root.add(hipMesh);

  /* jersey torso */
  const torsoGeo = lathe([[0.8, 0.176], [0.9, 0.166], [1.0, 0.156], [1.1, 0.166], [1.2, 0.182], [1.29, 0.195], [1.37, 0.196], [1.43, 0.18], [1.47, 0.13], [1.5, 0.078], [1.515, 0.062]], { segments: 64, rows: 44, phiStart: -Math.PI / 2 });
  const jersey = clothMat('#ffffff', 0.85, { map: jerseyTexture({ color, ink, crest, number, name }), sheen: 0.25, sheenColor: new THREE.Color(color) });
  const torso = new THREE.Mesh(torsoGeo, jersey);
  torso.scale.z = 0.62;
  root.add(torso);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.011, 12, 32), trim);
  collar.rotation.x = Math.PI / 2; collar.position.set(0, 1.508, 0.004); collar.scale.set(1, 0.85, 1);
  root.add(collar);

  /* arms */
  const jerseyPlain = clothMat(color);
  [-1, 1].forEach((s) => {
    const arm = new THREE.Group();
    arm.position.set(s * 0.215, 1.4, 0);
    arm.rotation.z = s * 0.13;
    arm.add(ball(jerseyPlain, 0.056, 0, -0.01, 0, 1, 0.95, 0.92, 24)); // shoulder
    arm.add(cyl(jerseyPlain, 0.051, 0.056, 0.15, 0, -0.085, 0, 28));
    arm.add(cyl(trim, 0.0565, 0.0565, 0.018, 0, -0.158, 0, 28));
    arm.add(cyl(skin, 0.045, 0.04, 0.12, 0, -0.226, 0, 24));
    const fore = new THREE.Group();
    fore.position.set(0, -0.285, 0);
    fore.rotation.set(-0.12, 0, -s * 0.05);
    fore.add(ball(skin, 0.04, 0, 0, 0, 1, 1, 1, 20)); // elbow
    fore.add(new THREE.Mesh(lathe([[-0.25, 0.028], [-0.18, 0.032], [-0.09, 0.039], [-0.02, 0.041]], { segments: 28, rows: 10 }), skin));
    const hand = makeHand(skin, s);
    hand.position.set(0, -0.26, 0);
    fore.add(hand);
    if (look.tattoo === 1) {
      [-0.08, -0.13, -0.18].forEach((y) => {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0425 + (y + 0.02) * 0.0587, 0.0034, 8, 32), inkMat);
        ring.rotation.x = Math.PI / 2; ring.position.y = y;
        fore.add(ring);
      });
    }
    if (look.tattoo === 2) {
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0425, 0.0295, 0.22, 28, 1, true), new THREE.MeshStandardMaterial({ map: inkPatternTexture(3), transparent: true, roughness: 0.7 }));
      wrap.position.y = -0.135;
      fore.add(wrap);
    }
    arm.add(fore);
    root.add(arm);
  });

  /* neck + head */
  root.add(new THREE.Mesh(lathe([[1.46, 0.057], [1.5, 0.052], [1.55, 0.05], [1.6, 0.05]], { segments: 32, rows: 10 }), skinDark));
  if (look.tattoo === 4) {
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0505, 0.0515, 0.05, 32, 1, true), new THREE.MeshStandardMaterial({ map: inkPatternTexture(2), transparent: true, roughness: 0.7 }));
    wrap.position.y = 1.545;
    root.add(wrap);
  }
  const head = new THREE.Group();
  head.position.set(0, HEAD_Y, 0.004);
  const headGeo = headGeometry();
  head.add(new THREE.Mesh(headGeo, skin));
  [-1, 1].forEach((side) => { // ears
    const ear = ball(skin, 0.034, side * (RX + 0.0015), -0.012, -0.004, 0.34, 1, 0.7, 20);
    ear.rotation.z = -side * 0.1;
    head.add(ear);
    head.add(ball(skinDark, 0.021, side * (RX + 0.0048), -0.012, -0.0015, 0.2, 0.85, 0.5, 14));
  });
  head.add(buildFace(look, headGeo, skin));
  head.add(buildGlasses(look.glasses || 0));
  if (look.tattoo === 5) {
    head.add(ball(inkMat, 0.0034, 0.037, -0.021, surfZ(0.037, -0.021) + 0.0012, 1, 1.5, 0.6, 10));
    head.add(tube([onHead(0.058, 0.02, 0.0012), onHead(0.066, 0.011, 0.0012), onHead(0.06, 0.004, 0.0012), onHead(0.068, -0.005, 0.0012)], 0.0012, inkMat));
  }
  head.add(buildHair(look.hair, look.hairColor, headGeo));
  root.add(head);

  root.traverse((o) => { if (o.isMesh && !(o.material && o.material.transparent && o.material.map)) { o.castShadow = true; o.receiveShadow = true; } });
  torso.receiveShadow = false; // avoids shadow speckle where the shorts meet the jersey hem

  const toDispose = [];
  root.traverse((o) => {
    if (o.geometry) toDispose.push(o.geometry);
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { toDispose.push(m); if (m.map && m.map !== strandTex) toDispose.push(m.map); });
  });
  return { group: root, dispose: () => toDispose.forEach((d) => d.dispose && d.dispose()) };
}

/* ---------- scene helpers ---------- */

function setupRenderer(renderer) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
}

function envFor(renderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const tex = pm.fromScene(room, 0.04).texture;
  room.dispose();
  pm.dispose();
  return tex;
}

function makeScene(env) {
  const scene = new THREE.Scene();
  scene.environment = env;
  scene.environmentIntensity = 0.7;
  const key = new THREE.DirectionalLight(0xfff1e2, 2.3);
  key.position.set(1.2, 3.6, 2.8);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -1.2; key.shadow.camera.right = 1.2; key.shadow.camera.top = 2.2; key.shadow.camera.bottom = -0.5;
  key.shadow.camera.near = 0.5; key.shadow.camera.far = 9;
  key.shadow.bias = -0.0003; key.shadow.normalBias = 0.006;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xa8ceff, 1.0);
  rim.position.set(-2.4, 2.2, -2.8);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffe6d0, 0.45);
  fill.position.set(-2.5, 1.2, 2.5);
  scene.add(fill);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.3 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  return scene;
}

const BASE = 5.1;
function makeCamera(aspect) {
  const cam = new THREE.PerspectiveCamera(23, aspect, 0.1, 50);
  cam.position.set(0, 0.95, BASE);
  cam.lookAt(0, 0.9, 0);
  return cam;
}

/* ---------- still image (for the cards) ---------- */

let shared = null;

/** PNG data URL of the player (transparent background). */
export async function snapshot(opts, { width = 300, height = 520, yaw = 0.3, focus } = {}) {
  if (!shared) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    setupRenderer(renderer);
    shared = { renderer, env: envFor(renderer) };
  }
  const { renderer, env } = shared;
  renderer.setSize(width, height, false);
  const scene = makeScene(env);
  const player = await createPlayer(opts);
  player.group.rotation.y = yaw;
  scene.add(player.group);
  const cam = makeCamera(width / height);
  if (focus === 'head') { cam.position.set(0, 1.64, 1.0); cam.lookAt(0, 1.635, 0); }
  if (focus === 'upper') { cam.position.set(0, 1.12, 3.45); cam.lookAt(0, 1.09, 0); } // head to knees: reads better on a small card
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL('image/png');
  player.dispose();
  return url;
}

/* ---------- interactive viewer ---------- */

/**
 * Renders the player into `canvas`, slowly spinning; drag to turn it, wheel to zoom.
 * @returns {Promise<{dispose: () => void, setSpin: (on: boolean) => void, setYaw: (y: number) => void, isSpinning: () => boolean}>}
 */
export async function createViewer(canvas, opts) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  setupRenderer(renderer);
  const env = envFor(renderer);
  const scene = makeScene(env);
  const player = await createPlayer(opts);
  const pivot = new THREE.Group();
  pivot.add(player.group);
  scene.add(pivot);
  const cam = makeCamera(1);
  let dist = BASE;
  let spin = true;
  let dragging = false;
  let lastX = 0;
  let velocity = 0;
  let raf = 0;
  let last = performance.now();
  let disposed = false;

  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  };
  const onDown = (e) => { dragging = true; lastX = e.clientX; velocity = 0; canvas.setPointerCapture(e.pointerId); };
  const onMove = (e) => { if (!dragging) return; const dx = e.clientX - lastX; lastX = e.clientX; pivot.rotation.y += dx * 0.012; velocity = dx * 0.012; };
  const onUp = () => { dragging = false; };
  const onWheel = (e) => { e.preventDefault(); dist = Math.max(1.6, Math.min(7.5, dist + e.deltaY * 0.004)); };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(canvas);
  resize();

  const frame = (now) => {
    if (disposed) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!dragging) {
      if (spin) pivot.rotation.y += dt * 0.9;
      else if (Math.abs(velocity) > 0.0005) { pivot.rotation.y += velocity; velocity *= 0.94; }
    }
    const zoom = BASE - dist; // zooming in drifts the aim up towards the head
    cam.position.set(0, 0.95 + zoom * 0.2, dist);
    cam.lookAt(0, 0.9 + zoom * 0.2, 0);
    renderer.render(scene, cam);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    setSpin: (on) => { spin = on; },
    setYaw: (y) => { pivot.rotation.y = y; },
    isSpinning: () => spin,
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      player.dispose();
      env.dispose();
      renderer.dispose();
    },
  };
}
