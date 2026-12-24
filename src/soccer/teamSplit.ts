import { Member, Match } from './types';
import { teamPower, FIELD_CRITERIA } from './utils';

export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Splits players into `count` teams so that:
 *  - every tier is spread evenly (e.g. two S players never land on the same team),
 *  - team sizes differ by at most one,
 *  - total strength (sum of tiers) stays as close as possible.
 * Players of the same tier are shuffled first, so "Chia ngẫu nhiên" gives a
 * different but equally fair split each time.
 */
export function splitTeams(players: Member[], count: number, rng: () => number = Math.random): Member[][] {
  const teams: Member[][] = Array.from({ length: count }, () => []);
  if (!players.length || count < 2) return teams;

  const tiers = Array.from(new Set(players.map((p) => p.tier))).sort((a, b) => b - a);
  // Each player goes to the team with the fewest players, then the fewest of
  // this tier, then the lowest total strength; remaining ties are random.
  tiers.forEach((tier) => {
    shuffle(players.filter((p) => p.tier === tier), rng).forEach((player) => {
      const order = shuffle(teams.map((_, i) => i), rng).sort((a, b) =>
        teams[a].length - teams[b].length
        || teams[a].filter((m) => m.tier === tier).length - teams[b].filter((m) => m.tier === tier).length
        || teamPower(teams[a]) - teamPower(teams[b]));
      teams[order[0]].push(player);
    });
  });

  // Then swap players between teams while it narrows the strength gap,
  // never letting any tier become uneven by more than one.
  const spread = () => {
    const powers = teams.map(teamPower);
    return Math.max(...powers) - Math.min(...powers);
  };
  const tiersEven = () => tiers.every((tier) => {
    const counts = teams.map((t) => t.filter((m) => m.tier === tier).length);
    return Math.max(...counts) - Math.min(...counts) <= 1;
  });
  for (let iter = 0; iter < 100; iter++) {
    const current = spread();
    if (current === 0) break;
    let best = { a: -1, i: -1, b: -1, j: -1, value: current };
    for (let a = 0; a < count; a++) {
      for (let b = a + 1; b < count; b++) {
        for (let i = 0; i < teams[a].length; i++) {
          for (let j = 0; j < teams[b].length; j++) {
            const pa = teams[a][i];
            const pb = teams[b][j];
            if (pa.tier === pb.tier) continue;
            teams[a][i] = pb; teams[b][j] = pa;
            const value = spread();
            if (value < best.value && tiersEven()) best = { a, i, b, j, value };
            teams[a][i] = pa; teams[b][j] = pb;
          }
        }
      }
    }
    if (best.a < 0) break;
    const { a, i, b, j } = best;
    [teams[a][i], teams[b][j]] = [teams[b][j], teams[a][i]];
  }
  return teams;
}

const SLACK = 4;   // how far from the evenest split a deal may still be picked (criteria gap points)
const S_TIER = 5;

/**
 * Groups of S players who were on the same team in the latest match with teams before `beforeDate`
 * (a group needs 2+ players). Only players who actually played count when the match lists attendees.
 */
export function lastSTeams(members: Member[], matches: Match[], beforeDate = '9999', excludeId = ''): string[][] {
  const prev = matches
    .filter((m) => m.id !== excludeId && m.date < beforeDate && m.teams.length === 2 && m.teams.some((t) => t.length))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!prev) return [];
  const s = new Set(members.filter((m) => m.tier === S_TIER).map((m) => m.id));
  const played = prev.attendees ? new Set(prev.attendees) : null;
  return prev.teams.map((t) => t.filter((id) => s.has(id) && (!played || played.has(id)))).filter((g) => g.length > 1);
}

/**
 * splitTeams, but one keeper (member.keeper) goes to each team when there are enough, and S players who were teammates last match (`together`, from lastSTeams) are kept apart when possible.
 * Of 200 fair splits, those with the fewest such breaks compete on how even the voted criteria are (criteriaGap); one of the (up to 10) near-evenest is picked, so a re-deal still changes the teams.
 */
