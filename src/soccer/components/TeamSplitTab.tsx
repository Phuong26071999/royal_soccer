import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Member, PosterStyle, SoccerState } from '../types';
import { shuffle, splitAvoiding, lastSTeams, tierCounts, goalkeeperOf } from '../teamSplit';
import { TIERS, formatMatchDate, shortName, teamPower } from '../utils';
import { POSTER_BGS } from '../posterBg';
import Avatar from './Avatar';
import { CLUBS } from '../clubs';
import { renderLineupSheet } from '../lineupSheet';

interface Props {
  state: SoccerState;
  isAdmin: boolean;
  onSaveToMatch: (matchId: string, teams: string[][]) => void;
  /** Records the current split (starters + subs per team) as a finished match in the history. */
  onSaveHistory: (teams: string[][]) => void;
  /** Match opened from its card ("Chia đội"): its lineup/attendance seeds the split and it is preselected for saving. */
  focusMatchId?: string;
  /** Saves the poster look (background + team logos) so the Zalo picture matches. */
  onPosterStyle: (style: PosterStyle) => void;
}

/** Local copy of a club's crest (a canvas can't use the hot-linked ones). */
const crestSrc = (clubId: string) => CLUBS.find((c) => c.id === clubId)?.crest.replace('https://crests.football-data.org/', '/crests/');
const TEAM_SIZE = 5; // 5v5 pitch
const GK_SLOT = 4;   // pitch slot 'TM': the goalkeeper
// Formation 1-2-2, strongest players first: [depth from own goal %, lateral %] + label. Overflow (>5) lines up at the back.
const SLOTS: { d: number; l: number; pos: string }[] = [
  { d: 62, l: 28, pos: 'TĐ' }, { d: 62, l: 72, pos: 'TĐ' }, { d: 34, l: 28, pos: 'HV' }, { d: 34, l: 72, pos: 'HV' }, { d: 10, l: 50, pos: 'TM' },
];
const slotOf = (i: number) => SLOTS[i] || { d: 86, l: 12 + ((i - SLOTS.length) * 20) % 80, pos: '' };
const slotStyle = (i: number) => { const { d, l } = slotOf(i); return { '--d': d, '--l': l, '--i': i } as React.CSSProperties; };
type Zone = 'team1' | 'team2' | 'sub1' | 'sub2' | 'bench' | 'absent';
const ZONE_LABEL: Record<Zone, string> = { team1: 'Đội 1', team2: 'Đội 2', sub1: 'Dự bị Đội 1', sub2: 'Dự bị Đội 2', bench: 'Chưa xếp', absent: 'Vắng' };
const isUpcoming = (date: string) => new Date(date).getTime() >= Date.now() - 3 * 3600 * 1000;

/** The chosen match's lineup: its saved teams, and anyone not marked as attending sits out. */
function initialZones(state: SoccerState, matchId?: string): Record<string, Zone> {
  const match = state.matches.find((m) => m.id === matchId);
  const zones: Record<string, Zone> = {};
  if (!match) return zones;
  if (match.attendees) state.members.forEach((m) => { if (!match.attendees!.includes(m.id)) zones[m.id] = 'absent'; });
  if (match.teams.length === 2) {
    // saved teams list starters first, then subs
    match.teams[0].forEach((id, i) => { zones[id] = i < TEAM_SIZE ? 'team1' : 'sub1'; });
    match.teams[1].forEach((id, i) => { zones[id] = i < TEAM_SIZE ? 'team2' : 'sub2'; });
  }
  return zones;
}

/** Saved teams list starters in slot order, so the 5th (index 4) is the goalkeeper. */
function initialSlots(state: SoccerState, matchId?: string): Record<string, number> {
  const match = state.matches.find((m) => m.id === matchId);
  const slots: Record<string, number> = {};
  if (match?.teams.length === 2) match.teams.forEach((ids) => ids.slice(0, TEAM_SIZE).forEach((id, i) => { slots[id] = i; }));
  return slots;
}

/** Match the tab opens on: the one asked for, else the next upcoming. */
const defaultMatchId = (state: SoccerState, focus?: string) =>
  focus || state.matches.filter((m) => isUpcoming(m.date)).sort((a, b) => a.date.localeCompare(b.date))[0]?.id || '';

