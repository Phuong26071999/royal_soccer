import LineupDialog from './LineupDialog';
import React, { useState } from 'react';
import { Match, SoccerState, Venue } from '../types';
import { formatMatchDate, formatMoney, matchCostTotal, matchShare, matchStatOf, participantsOf, randomId, videosOfMatch } from '../utils';
import Avatar from './Avatar';
import MoneyInput from './MoneyInput';
import { allVenues, isPreset, roadmapOf } from '../venues';
import RoadmapLink from './RoadmapLink';
import VenuePicker from './VenuePicker';
import VenueDialog from './VenueDialog';
import MonthCalendar from './MonthCalendar';
import { sendReminder } from '../api';

interface Props {
  state: SoccerState;
  isAdmin: boolean;
  /** Logged in with the admin PIN: needed for what the site refuses to anyone else (MVP pick, goal log). */
  loggedIn: boolean;
  onAdd: (match: Match) => void;
  onUpdate: (match: Match) => void;
  onRemove: (id: string) => void;
  onAddVenue: (venue: Venue) => void;
  onUpdateVenue: (venue: Venue) => void;
  onRemoveVenue: (venueId: string) => void;
  /** Opens the Video tab (from the video icon of a match). */
  onOpenVideos?: () => void;
  /** Opens the Chia đội tab for this match. */
  onOpenSplit?: (matchId: string) => void;
}

const TEAM_NAMES = ['Đội 1', 'Đội 2', 'Đội 3', 'Đội 4'];
// Matches stay "upcoming" for 3 hours after kick-off.
const isUpcoming = (m: Match) => new Date(m.date).getTime() >= Date.now() - 3 * 3600 * 1000;

const COST_PRESETS = ['Tiền sân', 'Nước uống', 'Thuê áo bib'];

/** Who played, what the session cost, and each player's share (cost split evenly). */
const AttendancePanel = ({ match, state, isAdmin, onUpdate }: {
  match: Match; state: SoccerState; isAdmin: boolean; onUpdate: (m: Match) => void;
}) => {
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState(0);
  const [error, setError] = useState('');
  const byId = new Map(state.members.map((m) => [m.id, m]));
  const players = participantsOf(match);
  const total = matchCostTotal(match);
  const share = matchShare(match);
  const costs = match.costs || [];
  const fromTeams = Array.from(new Set(match.teams.flat()));

  const toggle = (id: string) => {
    const next = players.includes(id) ? players.filter((p) => p !== id) : [...players, id];
    onUpdate({ ...match, attendees: next });
  };
  const addCost = (e: React.FormEvent) => {
    e.preventDefault();
    const value = amount;
    if (!value) { setError('Nhập số tiền.'); return; }
    onUpdate({ ...match, costs: [...costs, { id: randomId(), note: note.trim().slice(0, 60), amount: value }] });
    setNote(''); setAmount(0); setError('');
  };

  const summary = `${players.length} người${total ? ` · ${formatMoney(share)}/người` : ''}`;
  return (
    <details className="sc-attend">
      <summary><i className="bx bx-group" aria-hidden="true"></i> Điểm danh &amp; chi phí <span className="sc-attend-sum">{summary}</span></summary>
      <div className="sc-attend-body">
        <div className="sc-roster-head">
          <div className="sc-roster-title">
            <b>Người tham gia</b>
            <span className="sc-roster-count"><b>{players.length}</b>/{state.members.length}</span>
          </div>
          <span className="sc-roster-bar" aria-hidden="true"><span style={{ width: `${state.members.length ? Math.round((players.length / state.members.length) * 100) : 0}%` }}></span></span>
          {isAdmin && (
            <div className="sc-roster-actions">
              {fromTeams.length > 0 && <button type="button" onClick={() => onUpdate({ ...match, attendees: fromTeams })}><i className="bx bx-shuffle" aria-hidden="true"></i>Lấy từ đội hình</button>}
              <button type="button" onClick={() => onUpdate({ ...match, attendees: state.members.map((m) => m.id) })}><i className="bx bx-check-double" aria-hidden="true"></i>Chọn tất cả</button>
              {players.length > 0 && <button type="button" onClick={() => onUpdate({ ...match, attendees: [] })}><i className="bx bx-x" aria-hidden="true"></i>Bỏ chọn</button>}
            </div>
          )}
        </div>
        {isAdmin ? (
          <div className="sc-roster">
            {state.members.map((m, idx) => {
              const on = players.includes(m.id);
              return (
                <button key={m.id} type="button" className={`sc-tile${on ? ' on' : ''}`} style={{ '--i': idx } as React.CSSProperties} aria-pressed={on} onClick={() => toggle(m.id)}>
                  {m.number !== null && <small className="sc-tile-no">{m.number}</small>}
                  <span className="sc-tile-av"><Avatar member={m} size={52} /><i className="bx bx-check" aria-hidden="true"></i></span>
                  <span className="sc-tile-name">{m.name}</span>
                </button>
              );
            })}
          </div>
        ) : players.length ? (
          <div className="sc-roster readonly">
            {players.map((id) => byId.get(id)).filter(Boolean).map((m) => (
              <span key={m!.id} className="sc-tile on">
                {m!.number !== null && <small className="sc-tile-no">{m!.number}</small>}
                <span className="sc-tile-av"><Avatar member={m!} size={52} /></span>
                <span className="sc-tile-name">{m!.name}</span>
              </span>
            ))}
          </div>
        ) : <p className="sc-muted">Chưa điểm danh.</p>}

        <div className="sc-attend-head"><b>Chi phí buổi đá</b><b className="sc-cost-total">{formatMoney(total)}</b></div>
        {costs.length > 0 && (
          <ul className="sc-cost-list">
            {costs.map((c) => (
              <li key={c.id}>
                <span className="sc-grow">{c.note || 'Khoản chi'}</span><b>{formatMoney(c.amount)}</b>
                {isAdmin && <button type="button" className="sc-icon-btn" aria-label="Xóa khoản chi" onClick={() => onUpdate({ ...match, costs: costs.filter((x) => x.id !== c.id) })}><i className="bx bx-x"></i></button>}
              </li>
            ))}
          </ul>
        )}
        {isAdmin && (
          <form className="sc-cost-form" onSubmit={addCost} noValidate>
            <input value={note} maxLength={60} placeholder="Khoản chi (tiền sân, nước...)" aria-label="Tên khoản chi" onChange={(e) => setNote(e.target.value)} list={`cost-presets-${match.id}`} />
            <datalist id={`cost-presets-${match.id}`}>{COST_PRESETS.map((p) => <option key={p} value={p} />)}</datalist>
            <MoneyInput value={amount} placeholder="Số tiền (đ)" aria-label="Số tiền" onChange={(v) => { setAmount(v); setError(''); }} />
            <button type="submit" className="sc-btn small"><i className="bx bx-plus" aria-hidden="true"></i>Thêm</button>
          </form>
        )}
        {error && <small className="sc-error" role="alert">{error}</small>}
        <div className="sc-share">
          {total > 0 && players.length > 0 ? (
            <><span>{formatMoney(total)} ÷ {players.length} người</span><b>{formatMoney(share)}<small>/người</small></b></>
          ) : (
            <span className="sc-muted">{total > 0 ? 'Điểm danh để chia tiền cho từng người.' : 'Thêm khoản chi để tính tiền mỗi người.'}</span>
          )}
        </div>
      </div>
    </details>
  );
};

