const { splitAvoiding, criteriaGap, goalkeeperOf, splitSubs } = require('./teamSplit');
const { randomTeams } = require('../../api/_lib/lineupImage');

// four players of one tier: two shooters (ids a, b) and two passers (c, d). Even teams take one of each.
const specs = [['a', 5, 1], ['b', 5, 1], ['c', 1, 5], ['d', 1, 5]];
const mixed = (teams) => teams.every((t) => t.filter((id) => id < 'c').length === 1);

test('web split spreads each voted criterion, not only the tier', () => {
  const players = specs.map(([id, shoot, pass]) => ({ id, tier: 3, rank: { all: { n: 3, avg: 3 }, shoot: { n: 3, avg: shoot }, pass: { n: 3, avg: pass } } }));
  for (let i = 0; i < 20; i++) {
    const teams = splitAvoiding(players, 2, []);
    expect(criteriaGap(teams)).toBe(0);
    expect(mixed(teams.map((t) => t.map((m) => m.id)))).toBe(true);
  }
});

test('bot /rollteam spreads each voted criterion, not only the tier', () => {
  const votes = (shoot, pass) => Object.fromEntries(['x', 'y', 'z'].map((v) => [v, { shoot, pass }]));
  const members = specs.map(([id, shoot, pass]) => ({ id, name: id, tier: 3, rankVotes: votes(shoot, pass) }));
  const match = { id: 'm', date: '2030-01-01T17:00', teams: [['a', 'b'], ['c', 'd']] };
  for (let i = 0; i < 20; i++) expect(mixed(randomTeams({ members, matches: [match] }, match))).toBe(true);
});

test('the best voted GK of each team goes in goal, unless someone likes keeping', () => {
  const m = (id, gk, keeper) => ({ id, tier: 3, keeper, rank: { gk: { n: 3, avg: gk } } });
  expect(goalkeeperOf([m('a', 1), m('b', 4), m('c', 2)]).id).toBe('b');
  expect(goalkeeperOf([m('a', 1, true), m('b', 4)]).id).toBe('a');
  expect(goalkeeperOf([{ id: 'x', tier: 3 }])).toBe(undefined);
  // an S player keeps goal only when there is nobody else (or they like keeping)
  const star = { ...m('s', 5), tier: 5 };
  expect(goalkeeperOf([star, m('b', 2)]).id).toBe('b');
  expect(goalkeeperOf([star]).id).toBe('s');
  expect(goalkeeperOf([{ ...star, keeper: true }, m('b', 2)]).id).toBe('s');

  const members = [1, 1, 1, 1, 5].map((gk, i) => ({ id: `p${i}`, name: `p${i}`, tier: 3, rankVotes: Object.fromEntries(['x', 'y', 'z'].map((v) => [v, { gk }])) }));
  const members10 = [...members, ...members.map((p) => ({ ...p, id: `q${p.id}`, name: `q${p.id}` }))];
  const match = { id: 'm', date: '2030-01-01T17:00', teams: [members10.slice(0, 5).map((p) => p.id), members10.slice(5).map((p) => p.id)] };
  randomTeams({ members: members10, matches: [match] }, match).forEach((t) => expect(t[4].endsWith('p4')).toBe(true));
});

test('two runners and two walkers are shared, not traded for four joggers of the same total', () => {
  const m = (id, stamina) => ({ id, tier: 3, rank: { all: { n: 3, avg: 3 }, stamina: { n: 3, avg: stamina } } });
  const players = [m('r1', 5), m('r2', 5), m('w1', 1), m('w2', 1), m('j1', 3), m('j2', 3), m('j3', 3), m('j4', 3)];
  const runners = (team) => team.filter((p) => p.id.startsWith('r')).length;
  for (let i = 0; i < 20; i++) splitAvoiding(players, 2, []).forEach((t) => expect(runners(t)).toBe(1));
  const [s1, s2] = splitSubs([], [], players.slice(0, 4));
  expect([runners(s1), runners(s2)]).toEqual([1, 1]);
});
