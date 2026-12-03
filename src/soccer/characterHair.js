/**
 * Sculpted LEGO-style hair for the 3D minifigure (Three.js, no external assets).
 *
 * Every hairstyle is built from the same few layered parts, all hugging the real head profile (rounded cylinder):
 *   - shell:  a thin molded cap that follows the head, with a configurable hairline (front / temples / sides / nape),
 *             sculpted ridges, volume and a fade (dark, short hair near the hairline);
 *   - drape:  hair that hangs below the head (medium and long styles, wavy);
 *   - locks:  curved, tapered strands (CatmullRom/Bezier spines) rooted ON the shell, swept in a chosen direction;
 *   - lumps:  displaced clumps for curls and afros; knots (swirled buns), ropes (dreadlocks), ponytails, fins;
 *   - accessories: headband, parting groove.
 * Parts of one material are merged into one geometry, so a hairstyle costs only a few draw calls.
 *
 * Head space: origin = centre of the head, +y up, +z front. The head is the cylinder of character3d.js.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { shade } from './character';

export const HEAD_R = 4.9, HEAD_HEIGHT = 8.4, HEAD_BEVEL = 1.7;
const HALF = HEAD_HEIGHT / 2;

/** Radius of the rounded head cylinder at height y (0 = centre of the head). */
export const headRadiusAt = (y) => {
  const edge = HALF - HEAD_BEVEL, yy = Math.abs(y);
  return yy <= edge ? HEAD_R : HEAD_R - HEAD_BEVEL + Math.sqrt(Math.max(0, HEAD_BEVEL * HEAD_BEVEL - (yy - edge) * (yy - edge)));
};

/* ---------- the head profile: a polyline (radius, height) from the chin edge up the side and across the top to the crown ---------- */

const PROF = (() => {
  const pts = [];
  const y0 = -HALF + 0.2, NY = 90;
  for (let i = 0; i <= NY; i++) { const y = y0 + ((HALF - y0) * i) / NY; pts.push({ r: headRadiusAt(y), y }); }
  const topR = headRadiusAt(HALF), NT = 30;
  for (let i = 1; i <= NT; i++) pts.push({ r: topR * (1 - i / NT), y: HALF });
  pts[0].s = 0;
  for (let i = 1; i < pts.length; i++) pts[i].s = pts[i - 1].s + Math.hypot(pts[i].r - pts[i - 1].r, pts[i].y - pts[i - 1].y);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const tr = b.r - a.r, ty = b.y - a.y, l = Math.hypot(tr, ty) || 1;
    pts[i].tr = tr / l; pts[i].ty = ty / l; pts[i].nr = ty / l; pts[i].ny = -tr / l;
  }
  return pts;
})();
const S_END = PROF[PROF.length - 1].s;

/** Profile sample at arc length s. */
function profAt(s) {
  const t = Math.min(S_END, Math.max(0, s));
  let lo = 0, hi = PROF.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (PROF[mid].s <= t) lo = mid; else hi = mid; }
  const a = PROF[lo], b = PROF[hi], k = b.s === a.s ? 0 : (t - a.s) / (b.s - a.s);
  const l = (x, y) => x + (y - x) * k;
  return { r: l(a.r, b.r), y: l(a.y, b.y), nr: l(a.nr, b.nr), ny: l(a.ny, b.ny), tr: l(a.tr, b.tr), ty: l(a.ty, b.ty) };
}
/** Arc length at height y on the side wall. */
function sAtY(y) {
  const yy = Math.min(HALF, Math.max(PROF[0].y, y));
  let lo = 0, hi = 90;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (PROF[mid].y <= yy) lo = mid; else hi = mid; }
  const a = PROF[lo], b = PROF[hi], k = b.y === a.y ? 0 : (yy - a.y) / (b.y - a.y);
  return a.s + (b.s - a.s) * k;
}
const S_EQ = sAtY(0);
/** Surface parameter used by the strand helpers: h = 0 at the equator of the head, 1 at the crown. */
const sOfH = (h) => S_EQ + (S_END - S_EQ) * h;