/** Pick the man of the match: the players of that match (everyone when nobody is marked yet). */
const MvpDialog = ({ match, state, onClose, onPick }: { match: Match; state: SoccerState; onClose: () => void; onPick: (id: string) => void }) => {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const playing = participantsOf(match);
  const candidates = playing.length ? state.members.filter((m) => playing.includes(m.id)) : state.members;
  return (
    <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sc-dialog sc-mvp-dialog" role="dialog" aria-modal="true" aria-labelledby="sc-mvp-title">
        <button type="button" className="sc-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        <h2 id="sc-mvp-title"><i className="bx bxs-crown" aria-hidden="true"></i> Chọn MVP của trận</h2>
        <p className="sc-muted">{formatMatchDate(match.date)}</p>
        <div className="sc-roster">
          {candidates.map((m, idx) => (
            <button key={m.id} type="button" className={`sc-tile${match.mvp === m.id ? ' on' : ''}`} style={{ '--i': idx } as React.CSSProperties}
              aria-pressed={match.mvp === m.id} onClick={() => onPick(m.id)}>
              {m.number !== null && <small className="sc-tile-no">{m.number}</small>}
              <span className="sc-tile-av"><Avatar member={m} size={52} /><i className="bx bx-check" aria-hidden="true"></i></span>
              <span className="sc-tile-name">{m.name}</span>
            </button>
          ))}
        </div>
        {match.mvp && <button type="button" className="sc-btn ghost small" onClick={() => onPick('')}><i className="bx bx-x" aria-hidden="true"></i>Bỏ chọn MVP</button>}
      </div>
    </div>
  );
};

/** Edit the date/time and note of a match (the pitch is changed with "Đổi sân"). */
const MatchEditDialog = ({ match, onClose, onSave }: { match: Match; onClose: () => void; onSave: (m: Match) => void }) => {
  const [date, setDate] = useState(match.date);
  const [note, setNote] = useState(match.note);
  const [error, setError] = useState('');
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) { setError('Chọn ngày giờ đá.'); return; }
    onSave({ ...match, date, note: note.trim().slice(0, 200) });
  };
  return (
    <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sc-dialog small sc-venue-dialog" role="dialog" aria-modal="true" aria-labelledby="sc-edit-match-title" onSubmit={submit} noValidate>
        <button type="button" className="sc-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        <h2 id="sc-edit-match-title">Sửa trận</h2>
        <p className="sc-muted">{match.location}</p>
        <label className="sc-field">
          <span>Ngày giờ</span>
          <input type="datetime-local" value={date} autoFocus aria-label="Ngày giờ" onChange={(e) => { setDate(e.target.value); setError(''); }} />
        </label>
        <label className="sc-field">
          <span>Ghi chú (tùy chọn)</span>
          <input value={note} maxLength={200} placeholder="Mang áo màu, tiền sân..." aria-label="Ghi chú" onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && <small className="sc-error" role="alert">{error}</small>}
        <div className="sc-venue-actions">
          <button type="button" className="sc-btn ghost" onClick={onClose}>Hủy</button>
          <button type="submit" className="sc-btn"><i className="bx bx-save" aria-hidden="true"></i>Lưu</button>
        </div>
      </form>
    </div>
  );
};

