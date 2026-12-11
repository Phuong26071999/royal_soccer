import React, { useEffect, useMemo, useState } from 'react';
import { Expense, Member, PendingPayment, SoccerState } from '../types';
import { LOW_BALANCE, depositWhen, formatMoney, fundSummary, matchCostTotal, memberLedger, monthLabel, paidInMonth, randomId } from '../utils';
import Avatar from './Avatar';
import MoneyInput from './MoneyInput';

interface Props {
  state: SoccerState;
  /** True once the fund is unlocked with the PIN. */
  isAdmin: boolean;
  lockState: 'locked' | 'unlocked' | 'disabled';
  onUnlock: () => void;
  onLock: () => void;
  /** One more payment of a member (at = ISO time). */
  onAddDeposit: (memberId: string, amount: number, at: string, note: string) => void;
  onRemoveDeposit: (depositId: string) => void;
  /** Admin confirms (or rejects) a member who said on Zalo that they paid. */
  onConfirmPending: (pendingId: string) => void;
  onRejectPending: (pendingId: string) => void;
  onSetFee: (fee: number) => void;
  onAddExpense: (expense: Expense) => void;
  onRemoveExpense: (id: string) => void;
  /** Posts the unpaid-members reminder to the Zalo group (the parent reports the result). */
  onRemind: () => Promise<void>;
}

