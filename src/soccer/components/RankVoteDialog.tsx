import React, { useState } from 'react';
import { Me, Member } from '../types';
import { RANK_CRITERIA, FIELD_CRITERIA, TIERS } from '../utils';
import Avatar from './Avatar';

interface Props {
  members: Member[];
  me: Me | null;
  loginOn: boolean;
  onVote: (memberId: string, key: string, tier: number) => Promise<void>;
  onLogin: () => void;
  onClose: () => void;
}

/** "Vote hạng": every logged-in member gives the others a rank from S to D. The admin's official tier is not changed by it. */
const RankVoteDialog = ({ members, me, loginOn, onVote, onLogin, onClose }: Props) => {
  // one vote at a time: the server saves the whole document, two at once could drop one
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState(''); // the member being scored
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const vote = async (id: string, key: string, tier: number) => {
    setBusy(true);
    try { await onVote(id, key, tier); } finally { setBusy(false); }
  };
  const average = (m: Member, key: string) => { const avg = m.rank?.[key]?.avg; return avg ? TIERS[Math.round(avg)].label : ''; };
  const buttons = (m: Member, key: string, label: string) => (
    <span className="sc-rank-buttons" role="group" aria-label={`${label} của ${m.name}`}>
      {[5, 4, 3, 2, 1].map((t) => {
        const on = Boolean(me) && m.rank?.[key]?.mine === t;
        return <button key={t} type="button" className={on ? 'on' : ''} title={TIERS[t].name} aria-pressed={on} disabled={!me || busy} onClick={() => vote(m.id, key, on ? 0 : t)}>{TIERS[t].label}</button>;
      })}
    </span>
  );
  const list = [...members].sort((a, b) => (a.number ?? 1000) - (b.number ?? 1000) || a.name.localeCompare(b.name, 'vi'));
  const done = me ? members.filter((m) => m.id !== me.id && m.rank?.all?.mine).length : 0;
  return (
    <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sc-dialog sc-rank-dialog" role="dialog" aria-modal="true" aria-labelledby="sc-rank-title">
        <button type="button" className="sc-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        <h2 id="sc-rank-title"><i className="bx bx-medal" aria-hidden="true"></i> Vote hạng S A B C D</h2>
        <p className="sc-muted">Chấm đủ {FIELD_CRITERIA.length} tiêu chí cho một người thì mới ra hạng chính (trung bình các tiêu chí). Khả năng GK không tính vào hạng, chỉ dùng để xếp thủ môn khi chia đội. Phiếu kín: chỉ hiện số phiếu, và hạng trung bình khi có từ 3 phiếu. Bấm lại hạng đã chọn để bỏ. Từ 3 phiếu, hạng trung bình thành hạng trên thẻ.</p>
        {!me && (
          <p className="sc-login-hint">
            <i className="bx bx-lock-alt" aria-hidden="true"></i> {loginOn ? 'Đăng nhập mới vote được.' : 'Trang này chưa bật đăng nhập nên chưa vote được.'}{' '}
            {loginOn && <button type="button" className="sc-btn small" onClick={onLogin}><i className="bx bx-log-in" aria-hidden="true"></i>Đăng nhập</button>}
          </p>
        )}
        {me && <p className="sc-muted">Bạn đã chấm đủ {done}/{members.filter((m) => m.id !== me.id).length} người.</p>}
        <ul className="sc-rank-list">
          {list.map((m) => {
            const self = Boolean(me) && m.id === me!.id;
            const open = openId === m.id;
            const count = m.rank?.all?.n || 0;
            const scored = FIELD_CRITERIA.filter(([key]) => m.rank?.[key]?.mine).length;
            const mine = m.rank?.all?.mine;
            const extra = RANK_CRITERIA.filter(([key]) => average(m, key)).map(([key, label]) => `${label} ${average(m, key)}`);
            return (
              <li key={m.id}>
                <Avatar member={m} size={36} />
                <span className="sc-rank-who">
                  <b>{m.name}</b>
                  <small>{average(m, 'all') ? `Anh em: ${average(m, 'all')} · ${count} phiếu` : `${count} phiếu`}{extra.length ? ` · ${extra.join(' · ')}` : ''}</small>
                </span>
                {self ? <span className="sc-rank-self">Bạn</span> : (
                  <b className={`sc-rank-result${mine ? ' on' : ''}`} title={mine ? 'Hạng bạn chấm' : 'Chấm đủ tiêu chí để ra hạng'}>{mine ? TIERS[mine].label : `${scored}/${FIELD_CRITERIA.length}`}</b>
                )}
                <button type="button" className="sc-rank-more" aria-expanded={open} onClick={() => setOpenId(open ? '' : m.id)}>
                  <i className={`bx bx-chevron-${open ? 'up' : 'down'}`} aria-hidden="true"></i>{self ? 'Tiêu chí' : 'Chấm điểm'}
                </button>
                {open && (
                  <div className="sc-rank-criteria">
                    {RANK_CRITERIA.map(([key, label]) => (
                      <div key={key}>
                        <span>{label}<small>{average(m, key) ? ` ${average(m, key)}` : ''} · {m.rank?.[key]?.n || 0} phiếu</small></span>
                        {self ? null : buttons(m, key, label)}
                      </div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
};

export default RankVoteDialog;