/** Rows of goals/assists per player; editable ones get +/- steppers. `ids` are the players listed. */
const StatsList = ({ match, state, ids, editable, onUpdate }: {
  match: Match; state: SoccerState; ids: string[]; editable: boolean; onUpdate: (m: Match) => void;
}) => {
  const byId = new Map(state.members.map((m) => [m.id, m]));
  const set = (id: string, key: 'g' | 'a', delta: number) => {
    const cur = matchStatOf(match, id);
    const next = { ...cur, [key]: Math.max(0, Math.min(99, cur[key] + delta)) };
    const stats = { ...(match.stats || {}) };
    if (next.g || next.a) stats[id] = next; else delete stats[id];
    const { stats: _old, ...rest } = match;
    onUpdate(Object.keys(stats).length ? { ...rest, stats } : rest);
  };
  return (
    <ul className="sc-mstats-list">
      {ids.map((id) => {
        const m = byId.get(id);
        if (!m) return null;
        const s = matchStatOf(match, id);
        return (
          <li key={id}>
            <Avatar member={m} size={30} />
            <span className="sc-mstats-name">{m.number != null && <i className="sc-mstats-no" title="Số áo">{m.number}</i>}{m.name}</span>
            {([['g', 'Bàn thắng', 'bx-football'], ['a', 'Kiến tạo', 'bx-send']] as const).map(([key, label, icon]) => (
              <span key={key} className="sc-mstats-cell" title={label}>
                <i className={`bx ${icon}`} aria-hidden="true"></i>
                {editable && <button type="button" aria-label={`Bớt ${label.toLowerCase()} của ${m.name}`} disabled={s[key] === 0} onClick={() => set(id, key, -1)}>-</button>}
                <b>{s[key]}</b>
                {editable && <button type="button" aria-label={`Thêm ${label.toLowerCase()} cho ${m.name}`} onClick={() => set(id, key, 1)}>+</button>}
              </span>
            ))}
          </li>
        );
      })}
    </ul>
  );
};

/** Read-only summary of who scored and assisted in a match (shown to everyone once something is entered). */
const StatsPanel = ({ match, state, onUpdate }: { match: Match; state: SoccerState; onUpdate: (m: Match) => void }) => {
  const entered = Object.keys(match.stats || {}).filter((id) => state.members.some((m) => m.id === id));
  if (!entered.length) return null;
  const goals = entered.reduce((n, id) => n + matchStatOf(match, id).g, 0);
  const assists = entered.reduce((n, id) => n + matchStatOf(match, id).a, 0);
  return (
    <details className="sc-attend sc-mstats" open>
      <summary><i className="bx bx-football" aria-hidden="true"></i> Thành tích của trận <span className="sc-attend-sum">{goals} bàn · {assists} kiến tạo</span></summary>
      <div className="sc-attend-body"><StatsList match={match} state={state} ids={entered} editable={false} onUpdate={onUpdate} /></div>
    </details>
  );
};

/** Goals reported through the Zalo bot, oldest first: clock time, match minute, who scored/assisted and who sent the report. */
/** The highlights of a goal's commentary as short tags; "the lead grows / shrinks" is left out, the score already shows it. */
const milestones = (note = '') => note.split(' · ').map((part) =>
  /^(Cú đúp|Hat-trick|Poker)/.exec(part)?.[1] || (/ (\d+) bàn rồi/.exec(part)?.[1] ? `${/ (\d+) bàn rồi/.exec(part)![1]} bàn` : '')
  || (part.includes('mở tỉ số') ? 'Mở tỉ số' : part.includes('gỡ hòa') ? 'Gỡ hòa' : part.includes('vươn lên') ? 'Dẫn trước' : '')).filter(Boolean);