const SKIN = ['#f1c9a5', '#e0ac82', '#c68a63', '#8d5a3b'];
const skinOf = (id: string) => SKIN[Array.from(id).reduce((h, c) => h + c.charCodeAt(0), 0) % SKIN.length];

/** Full kit under the avatar head: shirt with number, shorts, bare legs, socks and boots. */
const Jersey = ({ number, id }: { number: number | null; id: string }) => (
  <svg className="sc-jersey" viewBox="0 0 64 98" aria-hidden="true" style={{ '--skin': skinOf(id) } as React.CSSProperties}>
    <rect className="sc-skin" x="17" y="72" width="11" height="14" rx="3" />
    <rect className="sc-skin" x="36" y="72" width="11" height="14" rx="3" />
    <rect className="sc-sock" x="16.5" y="82" width="12" height="11" rx="2" />
    <rect className="sc-sock" x="35.5" y="82" width="12" height="11" rx="2" />
    <path className="sc-boot" d="M15 92h14.5v5.2H12.5c0-2.600 1-4.200 2.500-5.200Zm19.500 0H49c1.500 1 2.500 2.600 2.500 5.200H34.500Z" />
    <path className="sc-shorts" d="M14 54h36l3 22H34.500l-2.500-9-2.500 9H11Z" />
    <path d="M20 2 8 8 1 22l10 6 4-5v35h34V23l4 5 10-6-7-14-12-6c-3 6-21 6-24 0Z" />
    <path className="sc-shade" d="M32 7.6V58h17V23l4 5 10-6-7-14-12-6c-1.4 3-6.4 5.4-12 5.6Z" />
    <path className="sc-collar" d="M23.5 3.2c3.4 6.2 13.6 6.2 17 0" />
    <text x="32" y="43" textAnchor="middle">{number ?? '–'}</text>
  </svg>
);