function pointOnHead(phi, s, off = 0) {
  const p = profAt(s);
  const r = p.r + p.nr * off;
  return new THREE.Vector3(r * Math.cos(phi), p.y + p.ny * off, r * Math.sin(phi));
}
function frameAt(phi, s) {
  const p = profAt(s);
  return {
    n: new THREE.Vector3(p.nr * Math.cos(phi), p.ny, p.nr * Math.sin(phi)),
    up: new THREE.Vector3(p.tr * Math.cos(phi), p.ty, p.tr * Math.sin(phi)),
    ph: new THREE.Vector3(-Math.sin(phi), 0, Math.cos(phi)),
  };
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const FRONT = Math.PI / 2; // azimuth of the face (+z)

/**
 * Hairline: the height of the lower edge of the hair around the head, as a function of the azimuth phi.
 * front = forehead, temple = corner of the forehead, side = above the ear, back = back of the head, nape = nape of the neck.
 */
export function hairline({ front = 3.7, temple = 2.6, side = 0.9, back = -1.3, nape = -1.7 } = {}) {
  const nodes = [[0, front], [0.75, temple], [1.45, side], [2.4, back], [Math.PI, nape]];
  return (phi) => {
    const d = Math.abs(wrap(phi - FRONT));
    for (let i = 0; i < nodes.length - 1; i++) {
      const [d0, y0] = nodes[i], [d1, y1] = nodes[i + 1];
      if (d <= d1) return y0 + (y1 - y0) * smooth(d0, d1, d);
    }
    return nodes[nodes.length - 1][1];
  };
}

/* ---------- geometry generators ---------- */

/** Makes the shared seam of a closed ring smooth (average normals of the first and last column). */
function weldSeam(g, nU, nRows) {
  const n = g.attributes.normal;
  for (let j = 0; j < nRows; j++) {
    const a = j * (nU + 1), b = a + nU;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
}

/**
 * A molded cap hugging the head. See the file header. Options:
 *   thick: thickness over the head; rim(phi): hairline height; end(phi): where the hair stops on top (default: the crown);
 *   phi: [start, length]; ridges {k, amp, sweep, pow, phase, rows}; lift(phi, t): extra volume; tip {amp, k, phase}: scalloped rim;
 *   fade {min, end}: vertex-colour fade from the hairline (min = brightness at the hairline, end = fraction of the height).
 */
function shellGeometry(o) {
  const c = {
    thick: 0.7, rim: () => 0, end: null, phi: [0, Math.PI * 2], nU: 108, nV: 40,
    ridges: null, lift: null, tip: null, fade: null, lip: 0.28, ...o,
  };
  const closed = Math.abs(c.phi[1] - Math.PI * 2) < 1e-6;
  const pos = [], uv = [], col = [], idx = [];
  const rows = c.nV + 2; // lip row + nV + 1 rows
  for (let j = -1; j <= c.nV; j++) {
    for (let i = 0; i <= c.nU; i++) {
      const u = i / c.nU, phi = c.phi[0] + u * c.phi[1];
      let yr = c.rim(phi);
      if (c.tip) yr -= c.tip.amp * (0.5 + 0.5 * Math.sin(c.tip.k * phi + (c.tip.phase || 0)));
      yr = Math.min(HALF - 0.2, Math.max(-HALF + 0.35, yr));
      const s0 = sAtY(yr);
      const s1 = c.end ? sAtY(Math.max(yr + 0.6, c.end(phi))) : S_END;
      const t = j < 0 ? 0 : j / c.nV;
      const s = j < 0 ? Math.max(0, s0 - c.lip) : s0 + (s1 - s0) * t;
      const edge = j < 0 ? 0 : 0.35 + 0.65 * smooth(0, 0.07, t); // rounded lip at the hairline
      const topEdge = c.end ? 0.35 + 0.65 * (1 - smooth(0.93, 1, t)) : 1; // and where the hair ends on top
      let th = c.thick * edge * topEdge;
      const base = pointOnHead(phi, s, 0);
      if (c.ridges) {
        const R = c.ridges;
        const arg = R.rows ? (R.k * base.x * 0.9 + (R.phase || 0)) : (R.k * (phi + (R.sweep || 0) * t) + (R.phase || 0));
        th += R.amp * Math.pow(0.5 + 0.5 * Math.sin(arg), R.pow || 1.5) * (0.4 + 0.6 * Math.min(1, t * 1.6)) * edge;
      }
      if (c.lift) th += c.lift(phi, t) * edge * topEdge;
      const p = pointOnHead(phi, s, th);
      pos.push(p.x, p.y, p.z);
      uv.push(u, (j + 1) / (c.nV + 1));
      if (c.fade) { const f = c.fade.min + (1 - c.fade.min) * smooth(0, c.fade.end, t); col.push(f, f, f); }
    }
  }
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < c.nU; i++) {
    const a = j * (c.nU + 1) + i, b = a + 1, d = a + c.nU + 1, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (c.fade) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (closed) weldSeam(g, c.nU, rows);
  // make sure the faces point outwards
  const n0 = g.attributes.normal, p0 = g.attributes.position, mid = Math.floor(rows / 2) * (c.nU + 1) + Math.floor(c.nU / 2);
  if (n0.getX(mid) * p0.getX(mid) + n0.getY(mid) * p0.getY(mid) + n0.getZ(mid) * p0.getZ(mid) < 0) {
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k += 3) { const t2 = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t2; }
    g.computeVertexNormals();
    if (closed) weldSeam(g, c.nU, rows);
  }
  return g;
}

/**
 * Hair hanging below the head (medium / long styles): a curtain around part of the head whose bottom edge follows `bottom(phi)`.
 * The hair puffs out with `flare`, and the lower edge can wave.
 */
function drapeGeometry(o) {
  const c = { thick: 0.7, top: () => 0, bottom: () => -3, phi: [0, Math.PI * 2], flare: 1.2, wave: 0, waveK: 10, ridges: null, nU: 96, nV: 28, ...o };
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= c.nV; j++) {
    for (let i = 0; i <= c.nU; i++) {
      const u = i / c.nU, phi = c.phi[0] + u * c.phi[1];
      const yTop = Math.max(-HALF + 0.3, c.top(phi));
      let yBot = c.bottom(phi);
      yBot += c.wave * Math.sin(c.waveK * phi);
      const t = j / c.nV, y = yTop + (yBot - yTop) * t;
      const below = Math.max(0, (-HALF + 0.3) - y); // how far under the head's chin edge we are
      const rBase = Math.max(headRadiusAt(Math.min(HALF, Math.max(-HALF + 0.3, y))), HEAD_R * 0.9);
      let r = rBase + c.thick + c.flare * smooth(0, 1, t) * (0.5 + 0.5 * Math.min(1, below / 3 + 0.4));
      if (c.ridges) r += c.ridges.amp * Math.pow(0.5 + 0.5 * Math.sin(c.ridges.k * phi + (c.ridges.sweep || 0) * t + (c.ridges.phase || 0)), c.ridges.pow || 1.4) * (0.3 + 0.7 * t);
      const hem = j === c.nV ? 0.88 : 1; // round the lower edge
      pos.push(r * hem * Math.cos(phi), y, r * hem * Math.sin(phi));
      uv.push(u, t);
    }
  }
  for (let j = 0; j < c.nV; j++) for (let i = 0; i < c.nU; i++) { const a = j * (c.nU + 1) + i, b = a + 1, d = a + c.nU + 1, e = d + 1; idx.push(a, d, b, b, d, e); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n0 = g.attributes.normal, p0 = g.attributes.position, mid = Math.floor(c.nV / 2) * (c.nU + 1) + Math.floor(c.nU / 2);
  if (n0.getX(mid) * p0.getX(mid) + n0.getZ(mid) * p0.getZ(mid) < 0) {
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k += 3) { const t2 = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t2; }
    g.computeVertexNormals();
  }
  return g;
}

/**
 * A tapered strand along a curve: elliptical section (width = flat * thickness), pointed (or rounded, 'rope') at the tip.
 * pts: spine points; ref: direction the flat side faces (usually the surface normal at the root).
 */
function lockGeometry({ pts, r0 = 0.9, flat = 1, ref = new THREE.Vector3(0, 1, 0), tipPow = 0.55, rope = false, radial = 10, segs = 14 }) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
  const pos = [], uv = [], idx = [];
  const prev = new THREE.Vector3();
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const p = curve.getPoint(t), T = curve.getTangent(t).normalize();
    let B = new THREE.Vector3().crossVectors(T, ref);
    if (B.lengthSq() < 1e-4) B = new THREE.Vector3().crossVectors(T, new THREE.Vector3(1, 0, 0));
    B.normalize();
    const N = new THREE.Vector3().crossVectors(B, T).normalize();
    let r;
    if (rope) r = r0 * (t < 0.86 ? 1 - 0.12 * t : Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.14) ** 2)));
    else r = r0 * Math.pow(Math.max(0, 1 - t), tipPow) * (0.72 + 0.28 * Math.cos(t * Math.PI * 0.5));
    for (let m = 0; m <= radial; m++) {
      const a = (m / radial) * Math.PI * 2;
      const off = B.clone().multiplyScalar(Math.cos(a) * r * flat).add(N.clone().multiplyScalar(Math.sin(a) * r));
      pos.push(p.x + off.x, p.y + off.y, p.z + off.z);
      uv.push(m / radial, t);
    }
    prev.copy(p);
  }
  for (let k = 0; k < segs; k++) for (let m = 0; m < radial; m++) {
    const a = k * (radial + 1) + m, b = a + 1, d = a + radial + 1, e = d + 1;
    idx.push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // faces out of the strand axis
  const n0 = g.attributes.normal, p0 = g.attributes.position, m0 = Math.floor(segs / 2) * (radial + 1);
  const c0 = curve.getPoint(0.5);
  if (n0.getX(m0) * (p0.getX(m0) - c0.x) + n0.getY(m0) * (p0.getY(m0) - c0.y) + n0.getZ(m0) * (p0.getZ(m0) - c0.z) < 0) {
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k += 3) { const t2 = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t2; }
    g.computeVertexNormals();
  }
  return g;
}

