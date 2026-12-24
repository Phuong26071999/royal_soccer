const { splitAvoiding, criteriaGap } = require('./teamSplit');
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