const TeamSplitTab = ({ state, isAdmin, onSaveToMatch, onSaveHistory, focusMatchId, onPosterStyle }: Props) => {
  const [matchId, setMatchId] = useState(() => defaultMatchId(state, focusMatchId));
  const [zones, setZones] = useState<Record<string, Zone>>(() => initialZones(state, matchId));
  const pickMatch = (id: string) => { setMatchId(id); setZones(initialZones(state, id)); setSlots(initialSlots(state, id)); setSelected(null); };
  // pitch slot (0-4, 4 = goalkeeper) a starter was put on by hand; anyone without one fills the free slots, strongest first
  const [slots, setSlots] = useState<Record<string, number>>(() => initialSlots(state, matchId));
  const [overSlot, setOverSlot] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overZone, setOverZone] = useState<Zone | null>(null);
  const [copied, setCopied] = useState(false);
  const ghostRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; x: number; y: number; active: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [shuffling, setShuffling] = useState(false);
  const [dealKey, setDealKey] = useState(0);
  const shuffleTimer = useRef(0);
  const stopShuffle = useRef<() => void>(() => {});
  useEffect(() => () => stopShuffle.current(), []);
  const pitchRef = useRef<HTMLDivElement>(null);
  const [poster, setPoster] = useState(false);
  const [posterBg, setPosterBg] = useState(state.poster?.bg || '');
  const [logos, setLogos] = useState<{ team1: string; team2: string }>({ team1: state.poster?.logo1 || '', team2: state.poster?.logo2 || '' });
  // every change of the look is kept on the site (admins), so the Zalo bot draws the same picture
  const setLook = (bg: string, next: { team1: string; team2: string }) => {
    setPosterBg(bg);
    setLogos(next);
    if (isAdmin) onPosterStyle({ bg, logo1: next.team1, logo2: next.team2 });
  };
  const [posterMsg, setPosterMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [posterBusy, setPosterBusy] = useState(false);

  const nextMatch = state.matches.filter((m) => isUpcoming(m.date)).sort((a, b) => a.date.localeCompare(b.date))[0];
  const posterInfo = nextMatch ? `${formatMatchDate(nextMatch.date)}|${[nextMatch.location, nextMatch.address].filter(Boolean).join(' · ')}` : 'Giao hữu|';

  // both teams in ONE picture, the same sheet the Zalo bot sends
  const posterBlob = (type?: 'image/png' | 'image/jpeg') => renderLineupSheet({
    when: posterInfo.split('|')[0], place: posterInfo.split('|')[1], bg: posterBg,
    teams: (['team1', 'team2'] as const).map((z) => ({
      name: ZONE_LABEL[z],
      logo: crestSrc(logos[z]),
      members: squad(z).map((m) => ({ name: m.name, number: m.number, tier: m.tier })),
    })),
  }, type);
  const [posterUrl, setPosterUrl] = useState('');
  useEffect(() => {
    if (!poster) return undefined;
    let url = '';
    let stale = false;
    posterBlob().then((blob) => {
      if (stale) return;
      url = URL.createObjectURL(blob);
      setPosterUrl(url);
    }).catch((err) => setPosterMsg({ text: err instanceof Error ? err.message : 'Không tạo được ảnh.', error: true }));
    return () => { stale = true; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poster, posterBg, logos, zones, posterInfo]);
  const downloadPoster = async () => {
    setPosterBusy(true);
    try {
      const url = URL.createObjectURL(await posterBlob());
      const a = document.createElement('a');
      a.href = url;
      a.download = 'doi-hinh.jpg';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setPosterMsg({ text: 'Đã tải ảnh poster.' });
    } catch (err) {
      setPosterMsg({ text: err instanceof Error ? err.message : 'Không tạo được ảnh.', error: true });
    } finally {
      setPosterBusy(false);
    }
  };
  // Copy straight to the clipboard; browsers without image clipboard support get the PNG as a download instead.
  const copyPoster = async () => {
    setPosterBusy(true);
    setPosterMsg(null);
    try {
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') throw new Error('unsupported');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': posterBlob('image/png') })]);
      setPosterMsg({ text: 'Đã sao chép ảnh. Dán thẳng vào Zalo, Messenger...' });
      setPosterBusy(false);
    } catch {
      setPosterBusy(false);
      setPosterMsg({ text: 'Trình duyệt chưa cho sao chép ảnh, đang tải về thay thế.' });
      await downloadPoster();
    }
  };
  const sectionRef = useRef<HTMLElement>(null);
  const prevPos = useRef(new Map<string, { x: number; y: number; slot: string }>());
  const lastDeal = useRef(0);
  const lastZones = useRef(zones);
  const [dealing, setDealing] = useState(false);

  // FLIP: whenever someone changes zone (drag, tap-move, shuffle flicker) the shirt glides from where it was instead of teleporting.
  useLayoutEffect(() => {
    const root = sectionRef.current;
    if (!root) return;
    const o = root.getBoundingClientRect();
    const moved = lastZones.current !== zones;
    lastZones.current = zones;
    const skip = !moved || dealKey !== lastDeal.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    lastDeal.current = dealKey;
    const next = new Map<string, { x: number; y: number; slot: string }>();
    root.querySelectorAll<HTMLElement>('[data-mid]').forEach((el) => {
      const id = el.dataset.mid as string;
      const b = el.getBoundingClientRect();
      // slot = zone + index inside it: only players whose zone or slot changed glide, so layout shifts elsewhere don't animate everyone
      const host = el.closest('[data-zone]');
      const slot = `${host?.getAttribute('data-zone')}:${Array.from(host?.querySelectorAll('[data-mid]') || []).indexOf(el)}`;
      const pos = { x: b.left - o.left, y: b.top - o.top, slot };
      next.set(id, pos);
      const prev = prevPos.current.get(id);
      if (!prev || skip || prev.slot === slot) return;
      const dx = prev.x - pos.x;
      const dy = prev.y - pos.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) {
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: shuffling ? 100 : 420, easing: 'cubic-bezier(.2,.9,.3,1.1)' });
      }
    });
    prevPos.current = next;
  }); // every render, so positions stay fresh when layout shifts without a zone change

  // After the real split lands, every shirt flies in from the centre circle: measure its offset before first paint.
  useLayoutEffect(() => {
    const pitch = pitchRef.current;
    if (!dealKey || !pitch) return;
    const box = pitch.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    pitch.querySelectorAll<HTMLElement>('.sc-token').forEach((el) => {
      const b = el.getBoundingClientRect();
      el.style.setProperty('--fx', `${cx - (b.left + b.width / 2)}px`);
      el.style.setProperty('--fy', `${cy - (b.top + b.height / 2)}px`);
    });
    if (navigator.vibrate) navigator.vibrate(25);
  }, [dealKey]);

  const zoneOf = useCallback((id: string): Zone => zones[id] || 'bench', [zones]);
  const byZone = useMemo(() => {
    const groups: Record<Zone, Member[]> = { team1: [], team2: [], sub1: [], sub2: [], bench: [], absent: [] };
    state.members.forEach((m) => groups[zoneOf(m.id)].push(m));
    (Object.keys(groups) as Zone[]).forEach((z) => groups[z].sort((a, b) => b.tier - a.tier || a.name.localeCompare(b.name, 'vi')));
    return groups;
  }, [state.members, zoneOf]);
  const upcoming = state.matches.filter((m) => isUpcoming(m.date)).sort((a, b) => a.date.localeCompare(b.date));
  const playing = state.members.filter((m) => zoneOf(m.id) !== 'absent');
  const selectedMember = state.members.find((m) => m.id === selected) || null;

  const isFull = (zone: Zone, id: string) => (zone === 'team1' || zone === 'team2') && zoneOf(id) !== zone && byZone[zone].length >= TEAM_SIZE;

  /** The five pitch spots of a team (null = empty): hand-placed players on their slot, the rest fill what is free. */
  const lineup = (zone: 'team1' | 'team2'): (Member | null)[] => {
    const out: (Member | null)[] = Array(TEAM_SIZE).fill(null);
    const rest: Member[] = [];
    byZone[zone].forEach((m) => {
      const s = slots[m.id];
      if (s != null && s < TEAM_SIZE && !out[s]) out[s] = m; else rest.push(m);
    });
    rest.forEach((m) => { const i = out.indexOf(null); if (i >= 0) out[i] = m; });
    return out;
  };

  const move = (id: string, zone: Zone, slot?: number) => {
    const nextSlots = { ...slots };
    delete nextSlots[id];
    if (slot != null && (zone === 'team1' || zone === 'team2')) {
      const spots = lineup(zone);
      const occupant = spots[slot];
      if (occupant?.id === id) return;
      const from = zoneOf(id);
      const fromIdx = from === zone ? spots.findIndex((m) => m?.id === id) : -1;
      if (occupant) {
        // dropped on someone: swap places (inside the team) or swap teams/zones with them
        if (from !== zone) setZones((prev) => ({ ...prev, [id]: zone, [occupant.id]: from }));
        delete nextSlots[occupant.id];
        if (fromIdx >= 0) nextSlots[occupant.id] = fromIdx;
        else if (from === 'team1' || from === 'team2') { const idx = lineup(from).findIndex((m) => m?.id === id); if (idx >= 0) nextSlots[occupant.id] = idx; }
      } else {
        if (isFull(zone, id)) return;
        setZones((prev) => ({ ...prev, [id]: zone }));
      }
      nextSlots[id] = slot;
      setSlots(nextSlots);
      setSelected(null);
      return;
    }
    if (isFull(zone, id)) return;
    setZones((prev) => ({ ...prev, [id]: zone }));
    setSlots(nextSlots);
    setSelected(null);
  };

  // Slot-machine feel: players flicker between the halves for ~1s, then the real split lands and chips pop in one by one.
  const randomize = () => {
    if (shuffling) return;
    // 5v5: a random 10 take the pitch (split fairly), the rest are split fairly into each team's subs.
    // keepers (like to play in goal) always start, so each team can get one
    const order = [...shuffle(playing.filter((m) => m.keeper)), ...shuffle(playing.filter((m) => !m.keeper))];
    // S players who were teammates in the latest match are kept apart
    const target = state.matches.find((m) => m.id === matchId);
    const [t1, t2] = splitAvoiding(order.slice(0, TEAM_SIZE * 2), 2, lastSTeams(state.members, state.matches, target?.date, matchId));
    // subs: strongest first, each goes to the team with fewer subs, then the lower total power (starters + subs)
    const s1: Member[] = [];
    const s2: Member[] = [];
    [...order.slice(TEAM_SIZE * 2)].sort((a, b) => b.tier - a.tier).forEach((m) => {
      const to1 = s1.length !== s2.length ? s1.length < s2.length : teamPower([...t1, ...s1]) <= teamPower([...t2, ...s2]);
      (to1 ? s1 : s2).push(m);
    });
    const base: Record<string, Zone> = {};
    state.members.forEach((m) => { base[m.id] = zoneOf(m.id) === 'absent' ? 'absent' : 'bench'; });
    const final = { ...base };
    t1.forEach((m) => { final[m.id] = 'team1'; });
    t2.forEach((m) => { final[m.id] = 'team2'; });
    s1.forEach((m) => { final[m.id] = 'sub1'; });
    s2.forEach((m) => { final[m.id] = 'sub2'; });
    setShuffling(true);
    setSelected(null);
    // in goal: the team's keeper, else its best voted GK
    setSlots(Object.fromEntries([t1, t2].map(goalkeeperOf).filter((m): m is Member => !!m).map((m) => [m.id, GK_SLOT])));
    const tick = window.setInterval(() => {
      const preview = { ...base };
      shuffle(playing).forEach((m, i) => { preview[m.id] = i < TEAM_SIZE ? 'team1' : i < TEAM_SIZE * 2 ? 'team2' : i % 2 ? 'sub1' : 'sub2'; });
      setZones(preview);
    }, 110);
    shuffleTimer.current = window.setTimeout(() => {
      window.clearInterval(tick);
      setZones(final);
      setDealKey((k) => k + 1);
      setShuffling(false);
      setDealing(true);
      window.setTimeout(() => setDealing(false), 2300);
    }, 1000);
    stopShuffle.current = () => { window.clearInterval(tick); window.clearTimeout(shuffleTimer.current); };
  };

  const reset = () => {
    setSlots({});
    setZones((prev) => Object.fromEntries(state.members.map((m) => [m.id, prev[m.id] === 'absent' ? 'absent' : 'bench'])) as Record<string, Zone>);
    setSelected(null);
  };

  // Pointer-based drag: works with mouse anywhere on a chip and with touch from the grip handle.
  const zoneAt = (x: number, y: number): Zone | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-zone]');
    return (el?.getAttribute('data-zone') as Zone) || null;
  };
  const slotAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest('[data-slot]');
    const zone = el?.closest('[data-zone]')?.getAttribute('data-zone');
    const n = Number(el?.getAttribute('data-slot'));
    return el && (zone === 'team1' || zone === 'team2') ? { zone: zone as Zone, slot: n, key: `${zone}:${n}` } : null;
  };
  const onPointerDown = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return;
    if (e.pointerType === 'touch' && !(e.target as Element).closest('.sc-grip')) return;
    drag.current = { id, x: e.clientX, y: e.clientY, active: false };
    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {
      // Pointer already released; the drag still works without capture.
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.active && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) {
      d.active = true;
      setDraggingId(d.id);
      setSelected(null);
    }
    if (!d.active) return;
    if (ghostRef.current) ghostRef.current.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    // Auto-scroll near the top/bottom edge so off-screen zones (e.g. the bench on phones) are reachable.
    const edge = 70;
    // 'instant' overrides the site-wide smooth scrolling, which lags behind the finger.
    if (e.clientY > window.innerHeight - edge) window.scrollBy({ top: 14, behavior: 'instant' as ScrollBehavior });
    else if (e.clientY < edge + 80) window.scrollBy({ top: -14, behavior: 'instant' as ScrollBehavior });
    const zone = zoneAt(e.clientX, e.clientY);
    setOverZone((prev) => (prev === zone ? prev : zone));
    setOverSlot(slotAt(e.clientX, e.clientY)?.key || '');
  };
  const endDrag = (e: React.PointerEvent, cancelled = false) => {
    const d = drag.current;
    drag.current = null;
    if (d?.active) {
      suppressClick.current = true;
      const zone = cancelled ? null : zoneAt(e.clientX, e.clientY);
      const spot = cancelled ? null : slotAt(e.clientX, e.clientY);
      if (spot) move(d.id, spot.zone, spot.slot);
      else if (zone) move(d.id, zone);
    }
    setOverSlot('');
    setDraggingId(null);
    setOverZone(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelected(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Team strength counts the whole squad: starters + that team's subs.
  const squad = (zone: 'team1' | 'team2') => [...lineup(zone).filter((m): m is Member => !!m), ...byZone[zone === 'team1' ? 'sub1' : 'sub2']];
  const shareText = (['team1', 'team2'] as const)
    .map((z) => {
      const subs = byZone[z === 'team1' ? 'sub1' : 'sub2'];
      return `${ZONE_LABEL[z]} (sức mạnh ${teamPower(squad(z))}): ${byZone[z].map((m) => m.name).join(', ') || 'chưa có ai'}${subs.length ? `\nDự bị: ${subs.map((m) => m.name).join(', ')}` : ''}`;
    })
    .join('\n');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Sao chép danh sách đội:', shareText);
    }
  };

  const chip = (m: Member, variant: 'token' | 'pill', index = 0) => (
    <button key={`${m.id}-${dealKey}`} data-mid={m.id} data-slot={variant === 'token' ? index : undefined} type="button" style={variant === 'token' ? slotStyle(index) : undefined}
      className={`sc-${variant}${variant === 'token' && index === GK_SLOT ? ' gk' : ''}${overSlot && variant === 'token' && overSlot.endsWith(`:${index}`) && draggingId !== m.id ? ' over-slot' : ''}${selected === m.id ? ' selected' : ''}${draggingId === m.id ? ' lifted' : ''}${dealing ? ' dealt' : ''}`}
      aria-pressed={selected === m.id}
      aria-label={`${m.name}, tier ${TIERS[m.tier].label}. Bấm để chọn rồi bấm khu vực muốn chuyển tới.`}
      onPointerDown={(e) => onPointerDown(e, m.id)} onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(e)} onPointerCancel={(e) => endDrag(e, true)}
      onClick={() => {
        if (suppressClick.current) { suppressClick.current = false; return; }
        setSelected((cur) => (cur === m.id ? null : m.id));
      }}>
      <span className="sc-grip" aria-hidden="true"><i className="bx bx-grid-vertical"></i></span>
      {variant === 'token'
        ? <span className="sc-token-avatar sc-figure"><Avatar member={m} size={36} /><Jersey number={m.number} id={m.id} /></span>
        : <span className="sc-token-avatar"><Avatar member={m} size={30} /><span className={`sc-tier t${m.tier}`}>{TIERS[m.tier].label}</span></span>}
      <span className="sc-token-name">{shortName(m.name)}</span>
    </button>
  );

  const dropTarget = (zone: Zone) => selectedMember && zoneOf(selectedMember.id) !== zone && !isFull(zone, selectedMember.id) && (
    <button type="button" className="sc-drop-here" onClick={() => move(selectedMember.id, zone)}>
      <i className="bx bx-down-arrow-circle" aria-hidden="true"></i> Chuyển {selectedMember.name} vào {ZONE_LABEL[zone]}
    </button>
  );

  // Pitch half: only the players (shirt + name); team info lives outside, in teamInfo().
  const half = (zone: 'team1' | 'team2') => {
    const sub = zone === 'team1' ? 'sub1' : 'sub2';
    return (
      <div className={`sc-half ${zone}${overZone === zone ? ' over' : ''}`} data-zone={zone}>
        <div className="sc-tokens">
          {lineup(zone).map((m, i) => (m ? chip(m, 'token', i) : (
            <span key={`slot-${i}`} className={`sc-slot${i === GK_SLOT ? ' gk' : ''}${overSlot === `${zone}:${i}` ? ' over-slot' : ''}`} data-slot={i} style={slotStyle(i)}
              onClick={() => selectedMember && move(selectedMember.id, zone, i)}><i></i></span>
          )))}
        </div>
        <div className={`sc-bench${overZone === sub ? ' over' : ''}`} data-zone={sub}>
          <b>Dự bị</b>
          {byZone[sub].map((m) => chip(m, 'pill'))}
          {!byZone[sub].length && <span className="sc-bench-empty">Kéo cầu thủ vào đây</span>}
          {dropTarget(sub)}
        </div>
      </div>
    );
  };

  const teamInfo = (zone: 'team1' | 'team2') => {
    const team = squad(zone);
    const subs = byZone[zone === 'team1' ? 'sub1' : 'sub2'].length;
    return (
      <div className={`sc-teaminfo ${zone}${overZone === zone ? ' over' : ''}`} data-zone={zone}>
        <div className="sc-half-head">
          <h3><span className="sc-kit" aria-hidden="true"></span>{ZONE_LABEL[zone]}</h3>
          <div className="sc-half-score"><b key={teamPower(team)}>{teamPower(team)}</b><small>sức mạnh</small></div>
        </div>
        <div className="sc-half-meta">
          <span>{byZone[zone].length}/{TEAM_SIZE} người{subs ? ` + ${subs} dự bị` : ''}</span>
          {tierCounts(team).map(({ tier, count }) => <span key={tier} className={`sc-tier-count t${tier}`}>{TIERS[tier].label}×{count}</span>)}
        </div>
        {dropTarget(zone)}
      </div>
    );
  };

  const sideline = (zone: Zone, icon: string, empty: string) => (
    <div key={zone} className={`sc-sideline ${zone}${overZone === zone ? ' over' : ''}`} data-zone={zone}>
      <div className="sc-sideline-head">
        <h3><i className={`bx ${icon}`} aria-hidden="true"></i>{ZONE_LABEL[zone]}</h3>
        <span>{byZone[zone].length}</span>
      </div>
      {dropTarget(zone)}
      <div className="sc-chips-row">
        {byZone[zone].map((m) => chip(m, 'pill'))}
        {!byZone[zone].length && <p className="sc-zone-empty">{empty}</p>}
      </div>
    </div>
  );

  const diff = Math.abs(teamPower(squad('team1')) - teamPower(squad('team2')));
  return (
    <section ref={sectionRef} aria-label="Chia đội" className="sc-split">
      <div className="sc-split-bar">
        <h2 className="sc-h2">Chia đội</h2>
      </div>

      <div className="sc-split-tools">
        <label className="sc-select sc-split-match">
          <select aria-label="Trận đấu" value={matchId} onChange={(e) => pickMatch(e.target.value)}>
            <option value="">Chia tự do (không chọn trận)</option>
            {upcoming.map((m) => <option key={m.id} value={m.id}>{formatMatchDate(m.date)} - {m.location}</option>)}
          </select>
        </label>
        <div className="sc-row-gap">
          <button type="button" className="sc-btn icon" title="Chia ngẫu nhiên" aria-label="Chia ngẫu nhiên" onClick={randomize} disabled={playing.length < 2 || shuffling}>
            <i className={`bx bx-shuffle${shuffling ? ' bx-flashing' : ''}`} aria-hidden="true"></i>
          </button>
          <button type="button" className="sc-btn ghost icon" title="Xếp lại" aria-label="Xếp lại" onClick={reset}><i className="bx bx-reset" aria-hidden="true"></i></button>
          <button type="button" className="sc-btn ghost icon" title="Poster đội hình" aria-label="Poster đội hình" onClick={() => { setPoster(true); setPosterMsg(null); }} disabled={!byZone.team1.length && !byZone.team2.length}>
            <i className="bx bx-image-alt" aria-hidden="true"></i>
          </button>
          <button type="button" className="sc-btn ghost icon" title="Sao chép gửi nhóm" aria-label="Sao chép gửi nhóm" onClick={copy}>
            <i className={`bx ${copied ? 'bx-check' : 'bx-copy'}`} aria-hidden="true"></i>
          </button>
          {isAdmin && (
            <button type="button" className="sc-btn ghost icon" title="Lưu vào lịch sử đấu" aria-label="Lưu vào lịch sử đấu" disabled={!byZone.team1.length || !byZone.team2.length}
              onClick={() => onSaveHistory([squad('team1'), squad('team2')].map((t) => t.map((m) => m.id)))}>
              <i className="bx bx-history" aria-hidden="true"></i>
            </button>
          )}
          {isAdmin && (
            <button type="button" className="sc-btn ghost icon" title={matchId ? 'Lưu đội hình vào trận' : 'Chọn trận để lưu đội hình'} aria-label="Lưu đội hình vào trận" disabled={!matchId || !byZone.team1.length || !byZone.team2.length}
              onClick={() => onSaveToMatch(matchId, [squad('team1'), squad('team2')].map((t) => t.map((m) => m.id)))}>
              <i className="bx bx-save" aria-hidden="true"></i>
            </button>
          )}
        </div>
      </div>

      <div className="sc-teaminfos">
        {teamInfo('team1')}
        <span className={`sc-balance${diff <= 2 ? ' fair' : ''}`}>{diff === 0 ? 'Cân bằng' : `Lệch ${diff}`}</span>
        {teamInfo('team2')}
      </div>

      <div ref={pitchRef} className={`sc-pitch${shuffling ? ' shuffling' : ''}`}>
        {half('team1')}
        <div className="sc-pitch-center" aria-hidden="true"></div>
        {half('team2')}
        {shuffling && <span className="sc-ball" aria-hidden="true"><i className="bx bx-football"></i></span>}
        {dealKey > 0 && !shuffling && (
          <div key={dealKey} className="sc-kickoff" aria-hidden="true">
            <i></i><i></i><i></i>
            <b>Ra sân!</b>
          </div>
        )}
      </div>

      <div className="sc-sidelines">
        {sideline('bench', 'bx-list-ul', 'Mọi người đã có đội')}
        {sideline('absent', 'bx-user-x', 'Kéo người không đi đá vào đây')}
      </div>

      {poster && (
        <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && setPoster(false)}>
          <div className="sc-dialog sc-poster-dialog" role="dialog" aria-modal="true" aria-label="Poster đội hình">
            <button type="button" className="sc-close" onClick={() => setPoster(false)} aria-label="Đóng"><i className="bx bx-x"></i></button>
            <div className="sc-poster-tools">
              <label className="sc-select"><span>Nền</span>
                <select value={posterBg} onChange={(e) => setLook(e.target.value, logos)}>
                  <option value="">Màu xanh sân cỏ</option>
                  {POSTER_BGS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                </select>
              </label>
              {(['team1', 'team2'] as const).map((z) => (
                <label className="sc-select" key={z}><span>{ZONE_LABEL[z]}</span>
                  <select value={logos[z]} onChange={(e) => setLook(posterBg, { ...logos, [z]: e.target.value })}>
                    <option value="">Không</option>
                    {CLUBS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {posterUrl ? (
              <div className="sc-poster-frame">
                <img className="sc-poster-sheet" src={posterUrl} alt="Đội hình hai đội" />
                <div className="sc-poster-icons">
                  <button type="button" className="sc-poster-icon" onClick={copyPoster} disabled={posterBusy} title="Sao chép ảnh" aria-label="Sao chép ảnh">
                    <i className={`bx ${posterBusy ? 'bx-loader-alt bx-spin' : 'bx-copy-alt'}`} aria-hidden="true"></i>
                  </button>
                  <button type="button" className="sc-poster-icon" onClick={downloadPoster} disabled={posterBusy} title="Tải ảnh JPG" aria-label="Tải ảnh JPG">
                    <i className="bx bx-download" aria-hidden="true"></i>
                  </button>
                </div>
              </div>
            ) : <p className="sc-muted">Đang tạo ảnh...</p>}
            {posterMsg && <p className={posterMsg.error ? 'sc-error' : 'sc-muted sc-poster-hint'} role="status">{posterMsg.text}</p>}
          </div>
        </div>
      )}

      <div className="sc-ghost" ref={ghostRef} aria-hidden="true" hidden={!draggingId}>
        {draggingId && (() => {
          const m = state.members.find((x) => x.id === draggingId);
          return m ? <span className="sc-chip-ghost"><Avatar member={m} size={30} />{m.name}</span> : null;
        })()}
      </div>
    </section>
  );
};

export default TeamSplitTab;