/** Cached displaced clumps: 'lump' (curl clump) and 'knot' (swirled bun). Unit size. */
const blobCache = new Map();
function blobGeometry(kind, seed) {
  const key = `${kind}${seed}`;
  if (blobCache.has(key)) return blobCache.get(key);
  const g = new THREE.IcosahedronGeometry(1, kind === 'knot' ? 4 : 3);
  const p = g.attributes.position;
  const ph = [seed * 1.7, seed * 2.3 + 1, seed * 0.9 + 2];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let d;
    if (kind === 'knot') d = 0.1 * Math.sin(5 * Math.atan2(z, x) + 6 * y + seed) + 0.04 * Math.sin(11 * y);
    else d = 0.16 * Math.sin(3.1 * x + ph[0]) * Math.sin(2.7 * y + ph[1]) + 0.12 * Math.sin(4.3 * z + 3.1 * y + ph[2]) + 0.07 * Math.sin(7 * x + 5 * z + seed);
    const k = 1 + d;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  const m = g.toNonIndexed ? g : g;
  m.computeVertexNormals();
  blobCache.set(key, m);
  return m;
}

/* ---------- builder ---------- */

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** The shape of a hairstyle does not depend on its colour: it is built once per style, then only the materials change. */
const SHAPES = new Map();

/** Plastic material of one part of the hair. Keys: A/B/C = hair tones (+ 'vc' = faded), G = parting groove, band#rrggbb = headband. */
function hairMaterial(key, color) {
  if (key.startsWith('band')) return new THREE.MeshPhysicalMaterial({ color: key.slice(4), roughness: 0.6, metalness: 0, clearcoat: 0.12, side: THREE.DoubleSide });
  if (key === 'G') return new THREE.MeshPhysicalMaterial({ color: shade(color, -0.55), roughness: 0.6, side: THREE.DoubleSide });
  const amt = key[0] === 'B' ? -0.13 : key[0] === 'C' ? 0.1 : 0;
  return new THREE.MeshPhysicalMaterial({ color: amt ? shade(color, amt) : color, roughness: 0.4, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.38, vertexColors: key.endsWith('vc'), side: THREE.DoubleSide });
}

function createBuilder() {
  const groups = new Map();
  const add = (matKey, geo, matrix) => {
    let g = geo.index || !geo.attributes.normal ? geo : geo;
    g = g.clone();
    if (matrix) g.applyMatrix4(matrix);
    if (g.index) g = g.toNonIndexed();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!groups.has(matKey)) groups.set(matKey, []);
    groups.get(matKey).push(g);
  };
  const b = {
    /** A hugging cap. Uses the fade materials when the shell has a fade. */
    shell(o, mat = 'A') { add(o.fade ? `${mat}vc` : mat, shellGeometry(o)); return b; },
    drape(o, mat = 'B') { add(mat, drapeGeometry(o)); return b; },
    /** One strand rooted on the head at (phi, h): d = direction (n, up, ph) at the root, bend = how the direction turns along the strand. */
    lock({ phi, h, off = 0, d = [0.6, 0.7, 0], bend = [0, 0.3, 0], len = 3, r = 0.9, flat = 1, mat = 'A', tipPow = 0.55, y = null }) {
      const s = y === null ? sOfH(h) : sAtY(y);
      const f = frameAt(phi, s);
      const root = pointOnHead(phi, s, off - 0.35);
      const d0 = f.n.clone().multiplyScalar(d[0]).addScaledVector(f.up, d[1]).addScaledVector(f.ph, d[2]).normalize();
      const d1 = d0.clone().addScaledVector(f.n, bend[0]).addScaledVector(f.up, bend[1]).addScaledVector(f.ph, bend[2]).normalize();
      const P3 = root.clone().addScaledVector(d0, len * 0.5).addScaledVector(d1, len * 0.5);
      const curve = new THREE.CubicBezierCurve3(root, root.clone().addScaledVector(d0, len * 0.33), P3.clone().addScaledVector(d1, -len * 0.33), P3);
      add(mat, lockGeometry({ pts: curve.getPoints(8), r0: r, flat, ref: f.n, tipPow }));
      return b;
    },
    /** A strand from an explicit spine. */
    strand(pts, o, mat = 'A') { add(mat, lockGeometry({ pts, ...o })); return b; },
    /** Scatter strands over the head. flow(phi, h, rnd) returns the options of one lock; rim(phi) is the hairline (roots stay above it). */
    field({ n, seed, phi = [0, Math.PI * 2], h = [0.2, 1], rim = () => -9, flow, minY = null }) {
      const rnd = rng(seed);
      for (let i = 0; i < n; i++) {
        const ph = phi[0] + rnd() * phi[1], hh = h[0] + rnd() * (h[1] - h[0]);
        const p = profAt(sOfH(hh));
        if (p.y < rim(ph) + (minY === null ? 0.3 : minY)) continue;
        b.lock({ phi: ph, h: hh, ...flow(ph, hh, rnd) });
      }
      return b;
    },
    /** A displaced clump (curl) at a point on the head. */
    lump({ phi, h, off = 0.2, size = 1.1, sx = 1, sy = 1, sz = 1, seed = 0, mat = 'A', kind = 'lump', y = null }) {
      const s = y === null ? sOfH(h) : sAtY(y);
      const f = frameAt(phi, s);
      const p = pointOnHead(phi, s, off + size * 0.35);
      const m = new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), f.n), V(size * sx, size * sy, size * sz));
      add(mat, blobGeometry(kind, seed % 6), m);
      return b;
    },
    /** A clump at an explicit position. */
    blob({ pos, size = 1, scale = [1, 1, 1], rot = [0, 0, 0], seed = 0, mat = 'A', kind = 'lump' }) {
      const m = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(size * scale[0], size * scale[1], size * scale[2]));
      add(mat, blobGeometry(kind, seed % 6), m);
      return b;
    },
    /** A flat-topped block with softly rounded edges (high top fade). */
    block({ pos, r = 4.6, hgt = 3, bevel = 0.7, mat = 'A' }) {
      const pts = [[0, hgt / 2], [r - bevel, hgt / 2], [r - bevel * 0.3, hgt / 2 - bevel * 0.3], [r, hgt / 2 - bevel], [r, -hgt / 2], [0, -hgt / 2]].map(([x, y]) => new THREE.Vector2(x, y));
      const g = new THREE.LatheGeometry(pts, 48);
      g.translate(pos.x, pos.y, pos.z);
      add(mat, g);
      return b;
    },
    /** A band around the head (headband). */
    band({ y = 3.0, color: bandColor = '#f4f4f4', R = 5.15, minor = 0.62 }) {
      const g = new THREE.TorusGeometry(R, minor, 14, 64);
      g.rotateX(Math.PI / 2);
      g.scale(1, 1.15, 1);
      g.translate(0, y, 0);
      add(`band${bandColor}`, g);
      return b;
    },
    /** A thin dark groove (hair parting) along the shell. */
    groove(points, matKey = 'G') {
      add(matKey, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 28, 0.14, 6, false));
      return b;
    },
    /** One merged geometry per material key. */
    finish() {
      const parts = [];
      groups.forEach((geos, key) => { const g = mergeGeometries(geos, false); if (g) parts.push([key, g]); });
      groups.forEach((geos) => geos.forEach((g) => g.dispose()));
      return parts;
    },
  };
  return b;
}

