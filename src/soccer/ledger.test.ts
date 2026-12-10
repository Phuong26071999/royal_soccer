import { depositWhen, fundSummary, matchCostTotal, matchShare, memberLedger, paidInMonth, participantsOf, vnMonthOf } from './utils';
import { Deposit, Match, Member, SoccerState } from './types';

const member = (id: string): Member => ({ id, name: id, number: null, tier: 3, goals: 0, avatar: '' });
const match = (over: Partial<Match> = {}): Match => ({ id: 'm1', date: '2026-11-20T19:30', location: 'Sân A', note: '', score: '', teams: [], ...over });
const dep = (id: string, memberId: string, amount: number, month: string, at?: string): Deposit => ({ id, memberId, amount, month, ...(at ? { at } : {}) });
/** payments = month -> member ids who paid the usual 100.000 that month */
const state = (matches: Match[], payments: Record<string, string[]> = {}, deposits: Deposit[] = Object.entries(payments).flatMap(([month, ids]) => ids.map((id) => dep(`${month}-${id}`, id, 100000, month)))): SoccerState => ({
  version: 1,
  updatedAt: null,
  members: ['a', 'b', 'c', 'd'].map(member),
  deposits,
  pending: [],
  expenses: [],
  fundFee: 100000,
  matches,
  venues: [],
  videos: [],
});

describe('match attendance and cost split', () => {
  it('uses the explicit attendee list, else everyone placed in a team', () => {
    expect(participantsOf(match({ teams: [['a', 'b'], ['c']] })).sort()).toEqual(['a', 'b', 'c']);
    expect(participantsOf(match({ teams: [['a', 'b']], attendees: ['d'] }))).toEqual(['d']);
  });

  it('splits the total evenly between attendees', () => {
    const m = match({ attendees: ['a', 'b', 'c', 'd'], costs: [{ id: 'x', note: 'Sân', amount: 200000 }, { id: 'y', note: 'Nước', amount: 60000 }] });
    expect(matchCostTotal(m)).toBe(260000);
    expect(matchShare(m)).toBe(65000);
  });

  it('charges nothing without attendees or costs', () => {
    expect(matchShare(match({ attendees: [], costs: [{ id: 'x', note: '', amount: 1000 }] }))).toBe(0);
    expect(matchShare(match({ attendees: ['a'] }))).toBe(0);
  });

  it('deducts the share from the amount paid into the fund (100k paid, 65k match -> 35k left)', () => {
    const m = match({ attendees: ['a', 'b', 'c', 'd'], costs: [{ id: 'x', note: '', amount: 260000 }] });
    const ledger = memberLedger(state([m], { '2026-11': ['a'] }), 'a');
    expect(ledger.contributed).toBe(100000);
    expect(ledger.spent).toBe(65000);
    expect(ledger.balance).toBe(35000);
    expect(ledger.history).toHaveLength(1);
  });

  it('shows a negative balance for someone who has not paid, and ignores matches they skipped', () => {
    const m1 = match({ attendees: ['a', 'b'], costs: [{ id: 'x', note: '', amount: 100000 }] });
    const m2 = match({ id: 'm2', date: '2026-11-27T19:30', attendees: ['a'], costs: [{ id: 'y', note: '', amount: 40000 }] });
    const b = memberLedger(state([m1, m2]), 'b');
    expect(b.spent).toBe(50000);
    expect(b.balance).toBe(-50000);
    expect(b.history).toHaveLength(1);
    const a = memberLedger(state([m1, m2]), 'a');
    expect(a.history.map((e) => e.match.id)).toEqual(['m2', 'm1']);
  });

  it('adds up every payment, whatever its amount, and lists them newest first', () => {
    const st = state([], {}, [
      dep('d1', 'a', 100000, '2026-10'),
      dep('d2', 'a', 100000, '2026-11', '2026-11-03T09:30:00.000Z'),
      dep('d3', 'a', 50000, '2026-12', '2026-12-01T13:05:00.000Z'),
      dep('d4', 'b', 50000, '2026-12'),
    ]);
    const ledger = memberLedger(st, 'a');
    expect(ledger.contributed).toBe(250000);
    expect(ledger.deposits.map((d) => d.id)).toEqual(['d3', 'd2', 'd1']);
    expect(memberLedger(st, 'b').contributed).toBe(50000);
  });
});

describe('fund account', () => {
  it('shows the date and time (Vietnam time) of a payment, and only the month for old imported ones', () => {
    expect(depositWhen(dep('x', 'a', 1, '2026-12', '2026-12-01T13:05:00.000Z'))).toMatchObject({ date: '01/12/2026', time: '20:05' });
    expect(depositWhen(dep('y', 'a', 1, '2026-11', '2026-11-30T20:00:00.000Z'))).toMatchObject({ date: '01/12/2026', time: '03:00' });
    expect(depositWhen(dep('z', 'a', 1, '2026-11'))).toMatchObject({ date: 'Tháng 11/2026', time: '' });
    expect(vnMonthOf('2026-11-30T20:00:00.000Z')).toBe('2026-12');
  });

  it('totals what was collected, spent and what is left', () => {
    const st = state([], {}, [dep('d1', 'a', 100000, '2026-11'), dep('d2', 'b', 100000, '2026-11'), dep('d3', 'a', 100000, '2026-12')]);
    st.expenses = [{ id: 'e', date: '2026-11-05', note: 'Sân', amount: 120000 }];
    expect(fundSummary(st)).toEqual({ count: 3, totalIn: 300000, totalOut: 120000, balance: 180000 });
  });

  it('knows who paid in a month', () => {
    const st = state([], {}, [dep('d1', 'a', 100000, '2026-11')]);
    expect(paidInMonth(st, 'a', '2026-11')).toBe(true);
    expect(paidInMonth(st, 'a', '2026-12')).toBe(false);
    expect(paidInMonth(st, 'b', '2026-11')).toBe(false);
  });
});