const GoalLogPanel = ({ match, state, isAdmin, onUpdate }: { match: Match; state: SoccerState; isAdmin: boolean; onUpdate: (m: Match) => void }) => {
  const all = match.goalLog || [];
  const log = all.filter((e) => state.members.some((m) => m.id === (e.scorer || e.assist)));

  /** Deleting a report also takes back what it added: the goal, the assist and one point of the scorer's team score. */
  const remove = (e: NonNullable<Match['goalLog']>[number]) => {
    const stats = { ...(match.stats || {}) };
    const take = (id: string | undefined, key: 'g' | 'a') => {
      if (!id || !stats[id]) return;
      const next = { ...stats[id], [key]: Math.max(0, stats[id][key] - 1) };
      if (next.g || next.a) stats[id] = next; else delete stats[id];
    };
    if (!e.og && e.scorer) take(e.scorer, 'g');
    take(e.assist, 'a');
    const goalLog = all.filter((x) => x !== e);
    const team = e.scorer ? match.teams.findIndex((ids) => ids.includes(e.scorer as string)) : -1;
    const was = /(\d+)\s*[-–:]\s*(\d+)/.exec(match.score || '');
    let score = match.score;
    if (team >= 0 && was) { const v = [Number(was[1]), Number(was[2])]; const side = e.og ? 1 - team : team; v[side] = Math.max(0, v[side] - 1); score = `${v[0]}-${v[1]}`; }
    const { stats: _s, goalLog: _g, ...rest } = match;
    onUpdate({ ...rest, ...(score ? { score } : {}), ...(Object.keys(stats).length ? { stats } : {}), ...(goalLog.length ? { goalLog } : {}) });
  };
  if (!log.length) return null;
  const byId = new Map(state.members.map((m) => [m.id, m]));
  const kickoff = new Date(`${match.date}+07:00`).getTime();
  const clock = (at: string) => new Date(at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
  return (
    <details className="sc-attend sc-goallog">
      <summary><i className="bx bx-time-five" aria-hidden="true"></i> Diễn biến bàn thắng <span className="sc-attend-sum">{log.length} lần báo</span></summary>
      <div className="sc-attend-body">
        <div className="sc-tl-head" aria-hidden="true"><b>{TEAM_NAMES[0]}</b><b>{TEAM_NAMES[1]}</b></div>
        <ol className="sc-goallog-list">
          {log.map((e, i) => {
            // the score right after this report: one point per goal, to the scorer's team (an own goal to the other team)
            const running = [0, 0];
            let up = -1; // which side just went up
            log.slice(0, i + 1).forEach((x) => {
              const t = x.scorer ? match.teams.findIndex((ids) => ids.includes(x.scorer as string)) : -1;
              if (t >= 0) { running[x.og ? 1 - t : t] += 1; up = x.og ? 1 - t : t; }
            });
            const scored = Boolean(e.scorer) && match.teams.some((ids) => ids.includes(e.scorer as string));
            const minute = Math.max(0, Math.round((new Date(e.at).getTime() - kickoff) / 60000));
            const scorer = e.scorer ? byId.get(e.scorer) : undefined;
            const assist = e.assist ? byId.get(e.assist) : undefined;
            // the colour is the team the goal counts for (an own goal counts for the other team); an assist alone follows the assister
            const own = match.teams.findIndex((ids) => ids.includes((e.scorer || e.assist) as string));
            const side = own < 0 ? -1 : e.og ? 1 - own : own;
            return (
              <li key={`${e.at}-${i}`} className={side >= 0 ? `t${side}` : undefined} title={`${clock(e.at)}${e.by ? ` · báo bởi ${e.by}` : ''}`}>
                <time dateTime={e.at}>{minute}'</time>
                <div className="sc-tl-event">
                  <span className="sc-goallog-what"><b>{scorer?.name || (assist ? `Kiến tạo: ${assist.name}` : '')}</b>{milestones(e.note).length ? <span className="sc-tl-tags">{milestones(e.note).map((t) => <em key={t} className="sc-goallog-note">{t}</em>)}</span> : null}</span>
                  {e.og || (scorer && assist) ? <small>{e.og ? 'phản lưới nhà' : ''}{e.og && assist ? ' · ' : ''}{scorer && assist ? <>kiến tạo <strong>{assist.name}</strong></> : null}</small> : null}
                </div>
                {scored ? <span className="sc-goallog-score" title="Tỉ số sau bàn này"><i className={up === 0 ? 'up' : undefined}>{running[0]}</i>–<i className={up === 1 ? 'up' : undefined}>{running[1]}</i></span> : null}
                {isAdmin && <button type="button" className="sc-icon-btn" aria-label="Xóa bàn thắng này" title="Xóa (trừ lại bàn, kiến tạo, tỉ số)" onClick={() => remove(e)}><i className="bx bx-trash"></i></button>}
              </li>
            );
          })}
        </ol>
      </div>
    </details>
  );
};

/** "Ghi thành tích": add goals and assists for every player of the match. */
const StatsDialog = ({ match, state, onUpdate, onClose }: { match: Match; state: SoccerState; onUpdate: (m: Match) => void; onClose: () => void }) => {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const playing = participantsOf(match);
  const ids = (playing.length ? state.members.filter((m) => playing.includes(m.id)) : state.members).map((m) => m.id);
  const goals = ids.reduce((n, id) => n + matchStatOf(match, id).g, 0);
  const assists = ids.reduce((n, id) => n + matchStatOf(match, id).a, 0);
  return (
    <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sc-dialog sc-mstats-dialog" role="dialog" aria-modal="true" aria-labelledby="sc-mstats-title">
        <button type="button" className="sc-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        <h2 id="sc-mstats-title"><i className="bx bx-football" aria-hidden="true"></i> Ghi thành tích</h2>
        <p className="sc-muted">{formatMatchDate(match.date)} · {goals} bàn · {assists} kiến tạo{playing.length ? '' : ' · chưa điểm danh nên hiện cả đội'}</p>
        <StatsList match={match} state={state} ids={ids} editable onUpdate={onUpdate} />
        <button type="button" className="sc-btn" onClick={onClose}>Xong</button>
      </div>
    </div>
  );
};

const MatchCard = ({ match, state, isAdmin, loggedIn, onUpdate, onRemove, onPickVenue, onOpenVideos, onOpenSplit, featured }: {
  match: Match; state: SoccerState; isAdmin: boolean; loggedIn: boolean; featured?: boolean;
  onUpdate: (m: Match) => void; onRemove: (id: string) => void; onPickVenue: (match: Match) => void; onOpenVideos?: () => void; onOpenSplit?: (matchId: string) => void;
}) => {
  const matchVideos = videosOfMatch(state.videos, match);
  const clipCount = matchVideos.reduce((n, v) => n + v.links.length, 0);
  const hasClips = matchVideos.length > 0;
  const [editing, setEditing] = useState(false);
  const [mvpOpen, setMvpOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [lineupOpen, setLineupOpen] = useState(false);
  const [remind, setRemind] = useState<{ status: 'idle' | 'sending' | 'ok' | 'error'; text?: string }>({ status: 'idle' });
  const venue = allVenues(state).find((v) => v.id === match.venueId);
  const roadmapVenue = venue || allVenues(state).find((v) => v.name === match.location);
  const photos = (venue && venue.images) || [];
  const mapUrl = match.mapUrl || (venue && venue.mapUrl) || '';
  const byId = new Map(state.members.map((m) => [m.id, m]));
  const mvp = match.mvp ? byId.get(match.mvp) : undefined;
  // votes cast through the bot's /mvp, most votes first
  const votes = (() => {
    const n = new Map<string, number>();
    Object.values(match.mvpVotes || {}).forEach((id) => n.set(id, (n.get(id) || 0) + 1));
    return Array.from(n.entries()).map(([id, c]) => ({ id, name: byId.get(id)?.name || '', n: c })).filter((x) => x.name).sort((x, y) => y.n - x.n);
  })();
  // the top 3 are shown (a tie goes to whoever was voted for first)
  const topVotes = votes.slice(0, 3);
  // players who can vote (Zalo-linked, in this match) and have not yet
  const notVoted = participantsOf(match).filter((id) => { const m = byId.get(id); return m && (m.zaloId || m.zaloName) && !(match.mvpVotes || {})[id]; }).length;
  const hasStats = Object.keys(match.stats || {}).some((id) => byId.has(id));
  const remindNow = async () => {
    setRemind({ status: 'sending' });
    try {
      await sendReminder(match.id);
      setRemind({ status: 'ok', text: 'Đã gửi nhắc hẹn vào nhóm Zalo.' });
    } catch (e) {
      setRemind({ status: 'error', text: e instanceof Error ? e.message : 'Không gửi được.' });
    }
  };
  const d = new Date(match.date);
  const valid = !Number.isNaN(d.getTime());
  return (
    <article id={`match-${match.id}`} className={`sc-match${featured ? ' featured' : ''}`}>
      <div className="sc-match-head">
        <div className="sc-date-block" aria-hidden="true">
          <small>{valid ? d.toLocaleDateString('vi-VN', { weekday: 'short' }) : ''}</small>
          <b>{valid ? String(d.getDate()).padStart(2, '0') : '--'}</b>
          <small>{valid ? `Th${d.getMonth() + 1}` : ''}</small>
        </div>
        <div className="sc-match-info">
          {featured && <span className="sc-chip ok">Trận sắp tới</span>}
          <h3>{formatMatchDate(match.date)}</h3>
          {match.note && <p className="sc-muted">{match.note}</p>}
          {hasClips && (
            <button type="button" className="sc-match-video" onClick={onOpenVideos} title="Xem video của trận này" aria-label={`Trận này có ${clipCount} video, mở tab Video`}>
              <i className="bx bx-video" aria-hidden="true"></i>{clipCount} video
            </button>
          )}
        </div>
        <div className="sc-score" title="Tỉ số chỉ đổi qua lệnh /g trên Zalo">
          {match.score ? <b>{match.score}</b> : <span className="sc-muted">{match.goalLog && match.goalLog.length ? 'Chia đội để có tỉ số' : 'Chưa có tỉ số'}</span>}
        </div>
      </div>
      <div className="sc-match-venue">
        <div className="sc-mv-thumb">
          {photos[0] ? <a href={photos[0]} target="_blank" rel="noopener noreferrer" aria-label="Xem hình sân"><img src={photos[0]} alt="" loading="lazy" /></a> : <i className="bx bx-map" aria-hidden="true"></i>}
        </div>
        <div className="sc-mv-text">
          <b>{match.location}</b>
          {match.address && <p className="sc-muted">{match.address}</p>}
          <div className="sc-mv-links">
            {mapUrl && /^https:\/\//i.test(mapUrl) && (
              <a className="sc-map-link" href={mapUrl} target="_blank" rel="noopener noreferrer"><i className="bx bx-map-pin" aria-hidden="true"></i>Xem bản đồ</a>
            )}
            {roadmapVenue && <RoadmapLink src={roadmapOf(roadmapVenue)} name={match.location} mapUrl={mapUrl} />}
            {photos.slice(1).map((url) => (
              <a key={url} className="sc-mv-mini" href={url} target="_blank" rel="noopener noreferrer" aria-label="Xem hình sân"><img src={url} alt="" loading="lazy" /></a>
            ))}
          </div>
        </div>
        {isAdmin && <button type="button" className="sc-btn ghost small" onClick={() => onPickVenue(match)}><i className="bx bx-transfer-alt" aria-hidden="true"></i>Đổi sân</button>}
      </div>
      {/* nothing to vote on before kickoff */}
      {(mvp || new Date(match.date).getTime() <= Date.now()) && (
        <div className={`sc-match-mvp${mvp ? ' has' : ''}`}>
          <i className="bx bxs-crown" aria-hidden="true"></i>
          {mvp ? (
            <>
              <Avatar member={mvp} size={34} />
              <span className="sc-mvp-text"><small>MVP của trận</small><b>{mvp.name}</b></span>
            </>
          ) : <span className="sc-muted">{votes.length ? 'Đang bình chọn MVP · top 3' : 'Chưa có MVP · bình chọn bằng /mvp trên Zalo'}</span>}
          {topVotes.length > 0 && (
            <span className="sc-mvp-votes" aria-label="Top 3 bình chọn MVP">
              {topVotes.map((v) => <small key={v.id} className={mvp?.id === v.id ? 'top' : ''}>{v.name} <b>{v.n}</b></small>)}
              {!mvp && notVoted > 0 && <small className="pending">Chưa vote <b>{notVoted}</b></small>}
            </span>
          )}
          {loggedIn && (
            <button type="button" className="sc-btn ghost small" onClick={() => setMvpOpen(true)}>
              <i className="bx bx-star" aria-hidden="true"></i>{mvp ? 'Đổi MVP' : 'Chọn MVP'}
            </button>
          )}
        </div>
      )}
      {match.teams.length > 0 && (
        <div className={`sc-match-teams n${match.teams.length}`}>
          {match.teams.map((team, i) => {
            const side = match.teams.length === 2 ? /(\d+)\s*[-–:]\s*(\d+)/.exec(match.score || '') : null;
            const ids = team.filter((id) => byId.has(id));
            const played = (id: string) => { const st = matchStatOf(match, id); return st.g + st.a; };
            // with goals entered, a team lists its players with their goals/assists (scorers first) instead of just faces
            const withStats = hasStats && ids.length > 0;
            const sorted = withStats ? [...ids].sort((x, y) => played(y) - played(x)) : ids;
            return (
            <div key={i} className={`sc-mini-team c${i}`}>
              <div className="sc-mini-head">
                <b>{TEAM_NAMES[i]}</b>
                {side && <span className="sc-mini-score">{side[i + 1]}</span>}
                {match.pitchTeam === i + 1 && <span className="sc-pitch-badge" title="Đội này mặc áo pitch (bốc bằng /rollpit)"><i className="bx bx-closet" aria-hidden="true"></i>Áo pitch</span>}
                {i === match.teams.length - 1 && match.teams.length === 2 && match.teams.some((t) => t.length) && (
                  <button type="button" className="sc-btn ghost small sc-lineup-btn" onClick={() => setLineupOpen(true)}>
                    <i className="bx bx-image" aria-hidden="true"></i>Xem đội hình
                  </button>
                )}
              </div>
              {withStats ? <StatsList match={match} state={state} ids={sorted} editable={false} onUpdate={onUpdate} /> : (
                <div className="sc-avatars">
                  {team.map((id) => byId.get(id)).filter(Boolean).map((m) => (
                    <span key={m!.id} title={m!.name}><Avatar member={m!} size={28} /></span>
                  ))}
                </div>
              )}
            </div>
            );
          })}
        </div>
      )}
      {!(hasStats && match.teams.some((t) => t.length)) && <StatsPanel match={match} state={state} onUpdate={onUpdate} />}
      <GoalLogPanel match={match} state={state} isAdmin={loggedIn} onUpdate={onUpdate} />
      <AttendancePanel match={match} state={state} isAdmin={isAdmin} onUpdate={onUpdate} />
      {isAdmin && (
        <div className="sc-match-actions">
          {isUpcoming(match) && (
            <button type="button" className="sc-btn small sc-remind" disabled={remind.status === 'sending'} onClick={remindNow}>
              <i className={`bx ${remind.status === 'sending' ? 'bx-loader-alt bx-spin' : 'bx-bell-ring'}`} aria-hidden="true"></i>{remind.status === 'sending' ? 'Đang gửi…' : 'Nhắc hẹn đá'}
            </button>
          )}
          {remind.text && <small className={remind.status === 'ok' ? 'sc-remind-ok' : 'sc-error'} role="status">{remind.text}</small>}
          {onOpenSplit && isUpcoming(match) && (
            <button type="button" className="sc-btn small" onClick={() => onOpenSplit(match.id)}>
              <i className="bx bx-shuffle" aria-hidden="true"></i>{match.teams.length ? 'Chia lại đội' : 'Chia đội'}
            </button>
          )}
          {/* hand-entered stats need the admin login, a match that has not kicked off has none to enter, and a match with a goal log takes its numbers from the log (/g) */}
          {loggedIn && new Date(match.date).getTime() <= Date.now() && !(match.goalLog && match.goalLog.length) && <button type="button" className="sc-btn small" onClick={() => setStatsOpen(true)}><i className="bx bx-football" aria-hidden="true"></i>Ghi thành tích</button>}
          <button type="button" className="sc-btn ghost small" onClick={() => setEditing(true)}><i className="bx bx-edit-alt" aria-hidden="true"></i>Sửa trận</button>
          {match.teams.length > 0 && <button type="button" className="sc-btn ghost small" onClick={() => onUpdate({ ...match, teams: [] })}>Xóa đội hình</button>}
          <button type="button" className="sc-link-danger" onClick={() => window.confirm('Xóa trận này?') && onRemove(match.id)}>
            <i className="bx bx-trash" aria-hidden="true"></i> Xóa trận
          </button>
        </div>
      )}
      {lineupOpen && <LineupDialog match={match} state={state} onClose={() => setLineupOpen(false)} />}
      {statsOpen && <StatsDialog match={match} state={state} onUpdate={onUpdate} onClose={() => setStatsOpen(false)} />}
      {mvpOpen && <MvpDialog match={match} state={state} onClose={() => setMvpOpen(false)}
        onPick={(id) => { const { mvp: _old, ...rest } = match; onUpdate(id ? { ...rest, mvp: id } : rest); setMvpOpen(false); }} />}
      {editing && <MatchEditDialog match={match} onClose={() => setEditing(false)} onSave={(next) => { onUpdate(next); setEditing(false); }} />}
    </article>
  );
};

interface VenueDialogState { venue?: Venue; target: 'form' | string }

/** Copies a venue onto a match (name, address, map link and which venue it is). */
const withVenue = (match: Match, v: Venue): Match => {
  const { address, mapUrl, venueId, ...rest } = match;
  return { ...rest, location: v.name, ...(v.address ? { address: v.address } : {}), ...(v.mapUrl ? { mapUrl: v.mapUrl } : {}), venueId: v.id };
};

const ScheduleTab = ({ state, isAdmin, loggedIn, onAdd, onUpdate, onRemove, onAddVenue, onUpdateVenue, onRemoveVenue, onOpenVideos, onOpenSplit }: Props) => {
  const [form, setForm] = useState({ date: '', venue: '', note: '' });
  const [view, setView] = useState<'upcoming' | 'past'>('upcoming');
  const [chooserFor, setChooserFor] = useState('');
  const [venueDialog, setVenueDialog] = useState<VenueDialogState | null>(null);
  const venues = allVenues(state);
  const chooserMatch = state.matches.find((m) => m.id === chooserFor);
  const [error, setError] = useState('');
  const upcoming = state.matches.filter(isUpcoming).sort((a, b) => a.date.localeCompare(b.date));
  const past = state.matches.filter((m) => !isUpcoming(m)).sort((a, b) => b.date.localeCompare(a.date));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.date) { setError('Chọn ngày giờ đá.'); return; }
    const venue = venues.find((v) => v.id === form.venue);
    if (!venue) { setError('Chọn địa điểm sân.'); return; }
    onAdd(withVenue({ id: randomId(), date: form.date, location: '', note: form.note.trim(), score: '', teams: [] }, venue));
    setForm({ date: '', venue: form.venue, note: '' });
    setError('');
  };

  const saveVenue = (v: Venue) => {
    const editing = state.venues.some((x) => x.id === v.id); // a built-in pitch is added as an override the first time
    if (editing) onUpdateVenue(v); else onAddVenue(v);
    const target = venueDialog && venueDialog.target;
    if (target === 'form') setForm((f) => ({ ...f, venue: v.id }));
    else if (target) {
      const m = state.matches.find((x) => x.id === target);
      if (m) onUpdate(withVenue(m, v));
      setChooserFor('');
    }
    setVenueDialog(null);
  };
  const deleteVenue = (venueId: string) => {
    onRemoveVenue(venueId);
    setForm((f) => (f.venue === venueId ? { ...f, venue: '' } : f));
    setVenueDialog(null);
  };

  const cardProps = { state, isAdmin, loggedIn, onUpdate, onRemove, onOpenVideos, onOpenSplit, onPickVenue: (m: Match) => setChooserFor(m.id) };
  const showMatch = (id: string) => {
    const el = document.getElementById(`match-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('flash');
    void el.offsetWidth; // restart the highlight animation
    el.classList.add('flash');
  };
  return (
    <section aria-label="Lịch đá">
      <div className="sc-fund-bar">
        <div className="sc-style-picker sc-fund-switch" role="tablist" aria-label="Lịch đá">
          <button type="button" role="tab" aria-selected={view === 'upcoming'} className={view === 'upcoming' ? 'on' : ''} onClick={() => setView('upcoming')}>
            Sắp diễn ra <b>{upcoming.length}</b>
          </button>
          <button type="button" role="tab" aria-selected={view === 'past'} className={view === 'past' ? 'on' : ''} onClick={() => setView('past')}>
            <i className="bx bx-history" aria-hidden="true"></i>Lịch đã đá <b>{past.length}</b>
          </button>
        </div>
      </div>

      {view === 'upcoming' ? (
        upcoming.length ? (
          <div className="sc-match-list">
            <MatchCard key={upcoming[0].id} match={upcoming[0]} featured {...cardProps} />
          </div>
        ) : (
          <p className="sc-empty">Chưa có lịch đá nào sắp tới.{isAdmin ? ' Tạo trận ở form bên dưới.' : ''}</p>
        )
      ) : past.length ? (
        <div className="sc-match-list">{past.map((m) => <MatchCard key={m.id} match={m} {...cardProps} />)}</div>
      ) : (
        <p className="sc-empty">Chưa có trận nào đã đá.</p>
      )}

      {view === 'upcoming' && (
        <>
          <MonthCalendar matches={state.matches} videos={state.videos} onPickMatch={showMatch}
            onPickEmptyDay={isAdmin ? (day) => { setForm((f) => ({ ...f, date: `${day}T19:00` })); setError(''); document.querySelector('.sc-match-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); } : undefined} />
          {isAdmin && (
            <form className="sc-panel sc-match-form" onSubmit={submit} noValidate>
              <h3>Tạo lịch đá</h3>
              <div className="sc-form-grid">
                <label><span>Ngày giờ</span><input type="datetime-local" value={form.date} onChange={(e) => { setForm({ ...form, date: e.target.value }); setError(''); }} /></label>
                <div className="sc-span-2 sc-venues">
                  <span className="sc-venues-label">Địa điểm</span>
                  <VenuePicker venues={venues} value={form.venue} onChange={(id) => { setForm({ ...form, venue: id }); setError(''); }}
                    onAdd={() => setVenueDialog({ target: 'form' })} onEdit={(v) => setVenueDialog({ venue: v, target: 'form' })} />
                </div>
                <label className="sc-span-2"><span>Ghi chú (tùy chọn)</span><input value={form.note} maxLength={200} placeholder="Mang áo màu, tiền sân..." onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
              </div>
              {error && <small className="sc-error" role="alert">{error}</small>}
              <button type="submit" className="sc-btn"><i className="bx bx-calendar-plus" aria-hidden="true"></i>Tạo trận</button>
            </form>
          )}

          {upcoming.length > 1 && (
            <>
              <h3 className="sc-section-title">Các trận tiếp theo</h3>
              <div className="sc-match-list">
                {upcoming.slice(1).map((m) => <MatchCard key={m.id} match={m} {...cardProps} />)}
              </div>
            </>
          )}
        </>
      )}

      {chooserMatch && !venueDialog && (
        <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && setChooserFor('')}>
          <div className="sc-dialog sc-venue-chooser" role="dialog" aria-modal="true" aria-labelledby="sc-chooser-title">
            <button type="button" className="sc-close" onClick={() => setChooserFor('')} aria-label="Đóng"><i className="bx bx-x"></i></button>
            <h2 id="sc-chooser-title">Chọn địa điểm</h2>
            <p className="sc-muted">{formatMatchDate(chooserMatch.date)}</p>
            <VenuePicker venues={venues} value={chooserMatch.venueId || ''}
              onChange={(id) => { const v = venues.find((x) => x.id === id); if (v) onUpdate(withVenue(chooserMatch, v)); setChooserFor(''); }}
              onAdd={() => setVenueDialog({ target: chooserMatch.id })} onEdit={(v) => setVenueDialog({ venue: v, target: chooserMatch.id })} />
          </div>
        </div>
      )}
      {venueDialog && <VenueDialog key={venueDialog.venue?.id || 'new'} venue={venueDialog.venue} onClose={() => setVenueDialog(null)} onSave={saveVenue}
        onRemove={venueDialog.venue && isPreset(venueDialog.venue.id) && !state.venues.some((x) => x.id === venueDialog.venue!.id) ? undefined : deleteVenue}
        restoreDefault={Boolean(venueDialog.venue && isPreset(venueDialog.venue.id))} />}
    </section>
  );
};

export default ScheduleTab;
