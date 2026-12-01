/**
 * LEGO-style football minifigure (Three.js), built from code: no external model files, no extra dependency.
 *
 * Structure (every part is its own mesh/group, named so it is easy to find and swap):
 *   FootballCharacter
 *     Head (Face, Hair)  Neck  Torso (Jersey, TeamLogo, JerseyNumber, PlayerName)
 *     LeftArm (LeftHand)  RightArm (RightHand)  Hip
 *     LeftLeg (LeftShorts, LeftSock, LeftFootballBoot)  RightLeg (...)   Football
 *
 * Customisation is applied IN PLACE (the scene is built once): the skin colour only recolours the shared skin
 * material, the hair is a separate group that gets swapped, the face is a canvas print that is redrawn, the kit
 * colour recolours the jersey/shorts/socks materials and redraws the jersey prints.
 *
 * Loaded lazily (dynamic import) so three.js is only fetched when a "Nhân vật" card or the 3D viewer is used.
 * Look: ABS-plastic PBR materials, rounded (bevelled) edges, image-based light, soft shadows.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { inkFor } from './clubs';
import { shade } from './character';
import { buildHair, rng, HEAD_R, HEAD_HEIGHT, HEAD_BEVEL, headRadiusAt } from './characterHair';

const INK = '#1f2f66';
const S = 0.046; // minifigure millimetres -> scene units (the figure is about 1.75 high)

/* ---------- shared geometry cache (never disposed: tiny and reused by every figure) ---------- */

const geoCache = new Map();
const cached = (key, make) => { let g = geoCache.get(key); if (!g) { g = make(); geoCache.set(key, g); } return g; };
const rbox = (w, h, d, r = 0.4, seg = 3) => cached(`rb${w},${h},${d},${r},${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, r));
const cylG = (rt, rb, h, seg = 32) => cached(`cy${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
const sphG = (r = 1, w = 24, h = 18) => cached(`sp${r},${w},${h}`, () => new THREE.SphereGeometry(r, w, h));
/** Torso: the trapezoid of a minifigure (broad shoulders, narrower waist) with softly rounded edges. */
const torsoGeo = () => cached('torso', () => {
  const g = new RoundedBoxGeometry(10.4, 12.6, 4.6, 6, 0.85);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / 12.6 + 0.5; // 0 bottom .. 1 top
    p.setX(i, p.getX(i) * (0.86 + 0.14 * t));
    p.setZ(i, p.getZ(i) * (t < 0.5 ? 1 : 1 - 0.05 * (t - 0.5) * 2));
  }
  g.computeVertexNormals();
  return g;
});

/** Head: a cylinder with generously rounded forehead, cheek and chin edges. */
const headGeo = () => cached('head', () => {
  const pts = [];
  const N = 14, half = HEAD_HEIGHT / 2;
  pts.push(new THREE.Vector2(0, -half));
  for (let i = 0; i <= N; i++) { const y = -half + (i / N) * HEAD_BEVEL * 1.0; pts.push(new THREE.Vector2(headRadiusAt(y), y)); }
  pts.push(new THREE.Vector2(HEAD_R, -half + HEAD_BEVEL + 0.001), new THREE.Vector2(HEAD_R, half - HEAD_BEVEL - 0.001));
  for (let i = 0; i <= N; i++) { const y = half - HEAD_BEVEL + (i / N) * HEAD_BEVEL; pts.push(new THREE.Vector2(headRadiusAt(y), y)); }
  pts.push(new THREE.Vector2(0, half));
  return new THREE.LatheGeometry(pts, 72);
});

/** The printed face: a thin skin that hugs the rounded head front (u along the arc, v linear in height). */
const faceGeo = () => {
  const pts = [];
  const Y = 3.55, N = 36;
  for (let k = 0; k <= N; k++) { const y = -Y + (2 * Y * k) / N; pts.push(new THREE.Vector2(headRadiusAt(y) + 0.03, y)); }
  return new THREE.LatheGeometry(pts, 56, -0.96, 1.92);
};

/* ---------- materials ---------- */

/** ABS plastic: smooth, slightly glossy, with a thin clear-coat reflection. */
function plastic(color, extra = {}) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.22, specularIntensity: 0.8, ...extra });
}
const matteDecal = (map) => new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });

function canvasTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

const imageCache = new Map();
function loadImage(src, timeout = 3000) {
  if (!src) return Promise.resolve(null);
  if (!imageCache.has(src)) {
    imageCache.set(src, new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => resolve(null), timeout);
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = () => { clearTimeout(timer); resolve(null); };
      img.src = src;
    }));
  }
  return imageCache.get(src);
}

function mesh(geo, mat, x = 0, y = 0, z = 0, name) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (name) m.name = name;
  return m;
}
function group(name, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);
  return g;
}

/* ---------- textures drawn with canvas ---------- */

/** Jersey print on the front / back plane (9.4 x 12.6 mm): pattern, collar, badge, number, name. */
const PLANE_W = 9.4, PLANE_H = 12.6;
function drawJersey(canvas, side, k) {
  const { style, primary, secondary, accent, collar, skin, crest, number, name } = k;
  const W = canvas.width, H = canvas.height, K = W / PLANE_W;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2;
  const toX = (mm) => cx + mm * K, toY = (mm) => cy - mm * K;
  const poly = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(toX(x), toY(y)) : ctx.moveTo(toX(x), toY(y)))); ctx.closePath(); ctx.fill(); };
  const hw = PLANE_W / 2, hh = PLANE_H / 2;

  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
  ctx.fillStyle = primary; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = secondary;
  switch (style) {
    case 1: for (let x = -hw; x < hw; x += 1.5) ctx.fillRect(toX(x), 0, 0.75 * K, H); break; // vertical stripes
    case 2: for (let y = -hh; y < hh; y += 1.8) ctx.fillRect(0, toY(y + 0.9), W, 0.9 * K); break; // horizontal stripes
    case 3: for (let x = -hh - hw; x < hw + hh; x += 1.9) poly([[x, -hh], [x + 0.95, -hh], [x + 0.95 + PLANE_H, hh], [x + PLANE_H, hh]]); break; // diagonal stripes
    case 4: { // gradient
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, primary); g.addColorStop(1, secondary);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      break;
    }
    case 5: { // geometric: chevrons and a diamond
      for (let r = 0; r < 3; r++) for (let x = -hw - 1; x < hw + 1; x += 1.8) poly([[x, -1.2 - r * 1.6], [x + 0.9, -0.4 - r * 1.6], [x + 1.8, -1.2 - r * 1.6], [x + 1.8, -2.0 - r * 1.6], [x + 0.9, -1.2 - r * 1.6], [x, -2.0 - r * 1.6]]);
      ctx.fillStyle = accent; ctx.globalAlpha = 0.9;
      poly([[0, 4.7], [1.0, 3.5], [0, 2.3], [-1.0, 3.5]]);
      ctx.globalAlpha = 1;
      break;
    }
    case 6: ctx.fillRect(0, 0, W / 2, H); break; // half and half
    case 7: { // classic retro: broad chest hoop with thin accent lines
      ctx.fillRect(0, toY(2.9), W, 2.5 * K);
      ctx.fillStyle = accent;
      ctx.fillRect(0, toY(3.1), W, 0.2 * K); ctx.fillRect(0, toY(0.2), W, 0.2 * K);
      break;
    }
    case 8: { // modern pro: lightning shards sweeping up to the right
      for (let i = 0; i < 6; i++) {
        const x0 = -hw - 1 + i * 1.9;
        ctx.fillStyle = i % 2 ? accent : secondary; ctx.globalAlpha = i % 2 ? 0.8 : 0.95;
        poly([[x0, -hh], [x0 + 0.9, -hh], [x0 + 3.6, 0.5], [x0 + 2.6, 0.2], [x0 + 4.5, 3.9], [x0 + 1.3, -0.9], [x0 + 2.1, -0.8]]);
      }
      ctx.globalAlpha = 1;
      break;
    }
    default: break; // solid
  }
  ctx.restore();

  // hem trim
  ctx.fillStyle = accent; ctx.globalAlpha = 0.9;
  ctx.fillRect(0, toY(-hh + 0.45), W, 0.45 * K);
  ctx.globalAlpha = 1;

  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const font = (mm) => `800 ${Math.round(mm * K)}px 'Barlow Condensed', 'Oswald', Impact, sans-serif`;
  const outline = inkFor(accent) === '#ffffff' ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.45)';
  const text = (str, x, y, mm) => { ctx.font = font(mm); ctx.lineWidth = Math.max(2, mm * K * 0.07); ctx.strokeStyle = outline; ctx.strokeText(str, x, y); ctx.fillStyle = accent; ctx.fillText(str, x, y); };

  if (side === 'front') {
    // collar: trim around the opening, skin inside
    ctx.fillStyle = accent;
    if (collar === 1) { // round
      ctx.beginPath(); ctx.ellipse(toX(0), toY(hh), 2.1 * K, 2.2 * K, 0, 0, Math.PI); ctx.fill();
      ctx.fillStyle = skin; ctx.beginPath(); ctx.ellipse(toX(0), toY(hh), 1.6 * K, 1.7 * K, 0, 0, Math.PI); ctx.fill();
    } else if (collar === 2) { // polo: small V with two folded flaps
      poly([[-1.6, hh], [1.6, hh], [0, 3.1]]);
      ctx.fillStyle = skin; poly([[-1.0, hh], [1.0, hh], [0, 3.9]]);
      ctx.fillStyle = accent; poly([[-2.8, hh], [-1.2, hh], [-1.9, 4.1]]); poly([[2.8, hh], [1.2, hh], [1.9, 4.1]]);
    } else { // V
      poly([[-2.0, hh], [2.0, hh], [0, 3.0]]);
      ctx.fillStyle = skin; poly([[-1.4, hh], [1.4, hh], [0, 3.65]]);
    }
    // team badge, left chest (viewer's left)
    const bs = 2.6 * K;
    if (crest) {
      const s = Math.min(bs / crest.width, bs / crest.height);
      ctx.drawImage(crest, toX(2.5) - (crest.width * s) / 2, toY(2.5) - (crest.height * s) / 2, crest.width * s, crest.height * s);
    } else {
      ctx.fillStyle = accent; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(toX(2.5), toY(2.5), bs * 0.42, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    }
    if (number !== null && number !== undefined) text(String(number), toX(0.4), toY(-2.4), 3.4);
  } else {
    ctx.fillStyle = accent; // back neck trim
    ctx.beginPath(); ctx.ellipse(toX(0), toY(hh), 1.9 * K, 0.9 * K, 0, 0, Math.PI); ctx.fill();
    if (name) {
      let label = name.toUpperCase();
      ctx.font = font(1.15);
      while (ctx.measureText(label).width > W * 0.82 && label.length > 3) label = label.slice(0, -1);
      text(label, cx, toY(4.0), 1.15);
    }
    if (number !== null && number !== undefined) text(String(number), cx, toY(0.2), 5.6);
  }
}