const pad = (n: number) => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** Value of a datetime-local input for "now". */
const nowLocal = () => {
  const d = new Date();
  return `${today()}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fmtDate = (value?: string) => (value ? value.split('-').reverse().join('/') : '');

/* ---------- one member: every payment, with date, time and amount ---------- */

const MemberFundDialog = ({ member, state, isAdmin, onClose, onAdd, onRemove }: {
  member: Member; state: SoccerState; isAdmin: boolean; onClose: () => void;
  onAdd: (amount: number, at: string, note: string) => void; onRemove: (depositId: string) => void;
}) => {
  const ledger = memberLedger(state, member.id);
  const [amount, setAmount] = useState(state.fundFee);
  const [when, setWhen] = useState(nowLocal);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount) { setError('Nhập số tiền lớn hơn 0.'); return; }
    const time = new Date(when);
    if (!when || Number.isNaN(time.getTime())) { setError('Chọn ngày giờ đóng quỹ.'); return; }
    onAdd(amount, time.toISOString(), note.trim().slice(0, 120));
    setNote('');
    setWhen(nowLocal());
    setError('');
  };

  return (
    <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sc-dialog sc-fund-dialog" role="dialog" aria-modal="true" aria-labelledby="sc-fundm-title">
        <button type="button" className="sc-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        <div className="sc-fundm-head">
          <Avatar member={member} size={52} />
          <div>
            <h2 id="sc-fundm-title">{member.name}</h2>
            <p className="sc-muted">
              {member.number !== null && member.number !== undefined ? `Áo số ${member.number}` : 'Chưa có số áo'}
              {member.zaloName ? ` · Zalo: ${member.zaloName}` : ''}
            </p>
          </div>
        </div>

        <div className="sc-ledger-sum">
          <div><small>Đã đóng quỹ</small><b className="paid">{formatMoney(ledger.contributed)}</b><span>{ledger.deposits.length} lượt đóng</span></div>
          <div><small>Chi phí các buổi đá</small><b className="spent">{formatMoney(ledger.spent)}</b><span>{ledger.history.length} buổi</span></div>
          <div className={ledger.balance < 0 ? 'neg' : 'pos'}>
            <small>{ledger.balance < 0 ? 'Còn nợ' : 'Còn lại'}</small><b>{formatMoney(Math.abs(ledger.balance))}</b><span>{ledger.balance < 0 ? 'cần đóng thêm' : 'trong quỹ'}</span>
          </div>
        </div>

        <h3 className="sc-fundm-title">Lịch sử đóng quỹ</h3>
        {ledger.deposits.length ? (
          <div className="sc-table-wrap sc-deposit-table">
            <table className="sc-fund-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Ngày</th>
                  <th scope="col">Giờ</th>
                  <th scope="col">Ghi chú</th>
                  <th scope="col" className="num">Số tiền</th>
                  {isAdmin && <th scope="col"><span className="sc-sr">Xóa</span></th>}
                </tr>
              </thead>
              <tbody>
                {ledger.deposits.map((d, i) => {
                  const w = depositWhen(d);
                  return (
                    <tr key={d.id} className="static">
                      <td className="muted">{i + 1}</td>
                      <td><b>{w.date}</b></td>
                      <td>{w.time || <span className="sc-muted">không rõ (dữ liệu cũ)</span>}</td>
                      <td className="sc-muted">{d.note || '–'}</td>
                      <td className="num sc-ok-text">+{formatMoney(d.amount)}</td>
                      {isAdmin && (
                        <td className="num">
                          <button type="button" className="sc-icon-btn" aria-label={`Xóa lần đóng ${formatMoney(d.amount)} ngày ${w.date}`}
                            onClick={() => window.confirm(`Xóa lần đóng ${formatMoney(d.amount)} (${w.date}${w.time ? ` ${w.time}` : ''}) của ${member.name}?`) && onRemove(d.id)}>
                            <i className="bx bx-trash"></i>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>Tổng đã đóng</td>
                  <td className="num sc-ok-text">{formatMoney(ledger.contributed)}</td>
                  {isAdmin && <td></td>}
                </tr>
              </tfoot>
            </table>
          </div>
        ) : <p className="sc-muted">Chưa có lần đóng quỹ nào.</p>}

        {isAdmin && (
          <form className="sc-expense-form sc-deposit-form" onSubmit={submit} noValidate>
            <label><span>Ngày giờ</span><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
            <label><span>Số tiền (đ)</span><MoneyInput value={amount} placeholder="100.000" onChange={(v) => { setAmount(v); setError(''); }} /></label>
            <label className="sc-grow"><span>Ghi chú</span><input value={note} maxLength={120} placeholder="Chuyển khoản, tiền mặt..." onChange={(e) => setNote(e.target.value)} /></label>
            <button type="submit" className="sc-btn"><i className="bx bx-plus" aria-hidden="true"></i>Ghi nhận đóng quỹ</button>
            {error && <small className="sc-error" role="alert">{error}</small>}
          </form>
        )}
      </div>
    </div>
  );
};

/* ---------- members who said (on Zalo) that they paid ---------- */

interface WaitingItem { pending: PendingPayment; member: Member }

const WaitingDialog = ({ items, onClose, onConfirm, onReject }: {
  items: WaitingItem[]; onClose: () => void; onConfirm: (id: string) => void; onReject: (id: string) => void;
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sc-dialog sc-waiting-dialog" role="dialog" aria-modal="true" aria-labelledby="sc-waiting-title">
        <button type="button" className="sc-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        <h2 id="sc-waiting-title"><i className="bx bx-time-five" aria-hidden="true"></i> Chờ xác nhận <small>{items.length}</small></h2>
        <p className="sc-muted">Các bạn này báo đã đóng quỹ qua Zalo. Xác nhận thì lần đóng mới được ghi vào lịch sử của bạn đó.</p>
        {items.length > 1 && <button type="button" className="sc-btn small sc-wait-all" onClick={() => items.forEach((x) => onConfirm(x.pending.id))}><i className="bx bx-check-double" aria-hidden="true"></i>Xác nhận tất cả ({items.length})</button>}
        <ul className="sc-paylist sc-wait-list">
          {items.map(({ pending, member }) => (
            <li key={pending.id}>
              <Avatar member={member} size={34} />
              <span className="sc-grow">{member.name}<small className="sc-wait-sub"><i className="bx bx-wallet" aria-hidden="true"></i>{monthLabel(pending.month)} · {formatMoney(pending.amount)}</small></span>
              <button type="button" className="sc-btn small" onClick={() => onConfirm(pending.id)}><i className="bx bx-check" aria-hidden="true"></i>Xác nhận</button>
              <button type="button" className="sc-btn ghost small" onClick={() => onReject(pending.id)}>Từ chối</button>
            </li>
          ))}
          {!items.length && <li className="sc-muted">Không có yêu cầu nào đang chờ.</li>}
        </ul>
      </div>
    </div>
  );
};

/* ---------- group expenses ---------- */

const ExpensesPanel = ({ state, canEdit, onAddExpense, onRemoveExpense }: {
  state: SoccerState; canEdit: boolean; onAddExpense: (e: Expense) => void; onRemoveExpense: (id: string) => void;
}) => {
  const [exp, setExp] = useState({ date: today(), note: '', amount: 0 });
  const [error, setError] = useState('');
  const sorted = [...state.expenses].sort((a, b) => b.date.localeCompare(a.date));
  // matches with costs that were not deducted from the fund yet
  const taken = new Set(state.expenses.map((e) => e.matchId));
  const matchOptions = state.matches.filter((m) => matchCostTotal(m) > 0 && !taken.has(m.id)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!exp.note.trim()) { setError('Nhập nội dung khoản chi.'); return; }
    if (!exp.amount) { setError('Nhập số tiền lớn hơn 0.'); return; }
    onAddExpense({ id: randomId(), date: exp.date, note: exp.note.trim().slice(0, 120), amount: exp.amount });
    setExp({ date: today(), note: '', amount: 0 });
    setError('');
  };

  return (
    <div className="sc-panel">
      <h3>Khoản chi của quỹ <small>{sorted.length}</small></h3>
      {sorted.length ? (
        <ul className="sc-expenses">
          {sorted.slice(0, 30).map((e) => (
            <li key={e.id}>
              <span className="sc-muted">{fmtDate(e.date)}</span>
              <span className="sc-grow">{e.note}</span>
              <b>{formatMoney(e.amount)}</b>
              {canEdit && <button type="button" className="sc-icon-btn" aria-label={`Xóa khoản chi ${e.note}`} onClick={() => window.confirm(`Xóa khoản chi "${e.note}"?`) && onRemoveExpense(e.id)}><i className="bx bx-trash"></i></button>}
            </li>
          ))}
        </ul>
      ) : <p className="sc-muted">Chưa có khoản chi nào.</p>}

      {canEdit && matchOptions.length > 0 && (
        <div className="sc-match-costs">
          <small>Chi phí từ lịch sử trận, bấm để trừ quỹ</small>
          <ul>
            {matchOptions.map((m) => (
              <li key={m.id}>
                <span className="sc-muted">{fmtDate(m.date.slice(0, 10))}</span>
                <span className="sc-grow">{m.location || 'Trận đấu'}</span>
                <b>{formatMoney(matchCostTotal(m))}</b>
                <button type="button" className="sc-btn small" onClick={() => onAddExpense({
                  id: randomId(), matchId: m.id, date: m.date.slice(0, 10), amount: matchCostTotal(m),
                  note: `Trận ${fmtDate(m.date.slice(0, 10))}${m.location ? ` · ${m.location}` : ''}`.slice(0, 120),
                })}>Trừ quỹ</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {canEdit && (
        <form className="sc-expense-form" onSubmit={submit} noValidate>
          <label><span>Ngày</span><input type="date" value={exp.date} onChange={(e) => setExp({ ...exp, date: e.target.value || today() })} /></label>
          <label className="sc-grow"><span>Nội dung</span><input value={exp.note} maxLength={120} placeholder="Tiền sân, nước, áo..." onChange={(e) => { setExp({ ...exp, note: e.target.value }); setError(''); }} /></label>
          <label><span>Số tiền (đ)</span><MoneyInput value={exp.amount} placeholder="300.000" onChange={(amount) => { setExp({ ...exp, amount }); setError(''); }} /></label>
          <button type="submit" className="sc-btn">Thêm khoản chi</button>
          {error && <small className="sc-error" role="alert">{error}</small>}
        </form>
      )}
    </div>
  );
};

/* ---------- tab ---------- */

type SortKey = 'low' | 'high' | 'name' | 'number';

const FundTab = ({
  state, isAdmin, lockState, onUnlock, onLock, onAddDeposit, onRemoveDeposit, onConfirmPending, onRejectPending,
  onSetFee, onAddExpense, onRemoveExpense, onRemind,
}: Props) => {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('low');
  const [openId, setOpenId] = useState('');
  const [waitOpen, setWaitOpen] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [feeDraft, setFeeDraft] = useState(state.fundFee);
  useEffect(() => setFeeDraft(state.fundFee), [state.fundFee]);

  const summary = fundSummary(state);
  const rows = useMemo(() => state.members.map((m) => ({ member: m, ledger: memberLedger(state, m.id) })), [state]);
  const lowCount = rows.filter((r) => r.ledger.balance < LOW_BALANCE).length;
  const sosCount = rows.filter((r) => r.ledger.balance < 0).length;

  const q = query.trim().toLowerCase();
  const byName = (a: Member, b: Member) => a.name.localeCompare(b.name, 'vi');
  const list = rows
    .filter((r) => !q || r.member.name.toLowerCase().includes(q) || String(r.member.number ?? '') === q || (r.member.zaloName || '').toLowerCase().includes(q))
    .sort((a, b) => {
      if (sort === 'low') return a.ledger.balance - b.ledger.balance || byName(a.member, b.member);
      if (sort === 'high') return b.ledger.balance - a.ledger.balance || byName(a.member, b.member);
      if (sort === 'number') return (a.member.number ?? 1000) - (b.member.number ?? 1000) || byName(a.member, b.member);
      return byName(a.member, b.member);
    });

  // Zalo reports that are still waiting (a member who already paid this month is not waiting any more)
  const waiting = state.pending
    .map((pending) => ({ pending, member: state.members.find((m) => m.id === pending.memberId) }))
    .filter((x): x is WaitingItem => Boolean(x.member) && !paidInMonth(state, x.pending.memberId, x.pending.month));
  const openMember = state.members.find((m) => m.id === openId) || null;

  return (
    <section aria-label="Quỹ">
      {lockState !== 'disabled' && (
        <div className={`sc-lockbar${isAdmin ? ' open' : ''}`}>
          <i className={`bx ${isAdmin ? 'bx-lock-open-alt' : 'bx-lock-alt'}`} aria-hidden="true"></i>
          <span className="sc-grow">{isAdmin ? 'Quỹ đang mở khóa, bạn có thể ghi nhận đóng quỹ và khoản chi.' : 'Quỹ đang khóa. Nhập mã PIN để cập nhật.'}</span>
          {isAdmin
            ? <button type="button" className="sc-btn ghost small" onClick={onLock}>Khóa lại</button>
            : <button type="button" className="sc-btn small" onClick={onUnlock}>Mở khóa quỹ</button>}
        </div>
      )}

      <div className="sc-stats">
        <div className="sc-stat highlight"><small>Số dư quỹ chung</small><b>{formatMoney(summary.balance)}</b><span>đã thu − đã chi</span></div>
        <div className="sc-stat"><small>Tổng đã thu</small><b>{formatMoney(summary.totalIn)}</b><span>{summary.count} lượt đóng</span></div>
        <div className="sc-stat"><small>Tổng đã chi</small><b>{formatMoney(summary.totalOut)}</b><span>{state.expenses.length} khoản</span></div>
        <div className="sc-stat">
          <small>Cần đóng quỹ</small>
          <b className={sosCount ? 'sos' : lowCount ? 'warn' : ''}>{lowCount}/{rows.length}</b>
          <span>{lowCount ? `${lowCount - sosCount} sắp hết · ${sosCount} SOS` : 'không ai dưới mức tối thiểu'}</span>
        </div>
      </div>

      <div className="sc-fund-bar">
        <label className="sc-search sc-fund-search">
          <i className="bx bx-search" aria-hidden="true"></i>
          <input type="search" value={query} placeholder="Tìm tên, số áo hoặc tên Zalo" aria-label="Tìm thành viên" onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label className="sc-select">
          <span>Sắp xếp</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="low">Số dư thấp nhất</option>
            <option value="high">Số dư cao nhất</option>
            <option value="name">Tên A-Z</option>
            <option value="number">Số áo</option>
          </select>
        </label>
        {isAdmin && (
          <div className="sc-fund-actions">
            <button type="button" className={`sc-btn small sc-wait-btn${waiting.length ? ' has' : ''}`} onClick={() => setWaitOpen(true)} aria-label={`Chờ xác nhận, ${waiting.length} yêu cầu`}>
              <i className="bx bx-time-five" aria-hidden="true"></i>Chờ xác nhận{waiting.length > 0 && <b className="sc-wait-count">{waiting.length}</b>}
            </button>
            <button type="button" className="sc-btn small sc-remind" disabled={reminding}
              onClick={async () => { setReminding(true); try { await onRemind(); } finally { setReminding(false); } }}>
              <i className={`bx ${reminding ? 'bx-loader-alt bx-spin' : 'bx-bell-ring'}`} aria-hidden="true"></i>{reminding ? 'Đang gửi…' : 'Nhắc đóng quỹ'}
            </button>
          </div>
        )}
      </div>

      {isAdmin ? (
        <form className="sc-fee sc-fee-bar" onSubmit={(e) => { e.preventDefault(); if (feeDraft >= 0) onSetFee(feeDraft); }}>
          <label htmlFor="sc-fee-main">Tiền quỹ tối thiểu mỗi lượt</label>
          <div><MoneyInput id="sc-fee-main" value={feeDraft} onChange={setFeeDraft} placeholder="100.000" /><button className="sc-btn small" type="submit">Lưu</button></div>
        </form>
      ) : (
        <p className="sc-muted sc-fee-note">Tiền quỹ: tối thiểu <b>{formatMoney(state.fundFee)}</b> mỗi lượt 1 người. Bấm vào một thành viên để xem lịch sử đóng quỹ.</p>
      )}

      {list.length ? (
        <div className="sc-table-wrap">
          <table className="sc-fund-table">
            <caption className="sc-sr">Số dư quỹ của từng thành viên. Dòng vàng là quỹ dưới {formatMoney(LOW_BALANCE)} (sắp hết), dòng đỏ là quỹ âm (SOS).</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Thành viên</th>
                <th scope="col" className="num">Áo</th>
                <th scope="col" className="num">Đã đóng</th>
                <th scope="col" className="num">Đã dùng</th>
                <th scope="col" className="num">Số dư</th>
                <th scope="col">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {list.map(({ member: m, ledger }, i) => {
                const low = ledger.balance < LOW_BALANCE;
                const sos = ledger.balance < 0;
                return (
                  <tr key={m.id} className={sos ? 'sos' : low ? 'low' : ''} tabIndex={0} onClick={() => setOpenId(m.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenId(m.id); } }}
                    aria-label={`Xem lịch sử đóng quỹ của ${m.name}`}>
                    <td className="muted">{i + 1}</td>
                    <td><span className="sc-cell-member"><Avatar member={m} size={32} /><span><b>{m.name}</b>{m.zaloName ? <small>{m.zaloName}</small> : null}</span></span></td>
                    <td className="num">{m.number !== null && m.number !== undefined ? m.number : '–'}</td>
                    <td className="num in">{formatMoney(ledger.contributed)}<small>{ledger.deposits.length} lượt</small></td>
                    <td className="num used">{ledger.spent ? formatMoney(ledger.spent) : '–'}<small>{ledger.history.length} buổi</small></td>
                    <td className={`num bal ${sos ? 'neg' : low ? 'warn' : 'pos'}`}>{ledger.balance < 0 ? '-' : ''}{formatMoney(Math.abs(ledger.balance))}</td>
                    <td>
                      {low
                        ? (sos
                          ? <span className="sc-status sos"><i className="bx bxs-error-circle" aria-hidden="true"></i>SOS</span>
                          : <span className="sc-status warn"><i className="bx bxs-error" aria-hidden="true"></i>Sắp hết</span>)
                        : <span className="sc-status ok"><i className="bx bxs-check-circle" aria-hidden="true"></i>Ổn</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="sc-empty">{state.members.length ? 'Không có thành viên nào khớp.' : 'Chưa có thành viên nào. Thêm thành viên ở tab Thành viên.'}</p>
      )}

      <ExpensesPanel state={state} canEdit={isAdmin} onAddExpense={onAddExpense} onRemoveExpense={onRemoveExpense} />

      {openMember && (
        <MemberFundDialog key={openMember.id} member={openMember} state={state} isAdmin={isAdmin} onClose={() => setOpenId('')}
          onAdd={(amount, at, note) => onAddDeposit(openMember.id, amount, at, note)} onRemove={onRemoveDeposit} />
      )}
      {isAdmin && waitOpen && <WaitingDialog items={waiting} onClose={() => setWaitOpen(false)} onConfirm={onConfirmPending} onReject={onRejectPending} />}
    </section>
  );
};

export default FundTab;