/* ---------- hairstyle recipes ---------- */

const PI = Math.PI;
const HL = {
  normal: hairline({ front: 3.7, temple: 2.6, side: 0.9, back: -1.3, nape: -1.7 }),
  high: hairline({ front: 3.9, temple: 2.7, side: 1.5, back: -0.1, nape: -0.7 }),
  low: hairline({ front: 3.5, temple: 2.2, side: -0.3, back: -2.4, nape: -3.0 }),
  crop: hairline({ front: 3.3, temple: 2.5, side: 1.2, back: -0.4, nape: -0.9 }),
};
const ALL = [0, PI * 2];
/** Locks sweeping from the front to the back (+ a little sideways). */
const swept = (len, r, side = 0, flat = 0.9) => (phi, h, rnd) => ({ d: [0.55, 0.65, side], bend: [-0.1, 0.1, -side * 0.4], len: len[0] + rnd() * (len[1] - len[0]), r: r * (0.9 + rnd() * 0.25), flat });
/** Locks growing away from the head (spikes). */
const spikes = (len, r) => (phi, h, rnd) => ({ d: [0.5 + (1 - h) * 0.3, 0.75, 0], bend: [0, 0.15, 0.1], len: len[0] + rnd() * (len[1] - len[0]), r: r * (0.9 + rnd() * 0.2), flat: 0.8, tipPow: 0.7 });
/** Combed forwards over the forehead (fringe). */
const fringe = (len, r, dir = 0) => (phi, h, rnd) => ({ d: [0.55, 0.2, dir + (rnd() - 0.5) * 0.5], bend: [0.15, -0.25, dir * 0.4], len: len[0] + rnd() * (len[1] - len[0]), r, flat: 1.1 });
const FRONT_ARC = [FRONT - 0.95, 1.9];
/** The span of hair that hangs at the back and sides, leaving the face free. */
const BACK_ARC = [FRONT + 0.85, PI * 2 - 1.7];

const RECIPES = [];