/** The printed face (eyes, brows, mouth, glasses, facial hair, face tattoo) on the head cylinder. 72.7 px per mm. */
function drawFace(canvas, look) {
  const ctx = canvas.getContext('2d');
  const W = 640, H = 480; // virtual size: the canvas is bigger (sharper) and scaled to it
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const cx = W / 2, EY = 212, EX = 116, MY = 374;
  const e = EXPR[look.face] || EXPR[0];
  const hairC = look.hairColor;
  const black = '#16120f';
  const browC = shade(hairC, -0.25);

  // facial hair under the other features
  if (e.beard) {
    ctx.fillStyle = hairC;
    ctx.beginPath(); ctx.moveTo(86, 300); ctx.quadraticCurveTo(110, 470, cx, 478); ctx.quadraticCurveTo(530, 470, 554, 300);
    ctx.quadraticCurveTo(520, 345, 470, 338); ctx.quadraticCurveTo(cx, 322, 170, 338); ctx.quadraticCurveTo(120, 345, 86, 300); ctx.fill();
    ctx.fillStyle = look.skin;
    ctx.beginPath(); ctx.ellipse(cx, MY + 6, 78, 38, 0, 0, Math.PI * 2); ctx.fill();
  }

  // eyes
  [-1, 1].forEach((s) => {
    const x = cx + s * EX;
    const happy = e.eyes === 'happy' || (e.eyes === 'wink' && s === 1);
    if (happy) {
      ctx.strokeStyle = black; ctx.lineWidth = 11;
      ctx.beginPath(); ctx.moveTo(x - 30, EY + 12); ctx.quadraticCurveTo(x, EY - 34, x + 30, EY + 12); ctx.stroke();
      return;
    }
    const scale = e.eyes === 'wide' ? 1.25 : 1;
    const rx = 25 * scale, ry = 31 * scale;
    ctx.fillStyle = '#0b0908';
    ctx.beginPath(); ctx.ellipse(x, EY, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = look.eyeColor; // coloured iris ring (barely visible on dark eyes)
    ctx.beginPath(); ctx.ellipse(x + s * -1, EY + 2, 17 * scale, 22 * scale, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b0908';
    ctx.beginPath(); ctx.ellipse(x + s * -1, EY + 2, 11 * scale, 15 * scale, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(x - 7, EY - 9, 7, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 8, EY + 10, 3.2, 0, Math.PI * 2); ctx.fill();
    if (e.lid) { // heavy upper lid (determined / angry): skin-coloured wedge over the top of the eye
      ctx.fillStyle = look.skin;
      const inner = -s; // towards the nose
      ctx.beginPath();
      ctx.moveTo(x - rx - 6, EY - ry - 8); ctx.lineTo(x + rx + 6, EY - ry - 8);
      ctx.lineTo(x + rx + 6, EY - ry * e.lid + (inner === 1 ? -6 : 8)); ctx.lineTo(x - rx - 6, EY - ry * e.lid + (inner === 1 ? 8 : -6));
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = black; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x - rx - 2, EY - ry * e.lid + (inner === 1 ? 8 : -6)); ctx.lineTo(x + rx + 2, EY - ry * e.lid + (inner === 1 ? -6 : 8)); ctx.stroke();
    }
  });

  // brows (inner end lower = angry, higher = sad)
  [-1, 1].forEach((s) => {
    const x = cx + s * EX;
    const lift = (e.browLift || 0) + (s === -1 ? (e.browL || 0) : (e.browR || 0));
    const y = 112 - lift;
    const tilt = (e.browTilt || 0) * 46; // + = inner end lower (angry), - = inner end higher (sad)
    const inner = -s;
    ctx.strokeStyle = browC; ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(x - inner * 34, y - tilt * 0.5 * (inner === 1 ? -1 : 1) * 0); ctx.lineTo(x + inner * 34, y); ctx.stroke();
    // redraw with proper slant: inner end moves by tilt
    ctx.clearRect(0, 0, 0, 0);
  });
  [-1, 1].forEach((s) => {
    const x = cx + s * EX;
    const lift = (e.browLift || 0) + (s === -1 ? (e.browL || 0) : (e.browR || 0));
    const y = 112 - lift;
    const tilt = (e.browTilt || 0) * 46;
    const innerX = x - s * 34, outerX = x + s * 34; // inner end is the one towards the middle
    ctx.strokeStyle = browC; ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(innerX, y + tilt); ctx.quadraticCurveTo(x, y - 8 + tilt * 0.3, outerX, y - tilt * 0.25); ctx.stroke();
  });

  // cheeks
  if (e.blush) {
    ctx.fillStyle = 'rgba(235,90,100,.38)';
    [-1, 1].forEach((s) => { ctx.beginPath(); ctx.ellipse(cx + s * 215, 305, 46, 28, 0, 0, Math.PI * 2); ctx.fill(); });
  }

  // mouth
  ctx.strokeStyle = black; ctx.lineWidth = 10;
  const m = e.mouth;
  if (m === 'smile') { ctx.beginPath(); ctx.moveTo(cx - 74, MY - 6); ctx.quadraticCurveTo(cx, MY + 62, cx + 74, MY - 6); ctx.stroke(); }
  else if (m === 'frown') { ctx.beginPath(); ctx.moveTo(cx - 64, MY + 24); ctx.quadraticCurveTo(cx, MY - 34, cx + 64, MY + 24); ctx.stroke(); }
  else if (m === 'flat') { ctx.beginPath(); ctx.moveTo(cx - 54, MY + 8); ctx.lineTo(cx + 54, MY + 8); ctx.stroke(); }
  else if (m === 'smirk') { ctx.beginPath(); ctx.moveTo(cx - 62, MY + 14); ctx.quadraticCurveTo(cx + 8, MY + 36, cx + 78, MY - 22); ctx.stroke(); }
  else if (m === 'grit') { // determined: tight lips with the teeth showing
    ctx.fillStyle = '#ffffff'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx - 64, MY - 14, 128, 36, 10) : ctx.rect(cx - 64, MY - 14, 128, 36); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 4; ctx.beginPath(); [-32, 0, 32].forEach((dx) => { ctx.moveTo(cx + dx, MY - 14); ctx.lineTo(cx + dx, MY + 22); }); ctx.stroke();
  } else if (m === 'open' || m === 'shout') {
    const w = m === 'shout' ? 98 : 82, h = m === 'shout' ? 96 : 78;
    ctx.fillStyle = '#7a1e26'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(cx - w, MY - 18); ctx.lineTo(cx + w, MY - 18); ctx.quadraticCurveTo(cx + w * 0.9, MY - 18 + h * 1.15, cx, MY - 18 + h * 1.15); ctx.quadraticCurveTo(cx - w * 0.9, MY - 18 + h * 1.15, cx - w, MY - 18); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.fillRect(cx - w * 0.82, MY - 14, w * 1.64, 22);
    ctx.fillStyle = '#ef7b86'; ctx.beginPath(); ctx.ellipse(cx, MY - 18 + h * 0.95, w * 0.42, h * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  } else if (m === 'o') { ctx.fillStyle = '#5a1a20'; ctx.beginPath(); ctx.ellipse(cx, MY + 6, 28, 38, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  else if (m === 'tiny') { ctx.beginPath(); ctx.moveTo(cx - 36, MY - 2); ctx.quadraticCurveTo(cx, MY + 28, cx + 36, MY - 2); ctx.stroke(); }
  if (e.mustache) {
    ctx.fillStyle = hairC;
    [-1, 1].forEach((s) => { ctx.beginPath(); ctx.moveTo(cx, MY - 38); ctx.quadraticCurveTo(cx + s * 52, MY - 66, cx + s * 98, MY - 22); ctx.quadraticCurveTo(cx + s * 54, MY - 30, cx, MY - 22); ctx.fill(); });
  }
  if (e.tear) { ctx.fillStyle = '#7fc8ff'; ctx.beginPath(); ctx.moveTo(cx - EX - 8, 262); ctx.quadraticCurveTo(cx - EX - 30, 296, cx - EX - 8, 304); ctx.quadraticCurveTo(cx - EX + 14, 296, cx - EX - 8, 262); ctx.fill(); }

  // glasses (printed)
  if (look.glasses) {
    ctx.strokeStyle = '#16161b'; ctx.lineWidth = 9;
    [-1, 1].forEach((s) => {
      const x = cx + s * EX;
      if (look.glasses === 3) {
        ctx.fillStyle = '#0c0c10';
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - 62, EY - 42, 124, 84, 26) : ctx.rect(x - 62, EY - 42, 124, 84); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.beginPath(); ctx.ellipse(x - 22, EY - 16, 20, 8, -0.4, 0, Math.PI * 2); ctx.fill();
      } else if (look.glasses === 1) {
        ctx.beginPath(); ctx.arc(x, EY, 56, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - 62, EY - 44, 124, 88, 14) : ctx.rect(x - 62, EY - 44, 124, 88); ctx.stroke();
      }
    });
    ctx.beginPath(); ctx.moveTo(cx - EX + 56, EY - 8); ctx.quadraticCurveTo(cx, EY - 30, cx + EX - 56, EY - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - EX - 60, EY - 6); ctx.lineTo(8, EY - 12); ctx.moveTo(cx + EX + 60, EY - 6); ctx.lineTo(W - 8, EY - 12); ctx.stroke();
  }
  if (look.tattoo === 5) { // face tattoo: teardrop + tally marks
    ctx.fillStyle = INK; ctx.strokeStyle = INK; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(cx + EX + 6, 262); ctx.quadraticCurveTo(cx + EX + 26, 292, cx + EX + 6, 300); ctx.quadraticCurveTo(cx + EX - 14, 292, cx + EX + 6, 262); ctx.fill();
    ctx.beginPath(); [0, 1, 2].forEach((i) => { ctx.moveTo(cx + EX + 96, 180 + i * 18); ctx.lineTo(cx + EX + 134, 168 + i * 18); }); ctx.stroke();
  }
}

/** Expressions, index = FACES in character.ts. */
const EXPR = [
  /* 0 Cười (friendly smile) */ { mouth: 'smile', browLift: 4, blush: true },
  /* 1 Nghiêm (serious) */ { mouth: 'flat', browTilt: 0.12, browLift: -6 },
  /* 2 Toe toét (happy) */ { eyes: 'happy', mouth: 'open', browLift: 14, blush: true },
  /* 3 Tự tin (confident) */ { mouth: 'smirk', browLift: 4, browR: 12, lid: 0.8 },
  /* 4 Ngạc nhiên (surprised) */ { eyes: 'wide', mouth: 'o', browLift: 30 },
  /* 5 Ria */ { mouth: 'smile', browLift: 2, mustache: true },
  /* 6 Nhếch mép */ { mouth: 'smirk', browL: 12, browLift: 0 },
  /* 7 Buồn */ { mouth: 'frown', browTilt: -0.6, browLift: 6, tear: true },
  /* 8 Nháy mắt */ { eyes: 'wink', mouth: 'smile', browR: 8, blush: true },
  /* 9 Râu quai nón */ { mouth: 'smile', browLift: 2, beard: true },
  /* 10 Ngượng */ { mouth: 'tiny', browTilt: -0.35, browLift: 8, blush: true },
  /* 11 Cau có (angry) */ { mouth: 'frown', browTilt: 0.85, browLift: -8, lid: 0.55 },
  /* 12 Quyết tâm (determined) */ { mouth: 'grit', browTilt: 0.5, browLift: -6, lid: 0.7 },
  /* 13 Ăn mừng (celebration) */ { eyes: 'happy', mouth: 'shout', browLift: 22, blush: true },
];

/** Football with the classic pentagon pattern. */
function ballTexture() {
  const W = 768, H = 384;
  const c = newCanvas(W, H);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H);
  const phi = (1 + Math.sqrt(5)) / 2;
  const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
  const V = [];
  [-1, 1].forEach((s1) => [-1, 1].forEach((s2) => { V.push(unit([0, s1, s2 * phi]), unit([s1, s2 * phi, 0]), unit([s2 * phi, 0, s1])); })); // icosahedron vertices = pentagon centres
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  let edge = 9; for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) edge = Math.min(edge, dist(V[i], V[j]));
  const F = []; // face centres = hexagon centres
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) {
    if (Math.abs(dist(V[i], V[j]) - edge) < 1e-3 && Math.abs(dist(V[j], V[k]) - edge) < 1e-3 && Math.abs(dist(V[i], V[k]) - edge) < 1e-3) F.push(unit([V[i][0] + V[j][0] + V[k][0], V[i][1] + V[j][1] + V[k][1], V[i][2] + V[j][2] + V[k][2]]));
  }
  const all = [...V.map((v) => ({ v, pent: true })), ...F.map((v) => ({ v, pent: false }))];
  for (let y = 0; y < H; y++) {
    const lat = ((y + 0.5) / H) * Math.PI, sl = Math.sin(lat), cl = Math.cos(lat);
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W) * Math.PI * 2;
      const d = [-Math.cos(lon) * sl, cl, Math.sin(lon) * sl]; // same mapping as three's SphereGeometry
      let b1 = -2, b2 = -2, pent = false;
      for (let i = 0; i < all.length; i++) {
        const v = all[i].v, dot = d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
        if (dot > b1) { b2 = b1; b1 = dot; pent = all[i].pent; } else if (dot > b2) b2 = dot;
      }
      const seam = Math.max(0, 1 - Math.min(1, (b1 - b2) / 0.03)); // soft dark line where two patches meet
      const base = pent ? 24 : 247;
      const val = base + (46 - base) * seam * (pent ? 0.3 : 1);
      const o = (y * W + x) * 4;
      img.data[o] = val; img.data[o + 1] = val; img.data[o + 2] = pent ? val + 2 : val - (seam ? 0 : 1); img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvasTexture(c);
}

