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

const cache = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();

const keyOf = (o: PlayerOpts) => JSON.stringify([o.look, o.color, o.crestSrc || '', o.number]);

/** Still image of the 3D player (cached). Renders one after another on a shared WebGL context. null when 3D is unavailable. */
export function snapshotOf(opts: PlayerOpts): Promise<string | null> {
  const key = keyOf(opts);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const job = queue.then(async () => {
    const again = cache.get(key);
    if (again) return again;
    const lib = await loadCharacter3d();
    const url: string = await lib.snapshot({ ...opts, name: undefined }, { focus: 'upper' });
    cache.set(key, url);
    return url;
  });
  queue = job.catch(() => undefined);
  return job.catch(() => null);
}
