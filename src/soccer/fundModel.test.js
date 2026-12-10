const { migrate, fundView } = require('../../api/_lib/fundModel');
const { validateState } = require('../../api/_lib/soccerStore');

const members = ['a', 'b'].map((id) => ({ id, name: id.toUpperCase(), number: null, tier: 3, goals: 0, avatar: '' }));
const legacy = () => ({
  version: 3, members, matches: [], venues: [], videos: [],
  funds: [
    { id: 'f1', name: 'Quỹ 1', startDate: '2026-09-01', status: 'closed', closedAt: '2026-10-31', fee: 50000, payments: { '2026-09': ['a'], '2026-10': ['a', 'b'] }, expenses: [{ id: 'e1', date: '2026-09-05', note: 'Sân', amount: 100000 }] },
    { id: 'f2', name: 'Quỹ 2', startDate: '2026-11-01', status: 'open', fee: 100000, payments: { '2026-11': ['a'] }, pending: { '2026-11': ['b'], '2026-12': ['b'] }, expenses: [{ id: 'e2', date: '2026-11-05', note: 'Nước', amount: 20000 }] },
  ],
});

describe('fund account (no more fund rounds)', () => {
  it('turns the old fund rounds into one deposit per paid month, keeping every amount', () => {
    const s = migrate(legacy());
    expect(s.funds).toBeUndefined();
    expect(s.deposits.map((d) => [d.memberId, d.month, d.amount])).toEqual([
      ['a', '2026-09', 50000], ['a', '2026-10', 50000], ['b', '2026-10', 50000], ['a', '2026-11', 100000],
    ]);
    expect(s.deposits.every((d) => !d.at)).toBe(true);
    expect(s.expenses.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(s.fundFee).toBe(100000);
    expect(s.pending.map((p) => [p.memberId, p.month])).toEqual([['b', '2026-11'], ['b', '2026-12']]);
  });

  it('is safe to run twice and does not bring back deleted payments from a stale funds list', () => {
    const once = migrate(legacy());
    expect(migrate(once)).toEqual(once);
    const trimmed = { ...once, deposits: once.deposits.slice(1), funds: legacy().funds };
    expect(migrate(trimmed).deposits).toHaveLength(3);
  });

  it('the saved data validates and keeps the exact time of a payment', () => {
    const s = migrate(legacy());
    s.deposits.push({ id: 'new1', memberId: 'b', amount: 75000, month: '2000-01', at: '2026-12-01T13:05:00.000Z', note: 'CK' });
    const clean = validateState(s);
    const added = clean.deposits.find((d) => d.id === 'new1');
    expect(added).toMatchObject({ month: '2026-12', at: '2026-12-01T13:05:00.000Z', amount: 75000, note: 'CK' });
    expect(() => validateState({ ...s, deposits: [{ id: 'x', memberId: 'ghost', amount: 1, month: '2026-12' }] })).toThrow();
    expect(() => validateState({ ...s, deposits: [{ id: 'x', memberId: 'a', amount: -5, month: '2026-12' }] })).toThrow();
  });

  it('the bot view shows who paid each month and what was collected', () => {
    const v = fundView(legacy());
    expect(v.payments).toEqual({ '2026-09': ['a'], '2026-10': ['a', 'b'], '2026-11': ['a'] });
    expect(v.deposited).toBe(250000);
    expect(v.fee).toBe(100000);
  });
});
