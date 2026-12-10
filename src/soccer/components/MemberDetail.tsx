import React, { useCallback, useEffect, useRef, useState } from 'react';
import { uploadAvatar } from '../api';
import { CharacterLook, Member, SoccerState } from '../types';
import { lookOf } from '../character';
import CharacterStudioPanel from './CharacterStudioPanel';
import CharacterViewer from './CharacterViewer';
import { crestSrcFor } from '../character3dClient';
import { TIERS, formatMoney, monthKey, monthLabel, resizePhoto, resizeLogo, normalizeGiphyUrl, matchStatOf, matchTotals, memberLedger, currentFund, TITLE_MIN_VOTES, votersOf, titleCase } from '../utils';
import Avatar, { ClubBackdrop } from './Avatar';
import { CLUBS, CUSTOM_CLUB, DEFAULT_CARD_COLOR, clubColorOf, crestOf } from '../clubs';
import GifSearch from './GifSearch';
import { voterId, setVoterId } from '../api';

interface Props {
  member: Member;
  state: SoccerState;
  /** Can edit profile, tier, number, photo and goals (open to everyone). */
  isAdmin: boolean;
  /** Can change fund payments (needs the PIN). */
  fundUnlocked: boolean;
  onChange: (member: Member) => void;
  /** Votes (on) or takes back a vote for a fun title. */
  onVoteTitle: (memberId: string, title: string, on: boolean) => Promise<void>;
  onTogglePaid: (memberId: string, month: string) => void;
  onRemove: (memberId: string) => void;
  onClose: () => void;
}

/** Fun titles everyone can vote for, no typing needed. */
const PRESET_TITLES = [
  // vui vẻ, châm biếm
  'cá nhân', 'vua tốc độ', 'thú đẻo', 'lên công đéo về', 'xe tank cướp dò', 'người lego', 'không bao chuyền', 'tưởng mình là messi',
  'thánh sút lên trời', 'chân gỗ quốc dân', 'ngã nghề nghiệp', 'luật sư cãi trọng tài', 'bình luận viên', 'đến muộn về sớm',
  'thủ môn bất đắc dĩ', 'chạy bằng niềm tin', 'cầu thủ của tuần sau', 'lười như chưa từng chạy', 'vua bước 1', 'tiền đạo phòng ngự', 'nghệ sĩ nhân dân', 'cơn lốc đường bench', 'tiền đạo tàng hình', 'cục nam châm', 'đóng gạch cực mạnh', 'gprs',
  // khen thật lòng
  'vua phá lưới', 'bậc thầy kiến tạo', 'máy chạy bất tận', 'sát thủ vòng cấm', 'hậu vệ thép', 'người hùng phút 90',
];

type DetailTab = 'card' | 'photo' | 'stats' | 'titles' | 'fund';