/* --- classic styles (ids 0-16, upgraded) --- */
RECIPES[0] = (b) => { // Tóc ngắn: layered short locks combed forward
  b.shell({ thick: 0.8, rim: HL.normal, ridges: { k: 14, amp: 0.1, sweep: 0.7, pow: 1.4 }, tip: { amp: 0.25, k: 14, phase: 0.3 } });
  b.field({ n: 26, seed: 3, phi: FRONT_ARC, h: [0.45, 0.95], rim: HL.normal, flow: fringe([2.2, 3.2], 0.85, 0.35) });
  b.field({ n: 14, seed: 4, phi: ALL, h: [0.5, 0.95], rim: HL.normal, flow: swept([2, 3], 0.8, 0.5) });
};
RECIPES[1] = (b) => { // Tóc cua: close crop with a soft fade
  b.shell({ thick: 0.3, rim: HL.crop, fade: { min: 0.5, end: 0.4 }, nV: 30 });
};
RECIPES[2] = (b) => { // Tóc vuốt: lifted front, locks swept up and back
  b.shell({ thick: 0.8, rim: HL.normal, ridges: { k: 10, amp: 0.1, sweep: 1.3, pow: 1.5 }, lift: (phi, t) => 1.5 * smooth(0, 0.6, t) * smooth(0.3, 1, Math.cos(wrap(phi - FRONT)) * 0.5 + 0.5) });
  b.field({ n: 34, seed: 5, phi: [FRONT - 1.4, 2.8], h: [0.55, 1], rim: HL.normal, flow: (phi, h, rnd) => ({ d: [0.6, 0.7, (rnd() - 0.5) * 0.4], bend: [-0.1, 0.5, 0], len: 3.4 + rnd() * 1.3, r: 0.95, flat: 1, off: 0.5 }) });
};
RECIPES[3] = (b) => { // Tóc xoăn: coils over the crown and sides
  b.shell({ thick: 0.55, rim: HL.normal, fade: { min: 0.6, end: 0.3 } });
  const r = rng(11);
  for (let i = 0; i < 40; i++) { const phi = r() * PI * 2, h = 0.25 + r() * 0.75; if (profAt(sOfH(h)).y < HL.normal(phi) + 0.6) continue; b.lump({ phi, h, off: 0.35, size: 0.95 + r() * 0.5, seed: i, sy: 0.9, mat: i % 3 ? 'A' : 'C' }); }
};
RECIPES[4] = (b) => { // Tóc dài: parted top, long curtain at the back, strands on the sides
  b.shell({ thick: 0.75, rim: HL.low, ridges: { k: 12, amp: 0.1, sweep: 0.5, pow: 1.4 }, tip: { amp: 0.2, k: 12 } });
  b.drape({ phi: BACK_ARC, top: (phi) => HL.low(phi) + 0.3, bottom: (phi) => -3.2 - 3.8 * smooth(0.4, 1.4, Math.abs(wrap(phi - FRONT)) - 1.0), flare: 1.1, wave: 0.5, waveK: 9, ridges: { k: 16, amp: 0.2, pow: 1.3 } });
  b.field({ n: 18, seed: 6, phi: ALL, h: [0.5, 0.95], rim: HL.low, flow: (phi, h, rnd) => ({ d: [0.5, 0.55, (Math.cos(phi - FRONT) < 0 ? 0 : 0.6) * Math.sign(Math.cos(phi))], bend: [0, 0.1, 0], len: 3 + rnd() * 1.5, r: 0.85, flat: 1 }) });
};
RECIPES[5] = (b) => { // Mohican: shaved sides, a curved fin along the centre line
  b.shell({ thick: 0.3, rim: HL.high, fade: { min: 0.45, end: 0.4 }, end: () => 2.9 });
  b.shell({ thick: 0.3, rim: () => 2.8 });
  b.strand([V(0, HALF + 0.3, 4.1), V(0, HALF + 2.2, 3.0), V(0, HALF + 3.6, 0.8), V(0, HALF + 3.9, -1.6), V(0, HALF + 2.7, -3.6), V(0, HALF + 0.5, -4.4)], { r0: 1.5, flat: 0.5, ref: V(1, 0, 0), tipPow: 0.3 });
};
RECIPES[6] = (b) => { // Afro: big clumped mass, face left open
  b.shell({ thick: 1.2, rim: hairline({ front: 4.0, temple: 3.2, side: 1.0, back: -1.8, nape: -2.4 }), nV: 28 }, 'B');
  const r = rng(21);
  for (let i = 0; i < 64; i++) {
    const phi = r() * PI * 2, h = 0.15 + r() * 0.85;
    if (Math.abs(wrap(phi - FRONT)) < 0.85 && h < 0.7) continue;
    b.lump({ phi, h, off: 1.35, size: 1.5 + r() * 0.6, seed: i, mat: i % 2 ? 'A' : 'C' });
  }
};
RECIPES[7] = () => {}; // Trọc: nothing, the stud stays visible
RECIPES[8] = (b) => { // Tóc búi: neat sides, a swirled knot
  b.shell({ thick: 0.75, rim: HL.normal, ridges: { k: 14, amp: 0.09, sweep: 0.7, pow: 1.4 } });
  b.blob({ pos: V(0, HALF + 3.0, -2.9), size: 2.8, scale: [1, 0.95, 1], kind: 'knot', seed: 2, mat: 'B' });
  b.blob({ pos: V(0, HALF + 0.6, -2.7), size: 3.0, scale: [1, 0.3, 1], kind: 'lump', seed: 1, mat: 'C' });
};
RECIPES[9] = (b) => { // Tóc đuôi ngựa
  b.shell({ thick: 0.75, rim: HL.normal, ridges: { k: 12, amp: 0.1, sweep: -0.8, pow: 1.4 } });
  b.strand([V(0, 3.3, -4.9), V(0, 3.0, -7.4), V(0, -0.4, -8.2), V(0, -4.2, -7.6), V(0, -5.8, -7.0)], { r0: 1.9, flat: 1.1, ref: V(1, 0, 0), tipPow: 0.5 }, 'B');
  b.blob({ pos: V(0, 3.2, -5.2), size: 1.3, scale: [1, 0.55, 1], kind: 'lump', seed: 3, mat: 'C' });
};
RECIPES[10] = (b) => { // Tóc mái bằng
  b.shell({ thick: 0.75, rim: HL.normal, ridges: { k: 14, amp: 0.08, sweep: 0.5, pow: 1.4 }, tip: { amp: 0.15, k: 14 } });
  b.field({ n: 22, seed: 7, phi: FRONT_ARC, h: [0.5, 0.78], rim: HL.normal, flow: (phi, h, rnd) => ({ d: [0.7, -0.05, 0], bend: [0.1, -0.2, 0], len: 1.7 + rnd() * 0.5, r: 0.8, flat: 1.3, mat: 'B' }) });
};
RECIPES[11] = (b) => { // Undercut: faded sides, a tall top
  b.shell({ thick: 0.3, rim: HL.high, fade: { min: 0.45, end: 0.55 }, end: () => 2.6 });
  b.shell({ thick: 1.15, rim: () => 2.5, ridges: { k: 9, amp: 0.1, sweep: 1.2, pow: 1.5 }, lift: (phi, t) => 0.8 * smooth(0, 0.5, t) }, 'A');
  b.field({ n: 14, seed: 8, phi: ALL, h: [0.65, 1], rim: () => 2.5, flow: swept([2.6, 3.6], 0.9, 0.2) });
};
RECIPES[12] = (b) => { // Tóc dựng gai
  b.shell({ thick: 0.7, rim: HL.normal });
  b.field({ n: 46, seed: 9, phi: ALL, h: [0.35, 1], rim: HL.normal, flow: spikes([2.6, 3.8], 0.95) });
};
RECIPES[13] = (b) => { // Hói trán: bare front, hair at the sides and back
  b.shell({ thick: 0.8, rim: HL.normal, ridges: { k: 12, amp: 0.08, sweep: 0.6, pow: 1.4 }, end: (phi) => 1.2 + 3.0 * smooth(0.6, 2.2, Math.abs(wrap(phi - FRONT))), nV: 30 });
};
RECIPES[14] = (b) => { // Tóc rẽ ngôi
  b.shell({ thick: 0.85, rim: HL.normal, ridges: { k: 11, amp: 0.1, sweep: 0.9, pow: 1.4 }, lift: (phi, t) => 0.6 * smooth(0.3, 1, t) });
  const pts = []; for (let k = 0; k < 7; k++) pts.push(pointOnHead(FRONT - 0.42 - k * 0.07, sOfH(0.45 + k * 0.1), 0.95));
  b.groove(pts);
  b.field({ n: 24, seed: 10, phi: [FRONT - 1.6, 1.5], h: [0.5, 0.95], rim: HL.normal, flow: (phi, h, rnd) => ({ d: [0.6, 0.35, -0.8], bend: [0.1, -0.2, -0.5], len: 3.4 + rnd() * 1.2, r: 0.95, flat: 1.15, off: 0.5 }) });
};
RECIPES[15] = (b) => { // Tóc chải ngược
  b.shell({ thick: 0.8, rim: HL.normal, ridges: { k: 9, amp: 0.07, sweep: -1.4, pow: 1.2 }, lift: (phi, t) => 0.5 * smooth(0.4, 1, t) });
  b.field({ n: 22, seed: 12, phi: [FRONT - 1.3, 2.6], h: [0.5, 1], rim: HL.normal, flow: (phi, h, rnd) => ({ d: [0.5, 0.45, 0], bend: [-0.3, 0.55, 0], len: 4.4 + rnd() * 1.4, r: 0.95, flat: 1.2, off: 0.4 }) });
};
RECIPES[16] = (b) => { // Tóc rối
  b.shell({ thick: 0.7, rim: HL.normal });
  const r = rng(21);
  b.field({ n: 44, seed: 13, phi: ALL, h: [0.3, 1], rim: HL.normal, flow: (phi, h, rn) => ({ d: [0.55, 0.5 + rn() * 0.4, (rn() - 0.5) * 1.6], bend: [0, 0.2, (rn() - 0.5) * 1.4], len: 2.2 + rn() * 2.4, r: 0.8 + rn() * 0.3, flat: 0.9, mat: rn() > 0.6 ? 'C' : 'A' }) });
  void r;
};

