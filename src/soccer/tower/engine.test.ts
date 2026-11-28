import { newGame, start, drop, step, height, unstableFloor, speedAt, MODES, Game, WORLD_W } from './engine';

const seeded = () => 0.5;

/** Park the moving floor at x, release it, and run until it lands. */
function place(g: Game, x: number) {
  g.moving.x = x;
  drop(g);
  for (let i = 0; i < 200 && g.falling; i++) step(g, 1 / 60);
}

describe('tower engine', () => {
  const fresh = () => { const g = newGame(seeded); start(g); return g; };

  test('perfect drop keeps width, scores combo', () => {
    const g = fresh();
    const base = g.floors[0];
    place(g, base.x + 2);
    expect(height(g)).toBe(1);
    expect(g.floors[1].w).toBe(base.w);
    expect(g.floors[1].perfect).toBe(true);
    place(g, g.floors[1].x);
    expect(g.combo).toBe(2);
  });

  test('overhang is cut off and falls as debris', () => {
    const g = fresh();
    const base = g.floors[0];
    place(g, base.x + 40);
    expect(g.floors[1].w).toBeCloseTo(base.w - 40);
    expect(g.debris.length).toBe(1);
    expect(g.combo).toBe(0);
  });

  test('missing entirely ends the game', () => {
    const g = fresh();
    place(g, WORLD_W);
    expect(g.phase).toBe('over');
    expect(g.over).toBe('miss');
  });

  test('load centre outside a floor topples the tower', () => {
    const floors = [
      { x: 100, w: 100, style: 0, perfect: false },
      { x: 100, w: 20, style: 1, perfect: false },
      { x: 100, w: 20, style: 2, perfect: false },
    ];
    // centre of the two top floors is x=110, still inside the base [100,200]
    expect(unstableFloor(floors)).toBe(-1);
    floors[1].x = 90; floors[2].x = 80;   // centre 90-ish, now left of the base
    expect(unstableFloor(floors)).toBe(0);
  });

  test('speed rises with height', () => {
    expect(speedAt(20)).toBeGreaterThan(speedAt(0));
    expect(speedAt(500)).toBeLessThanOrEqual(430);
  });

  test('modes: harder = narrower start, faster, stricter perfect', () => {
    const e = newGame(seeded, 'easy');
    const h = newGame(seeded, 'hard');
    expect(e.floors[0].w).toBeGreaterThan(h.floors[0].w);
    expect(speedAt(10, 'hard')).toBeGreaterThan(speedAt(10, 'easy'));
    expect(MODES.hard.perfectPx).toBeLessThan(MODES.easy.perfectPx);
    start(h);
    place(h, h.floors[0].x + 4);   // 4px off: perfect on easy/normal, only a trim on hard
    expect(h.floors[1].perfect).toBe(false);
  });
});