function inkPatternTexture(rx = 2) {
  const c = newCanvas(256, 128);
  const ctx = c.getContext('2d');
  ctx.strokeStyle = INK; ctx.lineWidth = 8; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (let row = 0; row < 3; row++) {
    ctx.beginPath();
    for (let x = 0; x <= 256; x += 32) ctx.lineTo(x, 22 + row * 42 + (x / 32 % 2 ? 16 : -16));
    ctx.stroke();
  }
  const t = canvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(rx, 1);
  return t;
}


/* ---------- the figure ---------- */

const LEG_X = 2.2, HIP_Y = 14.2, TORSO_Y = 20.9, SHOULDER_Y = 26.2, HEAD_Y = 32.0, HEAD_H = 8.4;
const ARM_X = 5.95;

/** Number printed on the front of the shorts. */
function drawShortsNumber(canvas, number, color) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (number === null || number === undefined) return;
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(canvas.height * 0.78)}px 'Barlow Condensed', 'Oswald', Impact, sans-serif`;
  ctx.fillText(String(number), canvas.width / 2, canvas.height / 2 + 4);
}

/**
 * Builds the whole figure once. Returns an object with in-place setters and a per-frame update.
 * `configure({ look, color, crest, number, name })` applies everything; only what changed is redone.
 */
function createFootballCharacter() {
  const disposables = [];
  const own = (x) => { disposables.push(x); return x; };

  // shared materials: recolouring one recolours every part that uses it
  const skin = own(plastic('#e0ac69'));
  const jersey = own(plastic('#1c3f8f'));
  const shorts = own(plastic('#10244f'));
  const sock = own(plastic('#ffffff'));
  const trim = own(plastic('#ffffff')); // accent colour: cuffs, shorts stripe
  const second = own(plastic('#ffffff')); // secondary colour: second stripes and boot details
  const stripeA = own(plastic('#1c3f8f')); // primary colour: sock stripes
  const boot = own(plastic('#16181d', { roughness: 0.3 }));
  const bootSole = own(plastic('#f2f2f2'));
  const lace = own(plastic('#f4f4f4', { roughness: 0.5, clearcoat: 0.1 }));
  const stud = own(plastic('#d8d8d8', { roughness: 0.4 }));
  const tatInk = own(plastic(INK, { roughness: 0.5 }));
  const wrist = own(plastic('#ffffff', { roughness: 0.6, clearcoat: 0.2 }));
  const glove = own(plastic('#b6ff3b', { roughness: 0.45 }));
  const gloveCuff = own(plastic('#16181d', { roughness: 0.5 }));
  const bandY = own(plastic('#f5c542', { roughness: 0.5 }));
  const bandK = own(plastic('#16181d', { roughness: 0.5 }));

  const root = group('FootballCharacter');
  const body = group('Body');
  root.add(body);

  /* hip + legs */
  body.add(mesh(rbox(9.7, 3.2, 4.8, 0.75), shorts, 0, HIP_Y - 1.4, 0, 'Hip'));
  const shortsNumCanvas = newCanvas(128, 128);
  const shortsNumTex = own(canvasTexture(shortsNumCanvas));
  const legs = [-1, 1].map((s) => {
    const side = s === -1 ? 'Left' : 'Right';
    const leg = group(`${side}Leg`, s * LEG_X, HIP_Y, 0);
    leg.add(mesh(rbox(4.3, 5.8, 4.6, 0.75), shorts, 0, -2.5, 0, `${side}Shorts`));
    leg.add(mesh(rbox(0.35, 5.2, 0.8, 0.15), trim, s * 2.2, -2.5, 0.2)); // side stripe
    if (s === 1) {
      const num = mesh(own(new THREE.PlaneGeometry(2.8, 2.8)), own(matteDecal(shortsNumTex)), 0, -2.4, 2.34, 'ShortsNumber');
      num.userData.noShadow = true;
      leg.add(num);
    }
    leg.add(mesh(rbox(3.8, 1.5, 4.2, 0.45), skin, 0, -6.1, 0, `${side}Knee`));
    leg.add(mesh(rbox(4.1, 6.3, 4.5, 0.6), sock, 0, -9.35, 0, `${side}Sock`));
    [[-6.9, stripeA], [-8.0, second]].forEach(([y, m]) => leg.add(mesh(rbox(4.18, 0.75, 4.58, 0.22), m, 0, y, 0))); // sock stripes in the team colours
    // football boot: rounded upper built from smooth ellipsoids, separate sole, laces, collar, side stripes, studs
    const bootG = group(`${side}FootballBoot`, 0, -12.0, 0);
    const el = (mat, rx, ry, rz, x, y, z) => { const m = mesh(sphG(1, 32, 22), mat, x, y, z); m.scale.set(rx, ry, rz); bootG.add(m); return m; };
    el(boot, 2.2, 1.9, 2.5, 0, 0.1, -0.1); // heel and ankle
    el(boot, 2.15, 1.3, 3.0, 0, -0.5, 2.0); // vamp
    el(boot, 2.0, 1.1, 1.7, 0, -0.8, 3.9); // toe box with a natural curve
    bootG.add(mesh(rbox(4.7, 0.9, 8.4, 0.45), bootSole, 0, -1.2, 1.55)); // sole
    const collar = mesh(cached('bootCollar', () => new THREE.TorusGeometry(1.95, 0.38, 12, 32)), second, 0, 1.55, -0.1);
    collar.rotation.x = Math.PI / 2; collar.scale.set(1.05, 1.15, 1);
    bootG.add(collar);
    bootG.add(mesh(rbox(2.6, 0.5, 1.7, 0.2), boot, 0, 1.15, 0.7)); // tongue
    [-0.4, 0.55, 1.5, 2.45].forEach((z, i) => { const l = mesh(rbox(2.8, 0.34, 0.42, 0.14), lace, 0, 0.95 - i * 0.32, z + 0.5); l.rotation.x = -0.25; bootG.add(l); }); // laces
    [-0.55, 0, 0.55].forEach((k) => bootG.add(mesh(rbox(0.16, 1.1, 0.34, 0.07), second, s * 2.28, 0.1, 0.9 + k * 1.0))); // three side stripes
    [[-1.3, -0.5], [1.3, -0.5], [-1.3, 1.9], [1.3, 1.9], [-1.1, 4.1], [1.1, 4.1]].forEach(([x, z]) => bootG.add(mesh(cylG(0.4, 0.46, 0.55, 14), stud, x, -1.92, z))); // studs
    leg.add(bootG);
    body.add(leg);
    return { leg, bootG };
  });

  /* upper body (leans as one) */
  const upper = group('Upper', 0, HIP_Y + 0.4, 0);
  body.add(upper);
  const torso = group('Torso', 0, TORSO_Y - (HIP_Y + 0.4), 0);
  upper.add(torso);
  torso.add(mesh(torsoGeo(), jersey, 0, 0, 0, 'Jersey'));
  const frontCanvas = newCanvas(600, 804), backCanvas = newCanvas(600, 804);
  const frontTex = own(canvasTexture(frontCanvas)), backTex = own(canvasTexture(backCanvas));
  const decalGeo = own(new THREE.PlaneGeometry(PLANE_W, PLANE_H));
  const frontDecal = mesh(decalGeo, own(matteDecal(frontTex)), 0, 0, 2.325, 'TeamLogo');
  frontDecal.userData.noShadow = true;
  const backDecal = mesh(decalGeo, own(matteDecal(backTex)), 0, 0, -2.325, 'PlayerName');
  backDecal.rotation.y = Math.PI;
  backDecal.userData.noShadow = true;
  torso.add(frontDecal, backDecal);

  upper.add(mesh(cylG(1.6, 1.8, 1.7, 28), skin, 0, SHOULDER_Y + 1.9 - (HIP_Y + 0.4), 0, 'Neck'));

  // head: rounded cylinder; the printed face hugs its surface
  const head = group('Head', 0, HEAD_Y - (HIP_Y + 0.4), 0);
  upper.add(head);
  head.add(mesh(headGeo(), skin, 0, 0, 0, 'HeadShell'));
  const headStud = mesh(cylG(1.8, 1.8, 1.7, 32), skin, 0, HEAD_H / 2 + 0.8, 0, 'HeadStud');
  head.add(headStud);
  const faceCanvas = newCanvas(1024, 768);
  const faceTex = own(canvasTexture(faceCanvas));
  const faceMat = own(new THREE.MeshStandardMaterial({ map: faceTex, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }));
  const face = mesh(own(faceGeo()), faceMat, 0, 0, 0, 'Face');
  face.userData.noShadow = true;
  head.add(face);
  let hairHolder = group('HairSlot');
  head.add(hairHolder);

  /* arms: rounded shoulder, sleeve with trim, forearm, C-shaped hand */
  const arms = [-1, 1].map((s) => {
    const side = s === -1 ? 'Left' : 'Right';
    const arm = group(`${side}Arm`, s * ARM_X, SHOULDER_Y - (HIP_Y + 0.4), 0);
    arm.add(mesh(sphG(2.3, 28, 20), jersey, 0, 0.0, 0)); // rounded shoulder joint
    arm.add(mesh(cylG(2.15, 2.3, 4.1, 32), jersey, 0, -2.05, 0, `${side}Sleeve`));
    const cuff = mesh(cylG(2.33, 2.33, 0.75, 32), trim, 0, -3.85, 0);
    const cuff2 = mesh(cylG(2.29, 2.29, 0.45, 32), second, 0, -2.9, 0);
    arm.add(cuff, cuff2);
    arm.add(mesh(cylG(1.5, 1.5, 6.4, 28), skin, 0, -7.1, 0, `${side}Forearm`));
    const hand = group(`${side}Hand`, 0, -12.0, 0);
    const arc = Math.PI * 1.55;
    const clawTurn = -Math.PI / 2 + -s * 0.55 - (Math.PI + arc / 2); // opening faces down and towards the body
    const claw = mesh(cached('claw', () => new THREE.TorusGeometry(1.65, 0.9, 18, 36, arc)), skin);
    claw.rotation.set(0, 0, clawTurn);
    hand.add(claw);
    hand.add(mesh(cylG(1.2, 1.2, 1.3, 22), skin, 0, 2.15, 0)); // wrist peg
    arm.add(hand);
    // accessories (toggled, never rebuilt)
    const wristband = mesh(cylG(1.68, 1.68, 1.1, 28), wrist, 0, -9.3, 0);
    arm.add(wristband);
    const gloveG = group('Glove', 0, -12.0, 0);
    const gloveClaw = mesh(cached('claw', () => new THREE.TorusGeometry(1.65, 0.9, 18, 36, arc)), glove);
    gloveClaw.rotation.set(0, 0, clawTurn);
    gloveClaw.scale.set(1.14, 1.14, 1.2);
    gloveG.add(gloveClaw, mesh(cylG(1.8, 1.8, 1.7, 24), gloveCuff, 0, 2.35, 0), mesh(cylG(1.3, 1.3, 1.2, 22), glove, 0, 1.6, 0));
    arm.add(gloveG);
    let armband = null;
    if (s === 1) { // captain's armband on the wearer's left arm (viewer's right)
      armband = group('CaptainArmband', 0, -1.4, 0);
      armband.add(mesh(cylG(2.38, 2.38, 1.6, 32), bandY), mesh(cylG(2.41, 2.41, 0.32, 32), bandK, 0, 0.45, 0), mesh(cylG(2.41, 2.41, 0.32, 32), bandK, 0, -0.45, 0));
      arm.add(armband);
    }
    // tattoos
    const bands = group('TattooBands');
    [-5.3, -7.0, -8.7].forEach((y) => { const r = mesh(cached('band', () => new THREE.TorusGeometry(1.55, 0.17, 8, 32)), tatInk, 0, y, 0); r.rotation.x = Math.PI / 2; bands.add(r); });
    arm.add(bands);
    const wrapTex = own(inkPatternTexture(3));
    const sleeveTat = mesh(own(new THREE.CylinderGeometry(1.53, 1.53, 5.6, 32, 1, true)), own(new THREE.MeshStandardMaterial({ map: wrapTex, transparent: true, roughness: 0.6 })), 0, -6.8, 0);
    arm.add(sleeveTat);
    upper.add(arm);
    return { arm, bands, sleeveTat, cuff, cuff2, wristband, gloveG, armband };
  });

  const legTatTex = own(inkPatternTexture(3));
  const legTattoos = legs.map(({ leg }) => {
    const w = mesh(own(new THREE.CylinderGeometry(2.0, 2.0, 1.4, 28, 1, true)), own(new THREE.MeshStandardMaterial({ map: legTatTex, transparent: true, roughness: 0.6 })), 0, -6.1, 0);
    leg.add(w);
    return w;
  });
  const neckTat = mesh(own(new THREE.CylinderGeometry(1.84, 1.84, 0.8, 24, 1, true)), own(new THREE.MeshStandardMaterial({ map: own(inkPatternTexture(2)), transparent: true, roughness: 0.6 })), 0, SHOULDER_Y + 1.8 - (HIP_Y + 0.4), 0);
  upper.add(neckTat);

  /* winner's cup: stands on the ground beside the figure (shown only when asked) */
  const gold = own(new THREE.MeshPhysicalMaterial({ color: '#f5c542', roughness: 0.24, metalness: 0.85, clearcoat: 0.5, clearcoatRoughness: 0.2 }));
  const cupGeo = own(new THREE.LatheGeometry([[0, 0], [3.4, 0], [3.4, 1.4], [1.1, 2.0], [0.9, 5.6], [1.7, 6.4], [3.6, 7.8], [4.4, 13.0], [3.9, 14.0], [0, 14.0]].map(([r, y]) => new THREE.Vector2(r, y)), 40));
  const trophy = group('Trophy', 11.5, 0, 1.5);
  trophy.add(mesh(cupGeo, gold, 0, 0, 0));
  [-1, 1].forEach((k) => {
    const handle = mesh(own(new THREE.TorusGeometry(2.1, 0.45, 10, 24, Math.PI)), gold, k * 4.6, 10.2, 0);
    handle.rotation.set(0, 0, k > 0 ? -Math.PI / 2 : Math.PI / 2);
    trophy.add(handle);
  });
  trophy.visible = false;
  root.add(trophy);

  /* football */
  const ballTex = own(ballTexture());
  const ball = mesh(own(new THREE.SphereGeometry(3.3, 48, 32)), own(new THREE.MeshPhysicalMaterial({ map: ballTex, roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.28 })), 0, 3.3, 9.6, 'Football');
  root.add(ball);

  root.scale.setScalar(S);
  root.traverse((o) => { if (o.isMesh && !o.userData.noShadow) { o.castShadow = true; o.receiveShadow = true; } });

  /* ---------- state + in-place setters ---------- */
  const state = { look: null, hairKey: '', hairMats: [], faceKey: '', decalKey: '', pose: 'ballControl' };

  function setHair(style, color) {
    const key = `${style}|${color}`;
    if (key === state.hairKey) return;
    state.hairKey = key;
    head.remove(hairHolder);
    state.hairMats.forEach((m) => m.dispose());
    // hair geometries are shared and cached per style: only the materials are released
    const built = buildHair(style, color);
    state.hairMats = built.materials;
    hairHolder = built.group;
    head.add(hairHolder);
    headStud.visible = built.showStud;
  }

  function setFace(look) {
    const key = [look.face, look.hairColor, look.eyeColor, look.glasses, look.tattoo, look.skin].join('|');
    if (key === state.faceKey) return;
    state.faceKey = key;
    drawFace(faceCanvas, look);
    faceTex.needsUpdate = true;
  }

  function setTattoos(t) {
    arms.forEach(({ bands, sleeveTat }) => { bands.visible = t === 1; sleeveTat.visible = t === 2; });
    legTattoos.forEach((w) => { w.visible = t === 3; });
    neckTat.visible = t === 4;
  }

  /** Colours and prints of the kit; anything the look leaves empty is derived from the club colour. */
  function setKit(look, color, crest, number, name) {
    const primary = look.primary || color;
    const n0 = parseInt(primary.slice(1), 16);
    const lum = (0.2126 * ((n0 >> 16) & 255) + 0.7152 * ((n0 >> 8) & 255) + 0.0722 * (n0 & 255)) / 255;
    const secondary = look.secondary || (lum > 0.55 ? shade(primary, -0.3) : shade(primary, 0.34));
    const accent = look.accent || inkFor(primary);
    const kit = {
      style: look.jersey === undefined ? 8 : look.jersey, collar: look.collar || 0, sleeve: look.sleeve === undefined ? 1 : look.sleeve,
      primary, secondary, accent,
      shorts: look.shorts || shade(primary, -0.4), socks: look.socks || '#ffffff', boots: look.boots || '#16181d',
    };
    jersey.color.set(kit.primary);
    shorts.color.set(kit.shorts);
    sock.color.set(kit.socks);
    trim.color.set(kit.accent);
    stripeA.color.set(kit.primary);
    second.color.set(kit.secondary);
    boot.color.set(kit.boots);
    arms.forEach(({ cuff, cuff2 }) => { cuff.visible = kit.sleeve >= 1; cuff2.visible = kit.sleeve === 2; });
    const key = [kit.style, kit.collar, kit.primary, kit.secondary, kit.accent, number, name, crest ? crest.src : '', look.skin].join('|');
    if (key !== state.decalKey) {
      state.decalKey = key;
      const o = { ...kit, skin: look.skin, crest, number, name };
      drawJersey(frontCanvas, 'front', o);
      drawJersey(backCanvas, 'back', o);
      drawShortsNumber(shortsNumCanvas, number, kit.accent === kit.shorts ? '#ffffff' : kit.accent);
      frontTex.needsUpdate = true; backTex.needsUpdate = true; shortsNumTex.needsUpdate = true;
    }
  }

  function setAccessories(look) {
    const gl = look.gloves || 0;
    if (look.wristband) wrist.color.set(look.wristband);
    glove.color.set(gl === 2 ? '#f4f4f4' : '#b6ff3b');
    bandY.color.set(['#f5c542', '#f5c542', '#da291c', '#2f7fd1'][look.armband || 0]);
    arms.forEach(({ wristband, gloveG, armband }) => {
      wristband.visible = Boolean(look.wristband);
      gloveG.visible = gl > 0;
      if (armband) armband.visible = Boolean(look.armband);
    });
  }

  /** Applies a whole configuration (look + kit); cheap when little changed. */
  function configure({ look, color, crest, number, name }) {
    state.look = look;
    skin.color.set(look.skin);
    setHair(look.hair, look.hairColor);
    setFace(look);
    setTattoos(look.tattoo);
    setKit(look, color, crest, number, name);
    setAccessories(look);
  }

  function setBallVisible(v) { ball.visible = v; }

  /* ---------- poses ---------- */
  const P = (o) => ({ aL: 0, aR: 0, aLz: 0.1, aRz: 0.1, lL: 0, lR: 0, lLz: 0.02, lRz: 0.02, lean: 0, bob: 0, headX: 0, headY: 0, bootL: 0, bootR: 0, twist: 0, ball: [0, 3.3, 9.6], ballS: 1, ...o });
  const POSES = {
    idle: (t) => { const s = Math.sin(t * 1.8); return P({ aL: 0.05 * s, aR: -0.05 * s, bob: 0.12 * s, headY: 0.06 * Math.sin(t * 0.9) }); },
    ready: (t) => { const s = Math.sin(t * 2.2); return P({ lean: 0.16, aL: -0.95, aR: -0.95, aLz: 0.22, aRz: 0.22, lL: -0.1, lR: 0.1, lLz: 0.16, lRz: 0.16, bob: -0.5 + 0.12 * s, headX: -0.1, ball: [0, 3.3, 10.0] }); },
    // one foot on the ball, left hand on the hip, right arm relaxed
    ballControl: (t) => { const s = Math.sin(t * 2.0); return P({ lean: -0.04, aL: 0.42, aR: 0.25, aLz: 0.78, aRz: 0.32, lR: -1.0 + 0.04 * s, bootR: 0.55, lLz: 0.04, bob: 0.06 * s, headX: 0.1, headY: -0.12, ball: [0.1 * s, 3.3, 11.3] }); },
    dribble: (t) => { const w = 5.2, s = Math.sin(w * t); return P({ lean: 0.1, aL: -0.5 * s, aR: 0.5 * s, lL: 0.55 * s, lR: -0.55 * s, bob: Math.abs(s) * 0.5, headX: 0.15, ball: [0, 3.3 + Math.abs(Math.sin(w * t)) * 0.5, 10.5 + Math.sin(w * t * 2) * 1.4] }); },
    shoot: (t) => {
      const T = 2.6, u = (t % T) / T;
      const ease = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
      const back = ease(0, 0.4, u), strike = ease(0.4, 0.52, u), recover = ease(0.62, 1, u);
      const lR = 0.9 * back - (0.9 + 1.2) * strike + 1.2 * recover;
      const fly = Math.max(0, u - 0.5);
      return P({ lean: 0.04 + 0.14 * strike * (1 - recover), aL: -0.7 * strike * (1 - recover), aR: 0.9 * strike * (1 - recover), aLz: 0.35, aRz: 0.35, lR, bootR: -0.3 * strike, headX: 0.1, ball: [0, 3.3 + Math.max(0, Math.sin(fly * 6.0)) * 7 * (fly > 0 ? 1 : 0), 9.6 + fly * 120], ballS: u < 0.06 ? u / 0.06 : u > 0.9 ? Math.max(0, (1 - u) / 0.1) : 1 });
    },
    celebrate: (t) => { const s = Math.sin(t * 9), j = Math.abs(Math.sin(t * 4.5)); return P({ aL: -2.9 + 0.22 * s, aR: -2.9 - 0.22 * s, aLz: 0.3, aRz: 0.3, lLz: 0.12, lRz: 0.12, bob: j * 3.0, headX: -0.18 }); },
    hips: (t) => { const s = Math.sin(t * 1.6); return P({ aL: 0.5, aR: 0.5, aLz: 0.8, aRz: 0.8, lLz: 0.1, lRz: 0.1, lean: -0.03, bob: 0.1 * s, headX: -0.05 }); },
    crossed: (t) => { const s = Math.sin(t * 1.6); return P({ aL: -1.15, aR: -1.15, aLz: -0.62, aRz: -0.62, lLz: 0.05, lRz: 0.05, bob: 0.08 * s, headX: -0.03 }); },
    run: (t) => { const w = 8, s = Math.sin(w * t); return P({ lean: 0.24, aL: -0.95 * s, aR: 0.95 * s, aLz: 0.25, aRz: 0.25, lL: 0.9 * s, lR: -0.9 * s, bob: Math.abs(s) * 1.3, headX: 0.12, ball: [0, 3.3 + Math.abs(Math.sin(w * t * 0.5)) * 0.8, 14 + Math.sin(w * t) * 2] }); },
    captain: (t) => { const s = Math.sin(t * 1.8); return P({ aL: 0.45, aLz: 0.8, aR: -2.55, aRz: 0.18, lLz: 0.08, lRz: 0.08, lean: -0.08, bob: 0.1 * s, headX: -0.1, headY: -0.1 }); },
    keeper: (t) => { const s = Math.sin(t * 3); return P({ lean: 0.3, aL: -0.55, aR: -0.55, aLz: 0.95, aRz: 0.95, lL: -0.12, lR: 0.12, lLz: 0.3, lRz: 0.3, bob: -1.4 + 0.15 * s, headX: -0.15, ball: [0, 3.3, 13] }); },
  };
  let cur = null;
  const lerp = (a, b, k) => a + (b - a) * k;
  let clock = 0;

  function setPose(name) { if (POSES[name]) state.pose = name; }
  function setTrophyVisible(v) { trophy.visible = v; }

  function apply(p) {
    arms[0].arm.rotation.set(p.aL, 0, -p.aLz); arms[1].arm.rotation.set(p.aR, 0, p.aRz);
    legs[0].leg.rotation.set(p.lL, 0, -p.lLz); legs[1].leg.rotation.set(p.lR, 0, p.lRz);
    legs[0].bootG.rotation.set(p.bootL, 0, 0); legs[1].bootG.rotation.set(p.bootR, 0, 0);
    upper.rotation.set(p.lean, p.twist, 0);
    head.rotation.set(p.headX, p.headY, 0);
    body.position.y = p.bob;
    ball.position.set(p.ball[0], p.ball[1], p.ball[2]);
    ball.scale.setScalar(p.ballS);
    ball.rotation.x = -p.ball[2] * 0.12;
  }

  /** dt seconds; `snap` jumps straight to the pose instead of easing. */
  function tick(dt, snap = false) {
    clock += dt;
    const target = POSES[state.pose](clock);
    if (!cur || snap) cur = { ...target, ball: [...target.ball] };
    else {
      const k = Math.min(1, dt * 9);
      Object.keys(target).forEach((key) => {
        if (key === 'ball') cur.ball = cur.ball.map((v, i) => lerp(v, target.ball[i], state.pose === 'shoot' ? 1 : k));
        else cur[key] = lerp(cur[key], target[key], key === 'ballS' ? 1 : k);
      });
    }
    apply(cur);
  }

  /** Jumps the animation clock (used for pose thumbnails). */
  function seek(t) { clock = t; }

  function dispose() {
    disposables.forEach((d) => d.dispose && d.dispose());
    state.hairMats.forEach((m) => m.dispose());
  }

  return { group: root, configure, setBallVisible, setTrophyVisible, setPose, tick, seek, dispose, get pose() { return state.pose; } };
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

/** Soft dark spot under the figure (contact shadow). */
function contactShadow() {
  const c = newCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,.6)'); g.addColorStop(0.55, 'rgba(0,0,0,.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(0, 0.004, 0.08);
  return { mesh: m, dispose: () => { t.dispose(); m.geometry.dispose(); m.material.dispose(); } };
}

function makeScene(env) {
  const scene = new THREE.Scene();
  scene.environment = env;
  scene.environmentIntensity = 0.6;
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));
  const key = new THREE.DirectionalLight(0xfff1de, 2.3);
  key.position.set(1.6, 3.8, 3.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -1.3; key.shadow.camera.right = 1.3; key.shadow.camera.top = 2.2; key.shadow.camera.bottom = -0.6;
  key.shadow.camera.near = 0.5; key.shadow.camera.far = 9;
  key.shadow.bias = -0.0003; key.shadow.normalBias = 0.01;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xb9ff8a, 1.2); // lime-tinted rim light
  rim.position.set(-2.6, 2.4, -2.8);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffe8d6, 0.5);
  fill.position.set(-2.8, 1.2, 2.8);
  scene.add(fill);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.3 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const spot = contactShadow();
  scene.add(spot.mesh);
  return { scene, ground, spot, dispose: () => { ground.geometry.dispose(); ground.material.dispose(); spot.dispose(); } };
}

/** A small gold crown (the Royal Soccer emblem) for the front of the platform. */
function crownGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-1, 0); s.lineTo(-1.05, 1.1); s.lineTo(-0.5, 0.6); s.lineTo(0, 1.4); s.lineTo(0.5, 0.6); s.lineTo(1.05, 1.1); s.lineTo(1, 0); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 });
  g.center();
  return g;
}

/** Display platform: 'led' (dark disc with a gold rim and glowing lime rings), 'grass' (mini pitch), 'plain' (dark metal). Returns { group, dispose }. */
function buildPlatform(kind) {
  const g = new THREE.Group();
  const own = [];
  const mat = (m) => { own.push(m); return m; };
  const geo = (x) => { own.push(x); return x; };
  const R = 0.95;
  // body: chamfered dark-metal cylinder
  const profile = [[0, -0.16], [R * 1.03, -0.16], [R * 1.08, -0.12], [R * 1.08, -0.03], [R * 1.03, 0], [0, 0]].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.Mesh(geo(new THREE.LatheGeometry(profile, 96)), mat(new THREE.MeshPhysicalMaterial({ color: kind === 'grass' ? '#3a2a1c' : '#0b1912', roughness: 0.3, metalness: 0.6, clearcoat: 0.7 })));
  body.receiveShadow = true;
  g.add(body);
  let topMat;
  if (kind === 'grass') {
    const c = newCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2f9a45'; ctx.fillRect(0, 0, 256, 256);
    const r = rng(4);
    for (let i = 0; i < 1800; i++) { ctx.fillStyle = r() > 0.5 ? '#3fb457' : '#237a36'; ctx.fillRect(r() * 256, r() * 256, 2, 5); }
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(128, 128, 50, 0, Math.PI * 2); ctx.stroke();
    const t = canvasTexture(c);
    own.push(t);
    topMat = mat(new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }));
  } else {
    topMat = mat(new THREE.MeshPhysicalMaterial({ color: kind === 'plain' ? '#26332c' : '#0f2018', roughness: 0.28, metalness: 0.4, clearcoat: 0.7 }));
  }
  const top = new THREE.Mesh(geo(new THREE.CylinderGeometry(R * 0.97, R * 0.97, 0.01, 96)), topMat);
  top.position.y = 0.003;
  top.receiveShadow = true;
  g.add(top);
  const gold = mat(new THREE.MeshStandardMaterial({ color: '#d9b24c', roughness: 0.28, metalness: 0.9 }));
  const rim = new THREE.Mesh(geo(new THREE.TorusGeometry(R * 1.02, 0.014, 10, 120)), gold);
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.004;
  g.add(rim);
  if (kind === 'led') {
    const glow = mat(new THREE.MeshStandardMaterial({ color: '#b6ff3b', emissive: '#b6ff3b', emissiveIntensity: 2.6, roughness: 0.4 }));
    const ring = new THREE.Mesh(geo(new THREE.TorusGeometry(R * 0.9, 0.011, 10, 120)), glow);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.008;
    const band = new THREE.Mesh(geo(new THREE.CylinderGeometry(R * 1.085, R * 1.085, 0.03, 120, 1, true)), glow);
    band.position.y = -0.075;
    g.add(ring, band);
  }
  const crown = new THREE.Mesh(geo(crownGeometry()), gold);
  crown.scale.setScalar(0.07);
  crown.position.set(0, -0.075, R * 1.09);
  g.add(crown);
  return { group: g, dispose: () => own.forEach((d) => d.dispose && d.dispose()) };
}

/** Camera distance that frames the whole figure (hair to boots, arms and ball) in about 82% of the height. */
function fitDistance(aspect) {
  const t = Math.tan((23 * Math.PI) / 360) * 2; // visible height per unit distance
  const byHeight = 1.95 / 0.82 / t;
  const byWidth = 1.3 / 0.92 / (t * aspect);
  return Math.max(byHeight, byWidth);
}
const AIM_Y = 0.93, CAM_PITCH = 0.1;
function makeCamera(aspect, dist = fitDistance(aspect)) {
  const cam = new THREE.PerspectiveCamera(23, aspect, 0.1, 50);
  cam.position.set(0, AIM_Y + Math.sin(CAM_PITCH) * dist, Math.cos(CAM_PITCH) * dist);
  cam.lookAt(0, AIM_Y, 0);
  return cam;
}

/* ---------- player = character + loading of the crest ---------- */

/**
 * Creates the figure and applies the options. `update(opts)` re-applies only what changed (no rebuild).
 * opts: { look, color, crestSrc, number, name }
 */
async function createPlayer(opts) {
  const character = createFootballCharacter();
  async function update(next) {
    const crest = await loadImage(next.crestSrc);
    character.configure({ look: next.look, color: next.color, crest, number: next.number, name: next.name });
  }
  await update(opts);
  return { group: character.group, character, update, setPose: character.setPose, tick: character.tick, dispose: character.dispose };
}

/* ---------- still images: card pictures and option thumbnails ---------- */

// One persistent WebGL context + one figure, re-configured in place for every picture: no scene is rebuilt per image.
let studio = null;
function getStudio() {
  if (!studio) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    setupRenderer(renderer);
    const env = envFor(renderer);
    const sc = makeScene(env);
    const character = createFootballCharacter();
    sc.scene.add(character.group);
    studio = { renderer, env, sc, character };
  }
  return studio;
}

const FOCUS = {
  head: { pos: [0, 1.55, 2.1], look: [0, 1.5, 0] },
  torso: { pos: [0, 1.0, 2.45], look: [0, 0.96, 0] },
  legs: { pos: [0, 0.6, 1.9], look: [0, 0.54, 0] },
  socks: { pos: [0, 0.3, 1.7], look: [0, 0.24, 0] },
  boots: { pos: [0, 0.22, 1.6], look: [0, 0.12, 0] },
};

/**
 * PNG data URL of the player (transparent background) in a static pose.
 * platform: '' (none) | 'led' | 'grass' | 'plain' puts the figure on the same base as the 3D viewer.
 * focus: undefined = whole figure, or 'head' | 'torso' | 'legs' | 'socks' | 'boots'. time = seconds into the pose animation.
 */
export async function renderStill(opts, { width = 300, height = 520, yaw = 0.35, pose = 'idle', focus, ball = true, time = 0, platform = '', dist = 0, trophy = false, shadow = true } = {}) {
  const st = getStudio();
  const crest = await loadImage(opts.crestSrc);
  // everything below is synchronous up to the render, so concurrent pictures can never mix their settings
  if ((st.platformKind || '') !== platform) {
    if (st.platform) { st.sc.scene.remove(st.platform.group); st.platform.dispose(); st.platform = null; }
    if (platform) { st.platform = buildPlatform(platform); st.sc.scene.add(st.platform.group); }
    st.platformKind = platform;
  }
  st.sc.ground.visible = shadow;
  st.sc.spot.mesh.visible = shadow;
  st.character.configure({ look: opts.look, color: opts.color, crest, number: opts.number, name: opts.name });
  st.character.setBallVisible(ball);
  st.character.setTrophyVisible(trophy);
  st.character.setPose(pose);
  st.character.seek(time);
  st.character.tick(0.016, true);
  st.character.group.rotation.y = yaw;
  st.renderer.setSize(width, height, false);
  const cam = makeCamera(width / height, dist || (platform ? 6.3 : 5.4));
  const f = FOCUS[focus];
  if (f) { cam.position.set(...f.pos); cam.lookAt(...f.look); }
  st.renderer.render(st.sc.scene, cam);
  return st.renderer.domElement.toDataURL('image/png');
}
export const snapshot = renderStill;

/* ---------- interactive viewer ---------- */

const VIEW_YAW = { front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 };

/**
 * Renders the player into `canvas` (transparent: the page paints the background behind it).
 * Drag (or one finger) to turn it, wheel or pinch to zoom; the camera re-fits the figure when the canvas is resized.
 * @returns {Promise<{update: (opts: object) => Promise<void>, setPose: (name: string) => void, setView: (v: string) => void,
 *   reset: () => void, zoom: (f: number) => void, setSpin: (on: boolean) => void, turn: (delta: number) => void, setPlatform: (kind: string) => void,
 *   setPaused: (on: boolean) => void, capture: () => string, setYaw: (y: number) => void, isSpinning: () => boolean, dispose: () => void}>}
 */
export async function createViewer(canvas, opts, { pose = 'ballControl', spin = false, reducedMotion = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  setupRenderer(renderer);
  const env = envFor(renderer);
  const sc = makeScene(env);
  let platform = buildPlatform('led');
  sc.scene.add(platform.group);
  const player = await createPlayer(opts);
  player.setPose(pose);
  player.tick(0.016, true);
  const pivot = new THREE.Group();
  pivot.add(player.group);
  sc.scene.add(pivot);
  const cam = makeCamera(1);
  const DEF_YAW = 0.5;
  let base = 6, dist = base, distTarget = base, zoomed = false;
  let yaw = DEF_YAW, yawTarget = null, pitch = CAM_PITCH;
  let spinning = spin && !reducedMotion, paused = reducedMotion, dragging = false, last = performance.now(), raf = 0, disposed = false;
  let velocity = 0;
  const pointers = new Map();
  let pinch = 0;
  pivot.rotation.y = yaw;

  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const nb = fitDistance(cam.aspect);
    if (!zoomed) { dist = nb; distTarget = nb; }
    base = nb;
  };
  const clampDist = (d) => Math.max(base * 0.3, Math.min(base * 1.5, d));
  const onDown = (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    dragging = true; velocity = 0; yawTarget = null;
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  };
  const onMove = (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (pointers.size === 2) {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) { distTarget = clampDist(distTarget * (pinch / d)); dist = distTarget; zoomed = true; }
      pinch = d;
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    yaw += dx * 0.012; velocity = dx * 0.012;
    pitch = Math.max(-0.2, Math.min(0.5, pitch + dy * 0.004));
  };
  const onUp = (e) => { pointers.delete(e.pointerId); pinch = 0; if (!pointers.size) dragging = false; };
  const onWheel = (e) => { e.preventDefault(); distTarget = clampDist(distTarget + e.deltaY * 0.004 * base * 0.3); zoomed = true; };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(canvas);
  resize();

  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const render = () => {
    dist += (distTarget - dist) * 0.2;
    pivot.rotation.y = yaw;
    const zoom = base - dist; // zooming in drifts the aim up towards the head
    const aim = AIM_Y + zoom * 0.12;
    cam.position.set(0, aim + Math.sin(pitch) * dist, Math.cos(pitch) * dist);
    cam.lookAt(0, aim, 0);
    renderer.render(sc.scene, cam);
  };
  const frame = (now) => {
    if (disposed) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!paused) player.tick(dt);
    if (yawTarget !== null) {
      const d = wrap(yawTarget - yaw);
      yaw += d * Math.min(1, dt * 7);
      if (Math.abs(d) < 0.002) { yaw = yawTarget; yawTarget = null; }
    } else if (!dragging) {
      if (spinning) yaw += dt * 0.9;
      else if (Math.abs(velocity) > 0.0005) { yaw += velocity; velocity *= 0.94; }
    }
    render();
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    update: (next) => player.update(next),
    setPose: (name) => player.setPose(name),
    setView: (v) => { if (v in VIEW_YAW) { spinning = false; yawTarget = VIEW_YAW[v]; } },
    reset: () => { yawTarget = DEF_YAW; distTarget = base; zoomed = false; pitch = CAM_PITCH; },
    zoom: (f) => { distTarget = clampDist(distTarget * f); zoomed = true; },
    setSpin: (on) => { spinning = on && !reducedMotion; },
    setPaused: (on) => { paused = on; },
    turn: (delta) => { spinning = false; yawTarget = (yawTarget === null ? yaw : yawTarget) + delta; },
    setPlatform: (kind) => { sc.scene.remove(platform.group); platform.dispose(); platform = buildPlatform(kind); sc.scene.add(platform.group); },
    /** PNG data URL of the current frame; the canvas is transparent, so the background is up to the caller. */
    capture: () => { render(); return renderer.domElement.toDataURL('image/png'); },
    setYaw: (y) => { yaw = y; yawTarget = null; },
    isSpinning: () => spinning,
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
      platform.dispose();
      sc.dispose();
      env.dispose();
      renderer.dispose();
    },
  };
}

/** Idle-time warm-up: creates the shared WebGL context and compiles the shaders with a tiny render, so the first real picture is quick. */
export async function warmUp() {
  const look = { skin: '#e8b890', hair: 0, hairColor: '#4a3022', face: 0, eyeColor: '#5a3416', glasses: 0, tattoo: 0 };
  await renderStill({ look, color: '#1f6f43', number: 7 }, { width: 32, height: 32, focus: 'head', ball: false });
}