/* --- football-inspired styles (ids 17+) --- */
RECIPES[17] = (b) => { // CR7 Classic Spiky: faded sides, tall spiky quiff
  b.shell({ thick: 0.3, rim: HL.high, fade: { min: 0.42, end: 0.6 }, end: () => 3.0 });
  b.shell({ thick: 0.8, rim: () => 2.9, lift: (phi, t) => 0.6 * smooth(0, 0.5, t) });
  b.field({ n: 38, seed: 17, phi: [FRONT - 1.7, 3.4], h: [0.5, 1], rim: () => 2.9, minY: 0, flow: (phi, h, rnd) => ({ d: [0.45, 0.85, (rnd() - 0.5) * 0.3], bend: [0, 0.1, 0.3 * Math.sign(Math.cos(phi))], len: 3.2 + rnd() * 2.0 + (Math.sin(phi) > 0.4 ? 0.8 : 0), r: 0.95, flat: 0.8, tipPow: 0.75, off: 0.5, mat: rnd() > 0.7 ? 'C' : 'A' }) });
};
RECIPES[18] = (b) => { // CR7 Side Part Undercut
  b.shell({ thick: 0.28, rim: HL.high, fade: { min: 0.42, end: 0.55 }, end: () => 2.7 });
  b.shell({ thick: 1.0, rim: () => 2.7, ridges: { k: 9, amp: 0.1, sweep: -1.3, pow: 1.4 }, lift: (phi, t) => 0.9 * smooth(0, 0.6, t) });
  const pts = []; for (let k = 0; k < 7; k++) pts.push(pointOnHead(FRONT + 0.5 + k * 0.05, sOfH(0.42 + k * 0.1), 1.2));
  b.groove(pts);
  b.field({ n: 22, seed: 18, phi: [FRONT - 1.7, 1.8], h: [0.5, 1], rim: () => 2.7, minY: 0, flow: (phi, h, rnd) => ({ d: [0.55, 0.55, -0.9], bend: [0.1, -0.15, -0.5], len: 3.4 + rnd() * 1.4, r: 0.95, flat: 1.25, off: 0.7 }) });
};
RECIPES[19] = (b) => { // CR7 Slick Back: tight sides, swept-back waves with a little height
  b.shell({ thick: 0.35, rim: HL.high, fade: { min: 0.45, end: 0.5 }, end: () => 2.9 });
  b.shell({ thick: 0.85, rim: () => 2.9, ridges: { k: 8, amp: 0.09, sweep: -1.5, pow: 1.2 }, lift: (phi, t) => 0.8 * smooth(0, 0.7, t) * smooth(0.2, 1, Math.sin(phi)) });
  b.field({ n: 18, seed: 19, phi: [FRONT - 1.0, 2.0], h: [0.55, 1], rim: () => 2.9, minY: 0, flow: (phi, h, rnd) => ({ d: [0.5, 0.45, 0], bend: [-0.35, 0.6, 0], len: 5.0 + rnd() * 1.4, r: 1.0, flat: 1.35, off: 0.6 }) });
};
RECIPES[20] = (b) => { // Messi Textured Crop: short textured top, forward fringe
  b.shell({ thick: 0.55, rim: HL.crop, fade: { min: 0.6, end: 0.35 }, ridges: { k: 22, amp: 0.1, sweep: 0.8, pow: 1.2 } });
  b.field({ n: 34, seed: 20, phi: FRONT_ARC, h: [0.5, 0.95], rim: HL.crop, flow: fringe([1.6, 2.6], 0.75, 0.15) });
  b.field({ n: 16, seed: 21, phi: ALL, h: [0.65, 1], rim: HL.crop, flow: swept([1.6, 2.4], 0.75, 0.3) });
};
RECIPES[21] = (b) => { // Messi Side Swept
  b.shell({ thick: 0.7, rim: HL.crop, fade: { min: 0.6, end: 0.3 }, ridges: { k: 12, amp: 0.1, sweep: -1.1, pow: 1.4 } });
  b.field({ n: 26, seed: 22, phi: [FRONT - 1.5, 2.2], h: [0.5, 1], rim: HL.crop, flow: (phi, h, rnd) => ({ d: [0.6, 0.3, -0.9], bend: [0.15, -0.3, -0.6], len: 2.8 + rnd() * 1.4, r: 0.85, flat: 1.2, off: 0.4 }) });
};
RECIPES[22] = (b) => { // Neymar Classic Mohawk: faded sides, a row of curved blades
  b.shell({ thick: 0.28, rim: HL.high, fade: { min: 0.4, end: 0.55 }, end: () => 2.9 });
  b.shell({ thick: 0.3, rim: () => 2.8 });
  for (let i = 0; i < 9; i++) {
    const z = 3.9 - i * 0.98, y = HALF + 0.2 + 1.5 * Math.sin((i / 8) * PI) * 0.8;
    b.strand([V(0, y - 0.3, z), V(0, y + 1.9, z - 0.3 - i * 0.04), V(0, y + 3.2 + 0.4 * Math.sin((i / 8) * PI), z - 1.2 - i * 0.06)], { r0: 0.95, flat: 0.55, ref: V(1, 0, 0), tipPow: 0.6 }, i % 2 ? 'C' : 'A');
  }
};
RECIPES[23] = (b) => { // Neymar Curly Fade: tight curls on top, faded sides
  b.shell({ thick: 0.3, rim: HL.high, fade: { min: 0.4, end: 0.6 }, end: () => 2.9 });
  b.shell({ thick: 0.5, rim: () => 2.8 });
  const r = rng(23);
  for (let i = 0; i < 40; i++) { const phi = r() * PI * 2, h = 0.5 + r() * 0.5; if (profAt(sOfH(h)).y < 2.8) continue; b.lump({ phi, h, off: 0.5, size: 0.85 + r() * 0.35, seed: i, sy: 0.9, mat: i % 3 ? 'A' : 'C' }); }
};
RECIPES[24] = (b) => { // Haaland Long Slick Back: slicked top, long hair down the back
  b.shell({ thick: 0.7, rim: HL.low, ridges: { k: 9, amp: 0.07, sweep: -1.5, pow: 1.2 }, lift: (phi, t) => 0.5 * smooth(0.4, 1, t) });
  b.drape({ phi: BACK_ARC, top: (phi) => HL.low(phi) + 0.3, bottom: (phi) => -2.4 - 3.4 * smooth(0.5, 1.5, Math.abs(wrap(phi - FRONT)) - 0.9), flare: 0.9, wave: 0.3, waveK: 8, ridges: { k: 14, amp: 0.15, pow: 1.3 } });
  b.field({ n: 14, seed: 24, phi: [FRONT - 1.1, 2.2], h: [0.55, 1], rim: HL.low, flow: (phi, h, rnd) => ({ d: [0.45, 0.4, 0], bend: [-0.35, 0.5, 0], len: 5 + rnd() * 1.5, r: 0.95, flat: 1.3, off: 0.4 }) });
};
RECIPES[25] = (b) => { // Haaland Ponytail: slick top, long ponytail
  b.shell({ thick: 0.6, rim: HL.crop, ridges: { k: 9, amp: 0.06, sweep: -1.5, pow: 1.2 } });
  b.strand([V(0, 3.4, -4.6), V(0, 3.4, -7.8), V(0, 0.2, -9.6), V(0, -4.0, -9.4), V(0, -7.2, -8.6)], { r0: 2.1, flat: 1.15, ref: V(1, 0, 0), tipPow: 0.5 }, 'B');
  b.blob({ pos: V(0, 3.4, -4.9), size: 1.3, scale: [1, 0.6, 1], kind: 'lump', seed: 4, mat: 'C' });
};
RECIPES[26] = (b) => { // Haaland Man Bun: tight sides, slicked top, bun on the crown
  b.shell({ thick: 0.35, rim: HL.high, fade: { min: 0.5, end: 0.5 }, end: () => 2.9 });
  b.shell({ thick: 0.75, rim: () => 2.9, ridges: { k: 9, amp: 0.07, sweep: -1.5, pow: 1.2 } });
  b.blob({ pos: V(0, HALF + 2.9, -2.0), size: 2.7, scale: [1, 0.95, 1], kind: 'knot', seed: 3, mat: 'B' });
  b.blob({ pos: V(0, HALF + 0.9, -1.6), size: 2.3, scale: [1, 0.3, 1], kind: 'lump', seed: 2, mat: 'C' });
};
RECIPES[27] = (b) => { // Beckham Pompadour: tall rolled front, tidy sides
  b.shell({ thick: 0.3, rim: HL.high, fade: { min: 0.5, end: 0.5 }, end: () => 3.0 });
  b.shell({ thick: 0.9, rim: () => 3.0, ridges: { k: 10, amp: 0.09, sweep: -1.0, pow: 1.3 }, lift: (phi, t) => 2.8 * smooth(0, 0.7, t) * smooth(0, 1, Math.sin(phi) * 0.5 + 0.55) });
  b.field({ n: 22, seed: 27, phi: [FRONT - 1.2, 2.4], h: [0.6, 1], rim: () => 3.0, minY: 0, flow: (phi, h, rnd) => ({ d: [0.5, 0.75, 0], bend: [-0.1, 0.35, 0], len: 3.4 + rnd() * 1.2, r: 1.05, flat: 1.3, off: 1.3 }) });
};
RECIPES[28] = (b) => { // Beckham Classic Side Part: neat, glossy
  b.shell({ thick: 0.95, rim: HL.normal, fade: { min: 0.7, end: 0.25 }, ridges: { k: 13, amp: 0.07, sweep: -0.9, pow: 1.2 }, lift: (phi, t) => 0.5 * smooth(0.3, 1, t) });
  const pts = []; for (let k = 0; k < 7; k++) pts.push(pointOnHead(FRONT + 0.55 + k * 0.05, sOfH(0.4 + k * 0.1), 1.0));
  b.groove(pts);
  b.field({ n: 24, seed: 28, phi: [FRONT - 1.4, 1.7], h: [0.5, 0.95], rim: HL.normal, flow: (phi, h, rnd) => ({ d: [0.6, 0.35, -0.7], bend: [0.1, -0.2, -0.5], len: 3 + rnd() * 1.0, r: 0.9, flat: 1.3, off: 0.6 }) });
};
RECIPES[29] = (b) => { // Mbappé Buzz Cut Fade: fine texture, sharp fade
  b.shell({ thick: 0.34, rim: HL.crop, fade: { min: 0.32, end: 0.55 }, ridges: { k: 40, amp: 0.05, pow: 1.0 }, nV: 36 });
};
RECIPES[30] = (b) => { // Salah Curly Afro: dense small curls, rounded silhouette
  b.shell({ thick: 1.0, rim: hairline({ front: 4.1, temple: 3.4, side: 1.4, back: -1.6, nape: -2.2 }), nV: 26 }, 'B');
  const r = rng(30);
  for (let i = 0; i < 96; i++) {
    const phi = r() * PI * 2, h = 0.15 + r() * 0.85;
    if (Math.abs(wrap(phi - FRONT)) < 0.8 && h < 0.72) continue;
    b.lump({ phi, h, off: 1.05, size: 0.95 + r() * 0.5, seed: i, mat: i % 3 ? 'A' : 'C' });
  }
};
RECIPES[31] = (b) => { // Son Korean Side Part: soft, longer fringe, covers the ears
  b.shell({ thick: 0.8, rim: hairline({ front: 3.5, temple: 2.0, side: -0.2, back: -1.8, nape: -2.2 }), ridges: { k: 12, amp: 0.08, sweep: -0.8, pow: 1.3 }, tip: { amp: 0.2, k: 11 } });
  const pts = []; for (let k = 0; k < 7; k++) pts.push(pointOnHead(FRONT + 0.42 + k * 0.05, sOfH(0.42 + k * 0.1), 0.9));
  b.groove(pts);
  b.field({ n: 30, seed: 31, phi: [FRONT - 1.4, 2.0], h: [0.45, 0.95], rim: HL.normal, flow: (phi, h, rnd) => ({ d: [0.65, 0.15, -0.8], bend: [0.2, -0.35, -0.5], len: 3.2 + rnd() * 1.3, r: 0.9, flat: 1.25, off: 0.5 }) });
};
RECIPES[32] = (b) => { // De Bruyne Short Spiky: short, messy spikes
  b.shell({ thick: 0.55, rim: HL.crop, fade: { min: 0.55, end: 0.3 } });
  b.field({ n: 56, seed: 32, phi: ALL, h: [0.3, 1], rim: HL.crop, flow: (phi, h, rnd) => ({ d: [0.55, 0.65, (rnd() - 0.5) * 0.8], bend: [0, 0.2, (rnd() - 0.5) * 0.6], len: 1.8 + rnd() * 1.4, r: 0.78, flat: 0.85, tipPow: 0.7, mat: rnd() > 0.65 ? 'C' : 'A' }) });
};
RECIPES[33] = (b) => { // Modrić Medium Wavy: wavy hair to the ears and nape
  b.shell({ thick: 0.8, rim: hairline({ front: 3.5, temple: 2.2, side: 0.2, back: -1.0, nape: -1.4 }), ridges: { k: 11, amp: 0.1, sweep: 1.1, pow: 1.3 } });
  b.drape({ phi: BACK_ARC, top: (phi) => 0.2 + 0.3 * Math.sin(phi), bottom: (phi) => -1.9 - 1.0 * smooth(0.5, 1.5, Math.abs(wrap(phi - FRONT)) - 0.8), flare: 1.3, wave: 0.45, waveK: 12, ridges: { k: 14, amp: 0.2, pow: 1.3, sweep: 1 } }, 'A');
  b.field({ n: 22, seed: 33, phi: [FRONT - 1.4, 2.2], h: [0.5, 1], rim: HL.normal, flow: (phi, h, rnd) => ({ d: [0.6, 0.4, 0.5 * Math.sign(Math.cos(phi))], bend: [0.1, -0.15, 0.4], len: 3 + rnd() * 1.4, r: 0.95, flat: 1.1, off: 0.5 }) });
};
RECIPES[34] = (b) => { // Griezmann Wavy Long + headband
  b.shell({ thick: 0.8, rim: HL.low, ridges: { k: 11, amp: 0.1, sweep: 1.0, pow: 1.3 } });
  b.drape({ phi: BACK_ARC, top: (phi) => HL.low(phi) + 0.3, bottom: (phi) => -2.6 - 2.6 * smooth(0.4, 1.4, Math.abs(wrap(phi - FRONT)) - 0.9), flare: 1.4, wave: 0.55, waveK: 11, ridges: { k: 14, amp: 0.22, pow: 1.3, sweep: 1 } });
  b.band({ y: 3.0, color: '#f4f4f4' });
};
RECIPES[35] = (b) => { // Ronaldinho Curly Ponytail + headband
  b.shell({ thick: 0.5, rim: HL.crop, fade: { min: 0.55, end: 0.3 } });
  const r = rng(35);
  for (let i = 0; i < 34; i++) { const phi = r() * PI * 2, h = 0.3 + r() * 0.7; if (profAt(sOfH(h)).y < 2.7) continue; b.lump({ phi, h, off: 0.4, size: 0.9 + r() * 0.35, seed: i, mat: i % 3 ? 'A' : 'C' }); }
  for (let i = 0; i < 6; i++) b.blob({ pos: V((r() - 0.5) * 0.8, 3.0 - i * 1.5, -6.4 - Math.sin(i / 5 * PI) * 0.8), size: 1.45 - i * 0.07, kind: 'lump', seed: i + 2, mat: i % 2 ? 'A' : 'C' });
  b.band({ y: 3.1, color: '#2f7fd1' });
};
RECIPES[36] = (b) => { // Pogba High Top Fade: flat-top block over a sharp fade
  b.shell({ thick: 0.3, rim: HL.high, fade: { min: 0.35, end: 0.6 }, end: () => 2.6 });
  b.shell({ thick: 0.45, rim: () => 2.5, ridges: { k: 34, amp: 0.07, pow: 1.1 } });
  b.block({ pos: V(0, HALF + 1.2, 0.2), r: 4.75, hgt: 3.4, bevel: 0.8 });
};
RECIPES[37] = (b) => { // Bellingham Textured Curl: medium curls on top, short sides
  b.shell({ thick: 0.4, rim: HL.crop, fade: { min: 0.5, end: 0.4 } });
  const r = rng(37);
  for (let i = 0; i < 46; i++) { const phi = r() * PI * 2, h = 0.4 + r() * 0.6; if (profAt(sOfH(h)).y < HL.crop(phi) + 0.5) continue; b.lump({ phi, h, off: 0.45, size: 1.0 + r() * 0.45, seed: i, sy: 0.85, mat: i % 3 ? 'A' : 'B' }); }
};
RECIPES[38] = (b) => { // Foden Crop Fade: straight cropped fringe, clean fade
  b.shell({ thick: 0.5, rim: hairline({ front: 3.3, temple: 3.0, side: 1.4, back: -0.3, nape: -0.8 }), fade: { min: 0.4, end: 0.55 }, ridges: { k: 26, amp: 0.07, pow: 1.1 } });
  b.field({ n: 20, seed: 38, phi: FRONT_ARC, h: [0.55, 0.75], rim: () => 3.3, flow: (phi, h, rnd) => ({ d: [0.7, -0.05, 0], bend: [0.1, -0.15, 0], len: 1.3 + rnd() * 0.3, r: 0.72, flat: 1.4, tipPow: 0.3 }) });
};
RECIPES[39] = (b) => { // Davids Dreadlocks: short ropes all round
  b.shell({ thick: 0.55, rim: HL.normal });
  const r = rng(39);
  for (let i = 0; i < 30; i++) {
    const phi = r() * PI * 2, y = -0.4 + r() * 4.2;
    if (y < HL.normal(phi) + 0.1) continue;
    if (Math.abs(wrap(phi - FRONT)) < 0.9 && y < 3.7) continue;
    const f = frameAt(phi, sAtY(y)), p0 = pointOnHead(phi, sAtY(y), -0.4);
    const len = 5 + r() * 2.5;
    b.strand([p0, p0.clone().addScaledVector(f.n, 1.8), p0.clone().addScaledVector(f.n, 2.5).add(V(0, -len * 0.5, 0)), p0.clone().addScaledVector(f.n, 2.7).add(V(0, -len, 0))], { r0: 0.62, rope: true, ref: f.n, flat: 1 }, i % 3 ? 'A' : 'B');
  }
};
RECIPES[40] = (b) => { // Gullit Long Dreadlocks
  b.shell({ thick: 0.6, rim: HL.low });
  const r = rng(40);
  for (let i = 0; i < 44; i++) {
    const phi = r() * PI * 2, y = -0.8 + r() * 4.6;
    if (y < HL.low(phi) + 0.1) continue;
    if (Math.abs(wrap(phi - FRONT)) < 0.95 && y < 3.8) continue;
    const back = Math.abs(wrap(phi - FRONT)) > 1.9;
    const f = frameAt(phi, sAtY(y)), p0 = pointOnHead(phi, sAtY(y), -0.4);
    const len = (back ? 9 : 5.2) + r() * 2.5;
    b.strand([p0, p0.clone().addScaledVector(f.n, 1.9), p0.clone().addScaledVector(f.n, 2.8).add(V(0, -len * 0.5, 0)), p0.clone().addScaledVector(f.n, 3.0).add(V(0, -len, 0))], { r0: 0.66, rope: true, ref: f.n, flat: 1 }, i % 3 ? 'A' : 'B');
  }
};
RECIPES[41] = (b) => { // Ronaldo Nazário 2002: shaved head with a triangular tuft above the forehead
  b.shell({ thick: 0.8, rim: (phi) => 2.6 + 1.5 * smooth(0, 0.5, Math.abs(wrap(phi - FRONT))), end: () => 4.1, phi: [FRONT - 0.55, 1.1], nU: 40, nV: 20, lift: (phi, t) => 0.4 * smooth(0, 0.5, t) });
};
RECIPES[42] = (b) => { // Zidane receding: bald crown, hair kept at the sides and back
  b.shell({ thick: 0.6, rim: HL.crop, fade: { min: 0.55, end: 0.4 }, end: (phi) => 0.9 + 2.4 * smooth(0.5, 2.0, Math.abs(wrap(phi - FRONT))), nV: 30 });
};

export const HAIR_COUNT = RECIPES.length;
/** Styles that leave the crown bare: the stud of the head stays visible there. */
const STUD = new Set([7, 13, 41, 42]);

/** Builds a hairstyle in head space. Returns { group, materials } (materials are owned by the caller and disposed with the hair). */
export function buildHair(style, color) {
  const id = RECIPES[style] ? style : 0;
  let parts = SHAPES.get(id);
  if (!parts) { const b = createBuilder(); RECIPES[id](b); parts = b.finish(); SHAPES.set(id, parts); }
  const group = new THREE.Group();
  group.name = 'Hair';
  const materials = parts.map(([key, geo]) => {
    const m = hairMaterial(key, color);
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
    return m;
  });
  return { group, materials, showStud: STUD.has(id) };
}
