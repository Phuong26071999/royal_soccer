const { validateState } = require('../../api/_lib/soccerStore');
const { matchTotals, totalsOf } = require('./utils');

const member = (id, goals = 0, assists = 0) => ({ id, name: id, number: null, tier: 3, goals, assists, avatar: '' });
const match = (id, stats) => ({ id, date: '2026-11-20T19:30', location: 'Sân', note: '', score: '', teams: [], ...(stats ? { stats } : {}) });
const base = (members, matches) => ({ version: 1, updatedAt: null, members, funds: [], venues: [], videos: [], matches });

describe('per-match goals and assists', () => {
  test('totals add every match to the member base', () => {
    const matches = [match('m1', { an: { g: 2, a: 1 } }), match('m2', { an: { g: 1, a: 0 }, binh: { g: 0, a: 3 } }), match('m3')];
    expect(matchTotals(matches, 'an')).toEqual({ goals: 3, assists: 1 });
    expect(totalsOf({ matches }, member('an', 10, 4))).toEqual({ goals: 13, assists: 5 });
    expect(totalsOf({ matches }, member('binh'))).toEqual({ goals: 0, assists: 3 });
  });

  test('server keeps valid stats and drops empty ones', () => {
    const state = base([member('an'), member('binh')], [match('m1', { an: { g: 2, a: 1 }, binh: { g: 0, a: 0 } })]);
    const clean = validateState(state);
    expect(clean.matches[0].stats).toEqual({ an: { g: 2, a: 1 } });
  });

  test('server rejects unknown members and out-of-range numbers', () => {
    expect(() => validateState(base([member('an')], [match('m1', { ghost: { g: 1, a: 0 } })]))).toThrow();
    expect(() => validateState(base([member('an')], [match('m1', { an: { g: 500, a: 0 } })]))).toThrow();
  });
});

describe('shortName', () => {
  const { shortName } = require('./utils');
  test('short names stay as written, long ones put the given name first', () => {
    expect(shortName('Anh Bảy Chọ')).toBe('Anh Bảy Chọ');
    expect(shortName('Phí Võ Quang Vinh')).toBe('Vinh Phí');
    expect(shortName('Cp Cường')).toBe('Cp Cường');
  });
});
