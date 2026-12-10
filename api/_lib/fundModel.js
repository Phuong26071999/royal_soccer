'use strict';

/**
 * One shared fund account (no more "fund rounds").
 *
 *   state.deposits   every payment a member made: { id, memberId, amount, month: 'YYYY-MM', at?: ISO time, note? }
 *                    (payments imported from the old fund rounds have no `at`: only their month is known)
 *   state.pending    members who said on Zalo that they paid and wait for the admin: { id, memberId, amount, month, at }
 *   state.expenses   group expenses taken from the fund
 *   state.fundFee    default monthly fee, used when a member's payment amount is not given
 *
 * Older saves have `state.funds` (a list of rounds with payments by month); migrate() turns them into the fields above
 * without losing anything: each paid month becomes one deposit of that round's fee.
 * fundView() builds the old "one open fund" shape so the read-only code (bot answers, reminders) keeps working.
 */

const FEE_DEFAULT = 100000;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** "YYYY-MM" (Vietnam time, UTC+7) of a timestamp. */
const monthOfTime = (iso) => new Date(Date.parse(iso) + 7 * 3600 * 1000).toISOString().slice(0, 7);

const list = (v) => (Array.isArray(v) ? v : []);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40);

/** Old save (funds) -> new fields. A state that already has `deposits` only loses its leftover `funds`. */
function migrate(state) {
  if (!state || typeof state !== 'object') return state;
  const { funds, fund, ...rest } = state;
  if (Array.isArray(rest.deposits)) {
    return {
      ...rest,
      deposits: rest.deposits,
      pending: list(rest.pending),
      expenses: list(rest.expenses),
      fundFee: Number.isInteger(rest.fundFee) && rest.fundFee >= 0 ? rest.fundFee : FEE_DEFAULT,
    };
  }
  const rounds = list(funds).length ? list(funds) : (fund && typeof fund === 'object' ? [fund] : []);
  const deposits = [];
  const pending = [];
  const expenses = [];
  const seenExpense = new Set();
  const used = new Set();
  const uniq = (base) => { let k = base; let n = 2; while (used.has(k)) k = `${base}-${n++}`.slice(0, 40); used.add(k); return k; };
  const sorted = [...rounds].sort((a, b) => String(a.startDate || '').localeCompare(String(b.startDate || '')));
  sorted.forEach((f, fi) => {
    const fee = Number.isInteger(f.fee) && f.fee >= 0 ? f.fee : FEE_DEFAULT;
    Object.keys(f.payments || {}).sort().forEach((month) => {
      if (!MONTH.test(month)) return;
      [...new Set(list(f.payments[month]))].forEach((memberId) => {
        deposits.push({ id: uniq(slug(`d-${fi}-${month}-${memberId}`)), memberId, amount: fee, month });
      });
    });
    Object.keys(f.pending || {}).sort().forEach((month) => {
      if (!MONTH.test(month)) return;
      [...new Set(list(f.pending[month]))].forEach((memberId) => {
        if (deposits.some((d) => d.memberId === memberId && d.month === month)) return;
        pending.push({ id: uniq(slug(`p-${fi}-${month}-${memberId}`)), memberId, amount: fee, month });
      });
    });
    list(f.expenses).forEach((e) => { if (e && !seenExpense.has(e.id)) { seenExpense.add(e.id); expenses.push(e); } });
  });
  const current = [...sorted].reverse().find((f) => f.status !== 'closed') || sorted[sorted.length - 1];
  const fundFee = current && Number.isInteger(current.fee) && current.fee > 0 ? current.fee : FEE_DEFAULT;
  return { ...rest, deposits, pending, expenses, fundFee };
}

const sum = (items, key) => items.reduce((s, x) => s + (Number(x[key]) || 0), 0);

/** The old read-only shape: one open fund with `payments`/`pending` by month (for the bot's answers and reminders). */
function fundView(state) {
  const s = migrate(state) || {};
  const byMonth = (items) => {
    const out = {};
    list(items).forEach((x) => { (out[x.month] = out[x.month] || []); if (!out[x.month].includes(x.memberId)) out[x.month].push(x.memberId); });
    return out;
  };
  const months = list(s.deposits).map((d) => d.month).sort();
  return {
    id: 'quy-chung',
    name: 'Quỹ chung',
    startDate: months.length ? `${months[0]}-01` : '2000-01-01',
    status: 'open',
    fee: s.fundFee ?? FEE_DEFAULT,
    payments: byMonth(s.deposits),
    pending: byMonth(s.pending),
    expenses: list(s.expenses),
    deposited: sum(list(s.deposits), 'amount'),
    depositCount: list(s.deposits).length,
  };
}

/** Ids of the members who paid in `month` ("YYYY-MM"). */
const paidIds = (state, month) => new Set(list(state.deposits).filter((d) => d.month === month).map((d) => d.memberId));

module.exports = { FEE_DEFAULT, MONTH, monthOfTime, migrate, fundView, paidIds };