const MemberDetail = ({ member, state, isAdmin, fundUnlocked, onChange, onVoteTitle, onTogglePaid, onRemove, onClose }: Props) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [meId, setMeId] = useState(voterId);
  const [name, setName] = useState(member.name);
  const [zaloName, setZaloName] = useState(member.zaloName || '');
  const [number, setNumber] = useState(member.number === null ? '' : String(member.number));
  const [numberError, setNumberError] = useState('');
  const [link, setLink] = useState(member.avatar.startsWith('https://') ? member.avatar : '');
  // Edits stay local until "Lưu" is pressed.
  const [tier, setTier] = useState(member.tier);
  const [tab, setTab] = useState<DetailTab>('card');
  // the ready-made titles are always listed (0 votes at first); most votes first, ties keep the list order
  const voted = member.titles || [];
  const titleList = [...PRESET_TITLES.map((text) => voted.find((t) => t.text.toLowerCase() === text) || { text, votes: [] as string[] }), ...voted.filter((t) => !PRESET_TITLES.includes(t.text.toLowerCase()))]
    .sort((a, b) => b.votes.length - a.votes.length);
  const fromMatches = matchTotals(state.matches, member.id);
  // goals/assists are not edited here: they come from the match history (plus any older hand-entered base)
  const goals = member.goals;
  const assists = member.assists || 0;
  const [avatar, setAvatar] = useState(member.avatar);
  const [club, setClub] = useState(member.club || '');
  const [clubName, setClubName] = useState(member.clubName || '');
  const [clubLogo, setClubLogo] = useState(member.clubLogo || '');
  const [clubColor, setClubColor] = useState(member.clubColor || '');
  const [look, setLook] = useState<CharacterLook>(() => lookOf(member));
  const [view3d, setView3d] = useState(false);
  const view3dRef = useRef(false);
  view3dRef.current = view3d;
  const [shape, setShape] = useState(member.avatarShape || 'circle');
  // One text box per attribute; empty = estimated from the rating.
  const [logoError, setLogoError] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  const logoFileRef = useRef<HTMLInputElement>(null);
  const [gifFor, setGifFor] = useState<'' | 'avatar' | 'logo'>('');
  const [logoDraft, setLogoDraft] = useState(member.clubLogo?.startsWith('https://') ? member.clubLogo : '');
  const [nameError, setNameError] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [uploading, setUploading] = useState(false);
  const thisMonth = monthKey();
  const activeFund = currentFund(state);
  const paidThisMonth = Boolean(activeFund && (activeFund.payments[thisMonth] || []).includes(member.id));
  const ledger = memberLedger(state, member.id);
  const paidMonths = ledger.paidMonths;
  const matchesPlayed = ledger.history.length;
  const draftNumber = number.trim() === '' ? null : Number(number);
  const sameNumber = draftNumber !== null ? state.members.find((m) => m.id !== member.id && m.number === draftNumber) : undefined;
  const preview = { ...member, name: name.trim() || member.name, avatar, club, clubName, clubLogo, clubColor, avatarShape: shape };
  const lookChanged = JSON.stringify(look) !== JSON.stringify(lookOf(member));
  const dirty = lookChanged || name.trim() !== member.name || zaloName.trim() !== (member.zaloName || '') || draftNumber !== member.number || tier !== member.tier
    || avatar !== member.avatar || shape !== (member.avatarShape || 'circle') || club !== (member.club || '')
    || (club === CUSTOM_CLUB && (clubName.trim() !== (member.clubName || '') || clubLogo !== (member.clubLogo || '') || clubColor !== (member.clubColor || '')));

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [confirming, setConfirming] = useState(false);
  const confirmingRef = useRef(false);
  confirmingRef.current = confirming;
  const requestClose = useCallback(() => {
    if (confirmingRef.current) { setConfirming(false); return; }
    if (dirtyRef.current) setConfirming(true);
    else onCloseRef.current();
  }, []);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !view3dRef.current && requestClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [requestClose]);

  const onPickLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setLogoError('');
    setLogoBusy(true);
    try {
      const uploaded = await uploadAvatar(`club-${member.id}`, await resizeLogo(file));
      setClubLogo(uploaded);
      setLogoDraft('');
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Không tải logo lên được.');
    } finally {
      setLogoBusy(false);
    }
  };
  /** Applies the typed logo link; returns the final logo URL, or null when the link is not usable. */
  const applyLogoDraft = (): string | null => {
    const typed = logoDraft.trim();
    if (!typed) return clubLogo;
    const url = typed ? normalizeGiphyUrl(typed) : '';
    if (url === null) { setLogoError('Link rút gọn gph.is chưa dùng được. Dùng link giphy.com/gifs/...'); return null; }
    if (!/^https:\/\//i.test(url)) { setLogoError('Link logo phải bắt đầu bằng https://'); return null; }
    setLogoError('');
    setClubLogo(url);
    setLogoDraft(url);
    return url;
  };

  const applyLink = () => {
    const typed = link.trim();
    const url = typed ? normalizeGiphyUrl(typed) : '';
    if (url === null) {
      setPhotoError('Link rút gọn gph.is chưa dùng được. Mở GIF trên Giphy rồi copy link giphy.com/gifs/...');
      return false;
    }
    if (url !== typed) setLink(url);
    if (url && !/^https:\/\//i.test(url)) {
      setPhotoError('Link ảnh phải bắt đầu bằng https://');
      return false;
    }
    setPhotoError('');
    if (url && url !== avatar) setAvatar(url);
    return true;
  };

  const save = () => {
    const trimmed = name.trim().slice(0, 60);
    if (!trimmed) { setNameError('Nhập tên thành viên.'); return; }
    setNameError('');
    if (number.trim() !== '' && (!Number.isInteger(draftNumber) || (draftNumber as number) < 0 || (draftNumber as number) > 99)) {
      setNumberError('Số áo từ 0 đến 99.');
      return;
    }
    let nextLogo = clubLogo;
    if (club === CUSTOM_CLUB && logoDraft.trim()) {
      const applied = applyLogoDraft();
      if (applied === null) return;
      nextLogo = applied;
    }
    const typed = link.trim();
    let nextAvatar = avatar;
    if (typed) {
      const url = normalizeGiphyUrl(typed);
      if (!applyLink()) return;
      if (url && url !== avatar) nextAvatar = url;
    }
    if (dirty || nextAvatar !== member.avatar) {
      onChange({ ...member, character: lookChanged ? look : member.character, name: trimmed, zaloName: zaloName.trim().slice(0, 60), number: draftNumber, tier, avatar: nextAvatar, club, clubName: club === CUSTOM_CLUB ? clubName.trim().slice(0, 40) : '', clubLogo: club === CUSTOM_CLUB ? nextLogo : '', clubColor: club === CUSTOM_CLUB ? clubColor : '', avatarShape: shape });
    }
    onClose();
  };

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError('');
    setUploading(true);
    try {
      const photo = await resizePhoto(file);
      const uploaded = await uploadAvatar(member.id, photo);
      setAvatar(uploaded);
      setLink('');
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Không tải ảnh lên được.');
    } finally {
      setUploading(false);
    }
  };

  const MatchPerfList = () => (
    <div className="sc-ledger">
      <h3>Từng trận đã đá</h3>
      {ledger.history.length ? (
        <ol className="sc-ledger-list">
          {ledger.history.map(({ match }) => {
            const stat = matchStatOf(match, member.id);
            const d = new Date(match.date);
            const when = Number.isNaN(d.getTime()) ? match.date
              : `${d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })} · ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
            return (
              <li key={match.id}>
                <i className="bx bx-football" aria-hidden="true"></i>
                <span className="sc-grow"><b>{when}</b><small>{match.location}</small></span>
                <span className="sc-ledger-perf" aria-label={`${stat.g} bàn, ${stat.a} kiến tạo`}>
                  <span title="Bàn thắng"><i className="bx bx-football" aria-hidden="true"></i>{stat.g}</span>
                  <span title="Kiến tạo"><i className="bx bx-send" aria-hidden="true"></i>{stat.a}</span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="sc-muted">Chưa tham gia buổi đá nào. Điểm danh ở tab Lịch đá để lưu lịch sử.</p>
      )}
    </div>
  );

  return (
    <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && requestClose()}>
      <div className="sc-dialog detail" role="dialog" aria-modal="true" aria-labelledby="sc-detail-name" tabIndex={-1} ref={dialogRef}>
        <button type="button" className="sc-close" onClick={requestClose} aria-label="Đóng"><i className="bx bx-x"></i></button>

        <div className="sc-detail-head">
          <span className="sc-club-wrap">
            <ClubBackdrop club={club} logo={clubLogo} />
            {isAdmin ? (
              <button type="button" className="sc-photo-btn" onClick={() => fileRef.current?.click()} disabled={uploading} aria-label="Đổi ảnh đại diện">
                <Avatar member={preview} size={88} />
                <span className="sc-photo-badge" aria-hidden="true"><i className={`bx ${uploading ? 'bx-loader-alt bx-spin' : 'bx-camera'}`}></i></span>
              </button>
            ) : <Avatar member={member} size={88} />}
          </span>
          <div className="sc-detail-id">
            {isAdmin ? (
              <>
                <label className="sc-field sc-field-name">
                  <span>Tên</span>
                  <input id="sc-detail-name" className="sc-name-input" value={name} maxLength={60}
                    onChange={(e) => { setName(e.target.value); setNameError(""); }}
                    onKeyDown={(e) => e.key === "Enter" && save()} />
                </label>
                <label className="sc-field sc-field-number">
                  <span>Số áo</span>
                  <input className="sc-number-input" inputMode="numeric" maxLength={2} value={number} placeholder="--"
                    onChange={(e) => { setNumber(e.target.value.replace(/[^0-9]/g, '')); setNumberError(""); }}
                    onKeyDown={(e) => e.key === "Enter" && save()} />
                </label>
              </>
            ) : (
              <>
                <h2 id="sc-detail-name">{member.name}</h2>
                <span className="sc-shirt big">{member.number ?? "--"}</span>
              </>
            )}
          </div>
        </div>
        <div className="sc-dtabs" role="tablist" aria-label="Thông tin thành viên">
          {([['card', 'Thẻ', 'bx-id-card'], ...(isAdmin ? [['photo', 'Ảnh', 'bx-image']] : []), ['stats', 'Thành tích', 'bx-football'], ['titles', 'Danh hiệu', 'bx-crown'], ['fund', 'Quỹ', 'bx-wallet']] as const).map(([key, label, icon]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'on' : ''} onClick={() => { setTab(key as DetailTab); dialogRef.current?.querySelector('.sc-dialog-body')?.scrollTo({ top: 0 }); }}>
              <i className={`bx ${icon}`} aria-hidden="true"></i>{label}
            </button>
          ))}
        </div>
        <div className="sc-dialog-body">
        {nameError && <small className="sc-error" role="alert">{nameError}</small>}
        {numberError && <small className="sc-error" role="alert">{numberError}</small>}
        {!numberError && sameNumber && <small className="sc-warn">Số {draftNumber} đang trùng với {sameNumber.name}.</small>}

        <div className="sc-dpane" hidden={tab !== 'card'}>
        <div className="sc-zalo-name">
          {isAdmin ? (
            <label className="sc-link-field"><span>Tên trên Zalo (bot dùng để tìm thành viên khi báo đóng quỹ, duyệt…)</span>
              <input value={zaloName} maxLength={60} placeholder="Tên hiển thị trong nhóm Zalo, VD: Hoangphuong" onChange={(e) => setZaloName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></label>
          ) : (
            <><span className="sc-label">Tên trên Zalo</span><span className="sc-muted">{member.zaloName || 'Chưa đặt'}</span></>
          )}
        </div>

        <div className="sc-tier-picker">
          <span className="sc-label">Tier (năng lực)</span>
          {isAdmin ? (
            <div className="sc-segment" role="radiogroup" aria-label="Tier">
              {[5, 4, 3, 2, 1].map((t) => (
                <button key={t} type="button" role="radio" aria-checked={tier === t}
                  className={`t${t}${tier === t ? ' on' : ''}`} onClick={() => setTier(t)}>
                  <b>{TIERS[t].label}</b><small>{TIERS[t].name}</small>
                </button>
              ))}
            </div>
          ) : (
            <div className="sc-tier-static"><b className={`sc-tier big t${member.tier}`}>{TIERS[member.tier].label}</b><span>{TIERS[member.tier].name}</span></div>
          )}
        <p className="sc-muted sc-tier-note">Tier quyết định điểm nền (D 50, C 60, B 70, A 80, S 90). Cứ 2 bàn thắng cộng thêm 1 điểm, tối đa +9. Thẻ đổi ngay khi bạn sửa tên, số áo, tier, bàn thắng hay ảnh.</p>
        </div>

        <div className="sc-club-picker">
          <span className="sc-label">Đội bóng yêu thích</span>
          {isAdmin ? (
            <div className="sc-club-list" role="radiogroup" aria-label="Đội bóng yêu thích">
              <button type="button" role="radio" aria-checked={!club} className={`none${!club ? ' on' : ''}`} onClick={() => setClub('')}>Không</button>
              {CLUBS.map((c) => (
                <button key={c.id} type="button" role="radio" aria-checked={club === c.id} title={c.name} aria-label={c.name}
                  className={club === c.id ? 'on' : ''} onClick={() => setClub(c.id)}>
                  <img src={c.crest} alt="" loading="lazy" referrerPolicy="no-referrer" />
                </button>
              ))}
              <button type="button" role="radio" aria-checked={club === CUSTOM_CLUB} className={`none${club === CUSTOM_CLUB ? ' on' : ''}`} onClick={() => setClub(CUSTOM_CLUB)}>
                <span><i className="bx bx-plus" aria-hidden="true"></i>Khác</span>
              </button>
            </div>
          ) : <span className="sc-muted">{crestOf(member)?.name || 'Chưa chọn'}</span>}
          {isAdmin && club === CUSTOM_CLUB && (
            <div className="sc-custom-club">
              <span className="sc-club-preview">{clubLogo ? <img src={clubLogo} alt="" referrerPolicy="no-referrer" onError={() => setLogoError('Không tải được logo từ link này.')} /> : <i className="bx bx-shield-quarter" aria-hidden="true"></i>}</span>
              <div className="sc-custom-club-fields">
                <label className="sc-link-field"><span>Tên đội</span>
                  <input value={clubName} maxLength={40} placeholder="VD: Hà Nội FC" onChange={(e) => setClubName(e.target.value)} /></label>
                <label className="sc-link-field sc-color-field"><span>Màu thẻ cầu thủ</span>
                  <input type="color" value={clubColor || DEFAULT_CARD_COLOR} onChange={(e) => setClubColor(e.target.value)} /></label>
                <label className="sc-link-field"><span>Link logo (https, hỗ trợ cả link Giphy)</span>
                  <input value={logoDraft} placeholder="https://..." maxLength={400}
                    onChange={(e) => { setLogoDraft(e.target.value); setLogoError(''); }}
                    onBlur={() => logoDraft.trim() && applyLogoDraft()} /></label>
                <div className="sc-row-gap">
                  <button type="button" className="sc-btn small" onClick={() => logoFileRef.current?.click()} disabled={logoBusy}>
                    <i className={`bx ${logoBusy ? 'bx-loader-alt bx-spin' : 'bx-image-add'}`} aria-hidden="true"></i>{logoBusy ? 'Đang tải lên' : 'Tải logo từ máy'}
                  </button>
                  <button type="button" className="sc-btn ghost small" onClick={() => setGifFor(gifFor === 'logo' ? '' : 'logo')}><i className="bx bx-search-alt" aria-hidden="true"></i>Tìm GIF</button>
                  {clubLogo && <button type="button" className="sc-btn ghost small" onClick={() => { setClubLogo(''); setLogoDraft(''); setLogoError(''); }}><i className="bx bx-trash" aria-hidden="true"></i>Xóa logo</button>}
                </div>
                {gifFor === 'logo' && <GifSearch onClose={() => setGifFor('')}
                  onPick={(url) => { setClubLogo(url); setLogoDraft(url); setLogoError(''); setGifFor(''); }} />}
                <input ref={logoFileRef} type="file" accept="image/*" hidden onChange={onPickLogo} />
                {logoError && <small className="sc-error" role="alert">{logoError}</small>}
              </div>
            </div>
          )}
        </div>

        {isAdmin && (
          <div className="sc-char-edit">
            <span className="sc-label">Nhân vật cầu thủ</span>
            <div className="sc-char-edit-body">
              <div className="sc-char-preview-col">
                <CharacterViewer inline look={look} color={clubColorOf({ club, clubColor })} crestSrc={crestSrcFor(crestOf({ club, clubName, clubLogo })?.crest)} number={draftNumber} name={name.trim() || member.name} />
                <button type="button" className="sc-btn small sc-char-preview-btn" onClick={() => setView3d(true)}><i className="bx bx-fullscreen" aria-hidden="true"></i>Toàn màn hình</button>
              </div>
              <CharacterStudioPanel look={look} setLook={setLook} clubColor={clubColorOf({ club, clubColor })} crestSrc={crestSrcFor(crestOf({ club, clubName, clubLogo })?.crest)} number={draftNumber} memberId={member.id} />
            </div>
          </div>
        )}

        </div>

        <div className="sc-dpane" hidden={tab !== 'photo'}>
        {isAdmin && (
          <div className="sc-admin-fields">
            <div className="sc-span-2 sc-photo-field">
              <span className="sc-label">Ảnh đại diện</span>
              <div className="sc-row-gap">
                <button type="button" className="sc-btn small" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  <i className={`bx ${uploading ? 'bx-loader-alt bx-spin' : 'bx-image-add'}`} aria-hidden="true"></i>
                  {uploading ? 'Đang tải lên' : 'Chọn ảnh từ máy'}
                </button>
                {avatar && (
                  <button type="button" className="sc-btn ghost small" disabled={uploading}
                    onClick={() => { setLink(''); setPhotoError(''); setAvatar(''); }}>
                    <i className="bx bx-trash" aria-hidden="true"></i>Xóa ảnh
                  </button>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickFile} />
              <div className="sc-shape-picker" role="radiogroup" aria-label="Khung ảnh đại diện">
                <span className="sc-label">Khung ảnh</span>
                {([['circle', 'Tròn'], ['rounded', 'Bo góc'], ['square', 'Vuông'], ['hex', 'Lục giác']] as const).map(([id, name]) => (
                  <button key={id} type="button" role="radio" aria-checked={shape === id} className={shape === id ? 'on' : ''} onClick={() => setShape(id)} title={name} aria-label={name}>
                    <span className={`sc-shape-chip ${id}`}></span><small>{name}</small>
                  </button>
                ))}
              </div>
              <label className="sc-link-field">
                <span>Hoặc dán link ảnh / link GIF từ Giphy</span>
                <input value={link} onChange={(e) => { setLink(e.target.value); setPhotoError(''); }} onBlur={applyLink} placeholder="https://..." maxLength={400} />
              </label>
              <button type="button" className="sc-btn ghost small sc-giphy" onClick={() => setGifFor(gifFor === 'avatar' ? '' : 'avatar')}>
                <i className="bx bx-search-alt" aria-hidden="true"></i>Tìm GIF
              </button>
              {gifFor === 'avatar' && <GifSearch onClose={() => setGifFor('')}
                onPick={(url) => { setLink(url); setAvatar(url); setPhotoError(''); setGifFor(''); }} />}
              {photoError && <small className="sc-error" role="alert">{photoError}</small>}
            </div>
          </div>
        )}
        </div>

        <div className="sc-dpane" hidden={tab !== 'stats'}>
        <div className="sc-detail-grid">
          <div className="sc-stat">
            <small>Bàn thắng</small>
            <b className="sc-goals"><i className="bx bx-football" aria-hidden="true"></i>{goals + fromMatches.goals}</b>
            <span className="sc-stat-note">Tính theo lịch sử đã đấu</span>
          </div>
          <div className="sc-stat">
            <small>Kiến tạo</small>
            <b className="sc-goals"><i className="bx bx-send" aria-hidden="true"></i>{assists + fromMatches.assists}</b>
            <span className="sc-stat-note">Tính theo lịch sử đã đấu</span>
          </div>
          <div className="sc-stat">
            <small>Số trận đã đá</small>
            <b>{matchesPlayed}</b>
          </div>
        </div>
          <MatchPerfList />
        </div>

        <div className="sc-dpane" hidden={tab !== 'titles'}>
          <p className="sc-muted">Mọi người bầu danh hiệu vui cho {member.name}. Mỗi người một phiếu. Cần {TITLE_MIN_VOTES} người bầu cho {member.name} thì danh hiệu nhiều phiếu nhất mới thành danh hiệu của {member.name} (hiện có {votersOf(member)}/{TITLE_MIN_VOTES} người).</p>
          <label className="sc-titles-me">Bạn là ai?{' '}
            <select value={state.members.some((m) => m.id === meId) ? meId : ''} onChange={(e) => { setVoterId(e.target.value); setMeId(e.target.value); }}>
              <option value="" disabled>Chọn tên của bạn</option>
              {state.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          {(() => {
            const voted = new Set(titleList.flatMap((t) => t.votes));
            const missing = state.members.filter((m) => m.id !== member.id && !voted.has(m.id));
            return missing.length > 0
              ? <p className="sc-muted sc-titles-missing"><b>Chưa bầu cho {member.name} ({missing.length}):</b> {missing.map((m) => m.name).join(', ')}</p>
              : <p className="sc-muted sc-titles-missing">Cả đội đã bầu cho {member.name} rồi.</p>;
          })()}
          <ul className="sc-titles">
                        {titleList.map((t, i) => {
              const mine = t.votes.includes(meId);
              return (
                <li key={t.text} className={i === 0 && t.votes.length > 0 && votersOf(member) >= TITLE_MIN_VOTES ? 'top' : ''}>
                  <span>{i === 0 && t.votes.length > 0 && votersOf(member) >= TITLE_MIN_VOTES && <i className="bx bx-crown" aria-hidden="true"></i>} {titleCase(t.text)}</span>
                  <button type="button" className={mine ? 'on' : ''} disabled={!isAdmin} aria-pressed={mine} onClick={() => onVoteTitle(member.id, t.text, !mine)}>
                    <i className="bx bx-like" aria-hidden="true"></i> {t.votes.length}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="sc-dpane" hidden={tab !== 'fund'}>
        <div className="sc-detail-grid one">
          <div className="sc-stat">
            <small>Quỹ {monthLabel(thisMonth).toLowerCase()}</small>
            <b className={!activeFund ? '' : paidThisMonth ? 'ok' : 'warn'}>{!activeFund ? '--' : paidThisMonth ? 'Đã đóng' : 'Chưa đóng'}</b>
            <span>{activeFund ? `${formatMoney(activeFund.fee)} · ${activeFund.name}` : 'Chưa có quỹ đang mở'}</span>
          </div>
        </div>
        {isAdmin && (
          <div className="sc-admin-fields">
            {!activeFund ? (
              <p className="sc-muted sc-span-2"><i className="bx bx-wallet" aria-hidden="true"></i> Chưa có quỹ nào đang mở. Tạo quỹ ở tab Quỹ để ghi nhận đóng quỹ.</p>
            ) : fundUnlocked ? (
              <button type="button" className={`sc-btn ${paidThisMonth ? 'ghost' : ''} sc-span-2`} onClick={() => onTogglePaid(member.id, thisMonth)}>
                <i className={`bx ${paidThisMonth ? 'bx-undo' : 'bx-check'}`} aria-hidden="true"></i>
                {paidThisMonth ? 'Đánh dấu chưa đóng' : 'Đánh dấu đã đóng quỹ'}
              </button>
            ) : (
              <p className="sc-muted sc-span-2"><i className="bx bx-lock-alt" aria-hidden="true"></i> Mở khóa quỹ ở tab Quỹ để cập nhật đóng quỹ.</p>
            )}
          </div>
        )}

        <div className="sc-ledger">
          <h3>Quỹ &amp; lịch sử đá</h3>
          <div className="sc-ledger-sum">
            <div>
              <small>Đã đóng quỹ</small>
              <b>{formatMoney(ledger.contributed)}</b>
              <span>{ledger.paidMonths.length} lượt đóng</span>
            </div>
            <div>
              <small>Chi phí các buổi đá</small>
              <b className="spent">{ledger.spent ? '-' : ''}{formatMoney(ledger.spent)}</b>
              <span>{ledger.history.length} buổi</span>
            </div>
            <div className={ledger.balance < 0 ? 'neg' : 'pos'}>
              <small>{ledger.balance < 0 ? 'Còn nợ' : 'Còn lại'}</small>
              <b>{formatMoney(Math.abs(ledger.balance))}</b>
              <span>{ledger.balance < 0 ? 'cần đóng thêm' : 'trong quỹ'}</span>
            </div>
          </div>
          {ledger.history.length ? (
            <ol className="sc-ledger-list">
              {ledger.history.map(({ match, share }) => {
                const stat = matchStatOf(match, member.id);
                const d = new Date(match.date);
                const when = Number.isNaN(d.getTime()) ? match.date
                  : `${d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })} · ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
                return (
                  <li key={match.id}>
                    <i className="bx bx-football" aria-hidden="true"></i>
                    <span className="sc-grow"><b>{when}</b><small>{match.location}</small></span>
                    {(stat.g > 0 || stat.a > 0) && (
                      <span className="sc-ledger-perf" aria-label={`${stat.g} bàn, ${stat.a} kiến tạo`}>
                        {stat.g > 0 && <span title="Bàn thắng"><i className="bx bx-football" aria-hidden="true"></i>{stat.g}</span>}
                        {stat.a > 0 && <span title="Kiến tạo"><i className="bx bx-send" aria-hidden="true"></i>{stat.a}</span>}
                      </span>
                    )}
                    <span className={share ? 'cost' : 'sc-muted'}>{share ? `-${formatMoney(share)}` : 'Chưa tính phí'}</span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="sc-muted">Chưa tham gia buổi đá nào. Điểm danh ở tab Lịch đá để lưu lịch sử.</p>
          )}
        </div>

        <div className="sc-history">
          <h3>Lịch sử đóng quỹ</h3>
          {paidMonths.length ? (
            <div className="sc-chips">{paidMonths.map((p) => <span key={`${p.fund.id}-${p.month}`} className="sc-chip ok" title={p.fund.name}>{monthLabel(p.month)} · {p.fund.name}</span>)}</div>
          ) : (
            <p className="sc-muted">Chưa có tháng nào được ghi nhận.</p>
          )}
        </div>

        {isAdmin && paidMonths.length > 0 && !fundUnlocked && (
          <p className="sc-muted sc-remove-hint">Thành viên này có lịch sử đóng quỹ, cần mở khóa quỹ để xóa.</p>
        )}
        {isAdmin && (paidMonths.length === 0 || fundUnlocked) && (
          <button type="button" className="sc-link-danger" onClick={() => {
            if (window.confirm(`Xóa ${member.name} khỏi nhóm? Lịch sử đóng quỹ và đội hình của người này cũng sẽ bị xóa.`)) onRemove(member.id);
          }}>
            <i className="bx bx-trash" aria-hidden="true"></i> Xóa thành viên
          </button>
        )}
        </div>
        </div>

        {isAdmin && (
          <div className="sc-dialog-actions">
            <button type="button" className="sc-btn ghost" onClick={requestClose}>Hủy</button>
            <button type="button" className="sc-btn" onClick={save} disabled={uploading}>
              <i className="bx bx-save" aria-hidden="true"></i>Lưu
            </button>
          </div>
        )}
      </div>

      {view3d && (
        <CharacterViewer onClose={() => setView3d(false)} look={look} color={clubColorOf({ club, clubColor })}
          crestSrc={crestSrcFor(crestOf({ club, clubName, clubLogo })?.crest)} number={draftNumber} name={name.trim() || member.name} />
      )}
      {confirming && (
        <div className="sc-confirm-layer" onMouseDown={(e) => { e.stopPropagation(); e.target === e.currentTarget && setConfirming(false); }}>
          <div className="sc-confirm" role="alertdialog" aria-modal="true" aria-labelledby="sc-confirm-title">
            <i className="bx bx-error-circle" aria-hidden="true"></i>
            <h3 id="sc-confirm-title">Thoát mà chưa lưu?</h3>
            <p>Các thay đổi của {member.name} sẽ bị mất.</p>
            <div className="sc-confirm-actions">
              <button type="button" className="sc-btn ghost" autoFocus onClick={() => setConfirming(false)}>Tiếp tục sửa</button>
              <button type="button" className="sc-btn sc-btn-danger" onClick={() => onCloseRef.current()}>Bỏ thay đổi</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MemberDetail;
