import { CharacterLook } from './types';

/** What the 3D player is built from. */
export interface PlayerOpts {
  look: CharacterLook;
  /** Kit colour. */
  color: string;
  crestSrc?: string;
  number: number | null;
  name?: string;
}

/** Club crests are served from our own origin (/api/crest) so WebGL may use them as textures. */
export const crestSrcFor = (crest?: string): string | undefined => {
  if (!crest) return undefined;
  const id = crest.match(/crests\.football-data\.org\/(\d+)\.png$/)?.[1];
  return id ? `/api/crest?id=${id}` : crest;
};

// three.js is only downloaded when a "Nhân vật" card or the 3D viewer is shown.
export const loadCharacter3d = () => import('./character3d');
if (process.env.NODE_ENV !== 'production') (window as unknown as { __sc3dlib?: unknown }).__sc3dlib = loadCharacter3d; // dev-only hook for manual checks

/**
 * Warm up in the background once the page is idle (not on slow / data-saver connections), so the 3D engine is already downloaded
 * and compiled when a member card or the character studio is opened.
 */
const conn = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
if (typeof window !== 'undefined' && !(conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '')))) {
  const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  const warm = () => { loadCharacter3d().then((lib) => lib.warmUp()).catch(() => undefined); };
  if (idle) idle(warm, { timeout: 4000 }); else window.setTimeout(warm, 2500);
}

const cache = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();

const keyOf = (o: PlayerOpts, x: StillExtra) => JSON.stringify([o.look, o.color, o.crestSrc || '', o.number, x.pose || '', x.platform || '', x.trophy ? 1 : 0, x.ball === false ? 0 : 1, x.straight ? 1 : 0]);

/** Optional pose and base (platform) of a card picture: the same ones the 3D viewer shows. */
export interface StillExtra { pose?: string; platform?: string; trophy?: boolean; /** false = no football (default true) */ ball?: boolean; /** true = facing the camera, no ground shadow (podium) */ straight?: boolean }

/** Still image of the 3D player (cached). Renders one after another on a shared WebGL context. null when 3D is unavailable. */
export function snapshotOf(opts: PlayerOpts, extra: StillExtra = {}): Promise<string | null> {
  const key = keyOf(opts, extra);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const job = queue.then(async () => {
    const again = cache.get(key);
    if (again) return again;
    const lib = await loadCharacter3d();
    const url: string = await lib.snapshot({ ...opts, name: undefined }, { pose: extra.pose || 'idle', platform: extra.platform || '', focus: undefined, trophy: Boolean(extra.trophy), ball: extra.ball !== false, shadow: !extra.straight, ...(extra.straight ? { yaw: 0 } : {}), ...(extra.platform ? { width: 400, height: 400 } : extra.trophy ? { width: 420, height: 520 } : {}) });
    cache.set(key, url);
    return url;
  });
  queue = job.catch(() => undefined);
  return job.catch(() => null);
}

/* ---------- option thumbnails: real renders of the 3D options ---------- */

export type ThumbKind = 'hair' | 'face' | 'jersey' | 'shorts' | 'socks' | 'boots' | 'pose';

/** Fields of the look that change how a thumbnail of that kind looks (the rest never invalidates the cache). */
function relevant(kind: ThumbKind, o: PlayerOpts, patch: Partial<CharacterLook>): unknown[] {
  const l = { ...o.look, ...patch };
  switch (kind) {
    case 'hair': return [l.hair, l.skin, l.hairColor];
    case 'face': return [l.face, l.skin, l.eyeColor, l.hairColor];
    case 'jersey': return [l.jersey, l.primary || o.color, l.secondary, l.accent, l.collar, l.skin, o.crestSrc, o.number];
    case 'shorts': return [l.shorts, l.primary || o.color, l.accent];
    case 'socks': return [l.socks, l.primary || o.color, l.secondary];
    case 'boots': return [l.boots, l.secondary, l.primary || o.color];
    default: { const { pose, platform, env, ...body } = l; void pose; void platform; void env; return [body, o.color, o.crestSrc, o.number]; } // the stage never changes a pose picture
  }
}

const FOCUS_OF: Record<ThumbKind, string | undefined> = { hair: 'head', face: 'head', jersey: 'torso', shorts: 'legs', socks: 'socks', boots: 'boots', pose: undefined };

/**
 * A small picture of one option (hairstyle, expression, jersey, shorts, socks, boots, pose) rendered by the same 3D engine
 * with the current look; `patch` is what that option changes. `extra` sets the pose and the moment of the animation.
 */
export function thumbOf(kind: ThumbKind, id: string | number, opts: PlayerOpts, patch: Partial<CharacterLook> = {}, extra: { pose?: string; time?: number } = {}): Promise<string | null> {
  const key = JSON.stringify([kind, id, relevant(kind, opts, patch), extra]);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const look: CharacterLook = { ...opts.look, ...patch };
  if (kind === 'hair') Object.assign(look, { face: 0, glasses: 0, tattoo: 0 });
  if (kind === 'face') Object.assign(look, { hair: 7, glasses: 0, tattoo: 0 });
  const job = queue.then(async () => {
    const again = cache.get(key);
    if (again) return again;
    const lib = await loadCharacter3d();
    const tall = kind === 'pose';
    const url: string = await lib.renderStill({ ...opts, look, name: undefined }, {
      width: tall ? 150 : 176, height: tall ? 220 : 176, yaw: kind === 'hair' ? 0.62 : kind === 'jersey' ? 0.25 : kind === 'boots' ? 0.7 : kind === 'pose' ? 0.45 : 0.4,
      pose: extra.pose || 'idle', time: extra.time || 0, focus: FOCUS_OF[kind], ball: kind === 'pose',
    });
    cache.set(key, url);
    return url;
  });
  queue = job.catch(() => undefined);
  return job.catch(() => null);
}
