const store = require('../../api/_lib/soccerStore');

const member = { id: 'kane', name: 'Kane', number: 9, tier: 3, goals: 0, avatar: '' };
const vote = (m, voter, tier, key = 'iq') => store.applyRankVote(m, { voter, tier, key });

describe('rank votes', () => {
  const all4 = (m, voter, tiers) => ['stamina', 'iq', 'shoot', 'pass', 'defend', 'build', 'skill'].reduce((acc, key, i) => vote(acc, voter, tiers[i] || tiers[0], key), m);
  it('one score per criterion, changeable, 0 takes it back, never for yourself, the official tier stays', () => {
    let m = vote(vote(member, 'a', 5), 'a', 4);
    expect(m.rankVotes).toEqual({ a: { iq: 4 } });
    expect(m.tier).toBe(3);
    expect(vote(m, 'a', 0).rankVotes).toBeUndefined();
    expect(() => vote(member, 'kane', 5)).toThrow();
    expect(() => vote(member, 'a', 6)).toThrow();
    expect(() => vote(member, 'a', 5, 'all')).toThrow(); // the overall rank is never voted by hand
  });
  it('the overall rank only comes out once every criterion is scored', () => {
    let m = ['stamina', 'iq', 'shoot', 'pass', 'defend', 'build', 'gk'].reduce((acc, key) => vote(acc, 'a', 4, key), member);
    expect(store.hideRankVotes(m, 'a').rank.all).toBeUndefined();
    m = vote(m, 'a', 5, 'skill');
    expect(store.hideRankVotes(m, 'a').rank.all).toEqual({ n: 1, mine: 4 });
  });
  it('who voted what never leaves the server; the average only from 3 votes', () => {
    let m = all4(all4(member, 'a', [5, 5, 5, 5]), 'b', [4, 4, 4, 4]);
    expect(store.hideRankVotes(m, 'a').rank.all).toEqual({ n: 2, mine: 5 });
    m = all4(m, 'c', [3, 3, 3, 3]);
    const out = store.hideRankVotes(m);
    expect(out.rank.all).toEqual({ n: 3, avg: 4 });
    expect(out.rankVotes).toBeUndefined();
  });
  it('from 3 complete votes the average becomes the rank on the card; below that the admin rank stands', () => {
    let m = all4(all4(member, 'a', [5, 5, 5, 5]), 'b', [5, 5, 5, 5]);
    expect(m.tier).toBe(3);
    m = all4(m, 'c', [4, 4, 4, 4]);
    expect(m.tier).toBe(5); // 4.67
  });
  it('a full save from the page keeps the stored votes and ignores sent ones', () => {
    const stored = vote(member, 'a', 5);
    const forged = { ...store.hideRankVotes(stored), rankVotes: { z: { iq: 1 } } };
    expect(store.keepServerFields({ members: [forged] }, { members: [stored] }).members[0].rankVotes).toEqual({ a: { iq: 5 } });
    expect(store.removeVotesBy({ members: [stored] }, 'a').state.members[0].rankVotes).toEqual({});
  });
});

it('a stored tier that no longer matches the votes is corrected on load', () => {
  const { votedTier } = require('../../api/_lib/soccerStore');
  const five = { stamina: 5, iq: 5, shoot: 5, pass: 5, defend: 5, build: 5, skill: 5, gk: 1 };
  expect(votedTier({ id: 'm', tier: 2, rankVotes: { a: five, b: five, c: five } }).tier).toBe(5);
  expect(votedTier({ id: 'm', tier: 2, rankVotes: { a: five, b: five } }).tier).toBe(2);
});

it('rounds the overall rank once, not voter by voter', () => {
  const { votedTier } = require('../../api/_lib/soccerStore');
  // every voter averages 24/7 = 3.43 (would round to B each), two others 26/7 = 3.71: together 3.57 = A
  const low = { stamina: 4, iq: 4, shoot: 4, pass: 3, defend: 3, build: 3, skill: 3 };
  const high = { stamina: 4, iq: 4, shoot: 4, pass: 4, defend: 4, build: 3, skill: 3 };
  expect(votedTier({ tier: 3, rankVotes: { a: low, b: low, c: high, d: high } }).tier).toBe(4);
});