export function splitAvoiding(players: Member[], count: number, together: string[][], rng: () => number = Math.random): Member[][] {
  // keepers (like to play in goal) are spread: no team gets two while another has none
  const keepers = (teams: Member[][]) => {
    const k = teams.map((t) => t.filter((m) => m.keeper).length);
    return Math.max(...k) - Math.min(...k) > 1 || (players.filter((m) => m.keeper).length >= count && Math.min(...k) === 0) ? 1000 : 0;
  };
  const repeats = (teams: Member[][]) => keepers(teams) + together.reduce((n, g) => n + teams.reduce((c, t) => {
    const k = g.filter((id) => t.some((m) => m.id === id)).length;
    return c + (k * (k - 1)) / 2;
  }, 0), 0);
  const tried = Array.from({ length: 200 }, () => {
    const teams = splitTeams(players, count, rng);
    return { teams, broken: repeats(teams), gap: criteriaGap(teams), key: teams.map((t) => t.map((m) => m.id).sort().join()).sort().join('|') };
  }).sort((a, b) => a.broken - b.broken || a.gap - b.gap);
  const top = tried.filter((c, i) => c.broken === tried[0].broken && c.gap <= tried[0].gap + SLACK && tried.findIndex((o) => o.key === c.key) === i).slice(0, 10);
  return top[Math.floor(rng() * top.length)].teams;
}

const gkVote = (m: Member) => m.rank?.gk?.avg ?? 0;

/** Who stands in goal: a member who likes it (keeper) first, else the best voted GK who is not an S player (S is wanted outfield). Undefined when nobody is either, so the old slot order applies. */
export function goalkeeperOf(team: Member[]): Member | undefined {
  const want = (m: Member) => (m.keeper ? 100 : 0) + (m.tier < S_TIER ? 10 : 0) + gkVote(m);
  const best = [...team].sort((a, b) => want(b) - want(a))[0];
  return best && (best.keeper || gkVote(best) > 0) ? best : undefined;
}

/**
 * How uneven teams are on the team's vote: the gap of every criterion, plus the gap of the overall score weighted like all of them together.
 * A criterion without enough votes counts as the member's overall score, and that one without votes as the tier.
 * Equal sums are not enough (two runners and two walkers is not four joggers), so stamina and the overall score are also
 * compared player by player: best against best, second against second, and so on.
 */
export function criteriaGap(teams: Member[][]): number {
  const gap = (score: (m: Member) => number) => {
    const sums = teams.map((t) => t.reduce((sum, m) => sum + score(m), 0));
    return Math.max(...sums) - Math.min(...sums);
  };
  const overall = (m: Member) => m.rank?.all?.avg ?? m.tier;
  const pairs = (score: (m: Member) => number) => {
    const ranked = teams.map((t) => t.map(score).sort((a, b) => b - a));
    return ranked[0].slice(0, Math.min(...ranked.map((r) => r.length))).reduce((total, _, i) => {
      const at = ranked.map((r) => r[i]);
      return total + Math.max(...at) - Math.min(...at);
    }, 0);
  };
  const matched = pairs(overall) + pairs((m) => m.rank?.stamina?.avg ?? overall(m));
  const inGoal = teams.map((t) => { const k = goalkeeperOf(t); return k ? gkVote(k) : 0; });
  return FIELD_CRITERIA.reduce((total, [key]) => total + gap(overall) + gap((m) => m.rank?.[key]?.avg ?? overall(m)),
    FIELD_CRITERIA.length * (matched + Math.max(...inGoal) - Math.min(...inGoal)));   // matched players and the two in goal weigh like a whole set of criteria
}

/** The subs halved (sizes differ by at most one) so both whole squads stay as even as criteriaGap can make them: best of 200 shuffles. */
export function splitSubs(team1: Member[], team2: Member[], subs: Member[], rng: () => number = Math.random): [Member[], Member[]] {
  let best: [Member[], Member[]] = [[], []];
  let gap = Infinity;
  for (let i = 0; i < 200; i++) {
    const mixed = shuffle(subs, rng);
    const half = Math.ceil(mixed.length / 2);
    const cut: [Member[], Member[]] = i % 2 ? [mixed.slice(half), mixed.slice(0, half)] : [mixed.slice(0, half), mixed.slice(half)];
    const g = criteriaGap([[...team1, ...cut[0]], [...team2, ...cut[1]]]);
    if (g < gap) { gap = g; best = cut; }
  }
  return best;
}

/** "S×1 A×2 B×5" style summary, strongest first. */
export function tierCounts(team: Member[]): { tier: number; count: number }[] {
  const counts = new Map<number, number>();
  team.forEach((m) => counts.set(m.tier, (counts.get(m.tier) || 0) + 1));
  return Array.from(counts.entries()).sort((a, b) => b[0] - a[0]).map(([tier, count]) => ({ tier, count }));
}
