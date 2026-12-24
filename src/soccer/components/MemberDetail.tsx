import React, { useCallback, useEffect, useRef, useState } from 'react';
import { uploadAvatar } from '../api';
import { CharacterLook, Me, Member, SoccerState } from '../types';
import { lookOf } from '../character';
import CharacterStudioPanel from './CharacterStudioPanel';
import CharacterViewer from './CharacterViewer';
import { crestSrcFor } from '../character3dClient';
import { TIERS, formatMoney, monthKey, monthLabel, resizePhoto, resizeLogo, normalizeGiphyUrl, matchStatOf, matchTotals, memberLedger, paidInMonth, depositWhen, TITLE_MIN_VOTES, votersOf, titleCase, RANK_CRITERIA, FIELD_CRITERIA } from '../utils';
import Avatar, { ClubBackdrop } from './Avatar';
import { CLUBS, CUSTOM_CLUB, DEFAULT_CARD_COLOR, clubColorOf, crestOf } from '../clubs';
import GifSearch from './GifSearch';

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
  /** Records a payment of this member into the fund (needs the PIN). */
  onAddDeposit: (memberId: string, amount: number) => void;
  onRemove: (memberId: string) => void;
  onClose: () => void;
  /** The logged-in member: votes are cast as them. */
  me: Me | null;
  /** Logging in is possible on this deployment. */
  loginOn: boolean;
  onLogin: () => void;
  /** Admin (PIN): approve / remove this member's Zalo link, log them out everywhere. */
  onZaloLink: (memberId: string, op: 'approve' | 'unlink') => void;
  onLogoutMember: (memberId: string) => void;
}

/** Fun titles everyone can vote for, no typing needed. */
const PRESET_TITLES = [
  // vui vẻ, châm biếm
  'cá nhân', 'vua tốc độ', 'đi bộ dưỡng sinh', 'lên công đéo về', 'xe tank cướp dò', 'người lego', 'không bao chuyền', 'tưởng mình là messi',
  'thánh sút lên trời', 'chân gỗ quốc dân', 'ngã nghề nghiệp', 'luật sư cãi trọng tài', 'bình luận viên', 'đến muộn về sớm',
  'thủ môn bất đắc dĩ', 'chạy bằng niềm tin', 'cầu thủ của tuần sau', 'lười như chưa từng chạy', 'vua bước 1', 'tiền đạo phòng ngự', 'nghệ sĩ nhân dân', 'cơn lốc đường bench', 'tiền đạo tàng hình', 'cục nam châm', 'đóng gạch cực mạnh', 'gprs',
  // khen thật lòng
  'vua phá lưới', 'bậc thầy kiến tạo', 'máy chạy bất tận', 'sát thủ vòng cấm', 'hậu vệ thép', 'người hùng phút 90',
];

type DetailTab = 'card' | 'photo' | 'stats' | 'titles' | 'rank' | 'fund';

const MemberDetail = ({ member, state, isAdmin, fundUnlocked, onChange, onVoteTitle, onAddDeposit, onRemove, onClose, me, loginOn, onLogin, onZaloLink, onLogoutMember }: Props) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(member.name);
  const [keeper, setKeeper] = useState(!!member.keeper);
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
  const paidThisMonth = paidInMonth(state, member.id, thisMonth);
  const ledger = memberLedger(state, member.id);
  const paidList = ledger.deposits;
  const matchesPlayed = ledger.history.length;
  const draftNumber = number.trim() === '' ? null : Number(number);
  const sameNumber = draftNumber !== null ? state.members.find((m) => m.id !== member.id && m.number === draftNumber) : undefined;
  const preview = { ...member, name: name.trim() || member.name, avatar, club, clubName, clubLogo, clubColor, avatarShape: shape };
  const lookChanged = JSON.stringify(look) !== JSON.stringify(lookOf(member));
  const dirty = lookChanged || name.trim() !== member.name || draftNumber !== member.number || tier !== member.tier || keeper !== !!member.keeper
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
      onChange({ ...member, character: lookChanged ? look : member.character, name: trimmed, number: draftNumber, tier, keeper, avatar: nextAvatar, club, clubName: club === CUSTOM_CLUB ? clubName.trim().slice(0, 40) : '', clubLogo: club === CUSTOM_CLUB ? nextLogo : '', clubColor: club === CUSTOM_CLUB ? clubColor : '', avatarShape: shape });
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
                <div className="sc-field sc-field-tier">
                  <span>Tier</span>
                  {fundUnlocked && !member.rank?.all?.avg ? (
                    <div className="sc-segment compact" role="radiogroup" aria-label="Tier">
                      {[5, 4, 3, 2, 1].map((t) => (
                        <button key={t} type="button" role="radio" aria-checked={tier === t} title={TIERS[t].name}
                          className={`t${t}${tier === t ? ' on' : ''}`} onClick={() => setTier(t)}><b>{TIERS[t].label}</b></button>
                      ))}
                    </div>
                  ) : (
                    <div className="sc-tier-static" title={member.rank?.all?.avg ? 'Hạng đang theo vote của anh em' : 'Cần mở khóa bằng PIN admin để đổi tier'}><b className={`sc-tier big t${member.tier}`}>{TIERS[member.tier].label}</b><i className="bx bx-lock-alt" aria-hidden="true"></i></div>
                  )}
                </div>
              </>
            ) : (
              <>
                <h2 id="sc-detail-name">{member.name}</h2>
                <span className="sc-shirt big">{member.number ?? "--"}</span>
                <b className={`sc-tier big t${member.tier}`} title={TIERS[member.tier].name}>{TIERS[member.tier].label}</b>
              </>
            )}
          </div>
        </div>
        <div className="sc-dtabs" role="tablist" aria-label="Thông tin thành viên">
          {([['card', 'Thẻ', 'bx-id-card'], ...(isAdmin ? [['photo', 'Ảnh', 'bx-image']] : []), ['stats', 'Thành tích', 'bx-football'], ['titles', 'Danh hiệu', 'bx-crown'], ['rank', 'Ranking', 'bx-medal'], ['fund', 'Quỹ', 'bx-wallet']] as const).map(([key, label, icon]) => (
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
          <span className="sc-label">Tên trên Zalo</span><span className="sc-muted">{member.zaloName || 'Chưa liên kết'}</span>
        </div>

        {fundUnlocked && loginOn && (
          <div className="sc-zalo-login">
            <span className="sc-label">Đăng nhập web bằng Zalo</span>
            {member.zaloId ? (
              <>
                <span className="sc-chip ok">
                  <i className="bx bx-check-shield" aria-hidden="true"></i>{' '}
                  Đã liên kết · Zalo “{member.zaloName || '?'}” · ID …{member.zaloId.slice(-4)}
                </span>
                <p className="sc-muted">{`${member.name} đăng nhập web được bằng mã gửi cho bot.`}</p>
                <div className="sc-zalo-login-actions">
                  <button type="button" className="sc-btn small ghost" onClick={() => onLogoutMember(member.id)}><i className="bx bx-log-out" aria-hidden="true"></i>Đăng xuất mọi máy</button>
                  <button type="button" className="sc-btn small sc-danger ghost" onClick={() => window.confirm(`Gỡ liên kết Zalo của ${member.name}? ${member.name} sẽ bị đăng xuất và phải “lk zalo” lại.`) && onZaloLink(member.id, 'unlink')}>
                    <i className="bx bx-unlink" aria-hidden="true"></i>Gỡ liên kết
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="sc-muted">Chưa liên kết. {member.name} nhắn bot “lk zalo {member.number ?? member.name}” trong nhóm là đăng nhập web được.</p>
                {/* a name with no account id (typed in or linked by an older bot) still blocks a new "lk zalo" */}
                {member.zaloName && (
                  <div className="sc-zalo-login-actions">
                    <button type="button" className="sc-btn small sc-danger ghost" onClick={() => window.confirm(`Gỡ tên Zalo “${member.zaloName}” khỏi ${member.name}?`) && onZaloLink(member.id, 'unlink')}>
                      <i className="bx bx-unlink" aria-hidden="true"></i>Gỡ liên kết
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {isAdmin && (
          <label className="sc-check"><input type="checkbox" checked={keeper} onChange={(e) => setKeeper(e.target.checked)} /> Thích làm thủ môn (chia đội sẽ xếp mỗi đội một người)</label>
        )}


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

        <div className="sc-dpane" hidden={tab !== 'rank'}>
          {/* only counts and averages reach the page: who voted what stays on the server */}
          <div className="sc-myrank">
            <b className={member.rank?.all?.avg ? 'on' : ''}>{member.rank?.all?.avg ? TIERS[Math.round(member.rank.all.avg)].label : '?'}</b>
            <p>
              <strong>{member.rank?.all?.avg ? `Hạng anh em chấm: ${TIERS[Math.round(member.rank.all.avg)].name}` : 'Chưa đủ phiếu để ra hạng'}</strong>
              <small>{member.rank?.all?.n || 0} người đã chấm đủ {FIELD_CRITERIA.length} tiêu chí{member.rank?.all?.avg ? '' : ', cần ít nhất 3'}. Phiếu kín, không hiện ai vote gì.</small>
            </p>
          </div>
          <ul className="sc-myrank-list">
            {RANK_CRITERIA.map(([key, label]) => {
              const score = member.rank?.[key];
              return (
                <li key={key}>
                  <span>{label}<small>{score?.n || 0} phiếu</small></span>
                  <i aria-hidden="true"><i style={{ width: `${((score?.avg || 0) / 5) * 100}%` }}></i></i>
                  <b>{score?.avg ? TIERS[Math.round(score.avg)].label : '–'}</b>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="sc-dpane" hidden={tab !== 'titles'}>
          <p className="sc-muted">Mọi người bầu danh hiệu vui cho {member.name}. Mỗi người một phiếu. Cần {TITLE_MIN_VOTES} người bầu cho {member.name} thì danh hiệu nhiều phiếu nhất mới thành danh hiệu của {member.name} (hiện có {votersOf(member)}/{TITLE_MIN_VOTES} người).</p>
          {loginOn && !me && (
            <p className="sc-login-hint">
              <i className="bx bx-lock-alt" aria-hidden="true"></i> Đăng nhập để bầu, mỗi thành viên một phiếu.{' '}
              <button type="button" className="sc-btn small" onClick={onLogin}><i className="bx bx-log-in" aria-hidden="true"></i>Đăng nhập</button>
            </p>
          )}
          <ul className="sc-titles">
                        {titleList.map((t, i) => {
              const mine = Boolean(me) && t.votes.includes(me!.id);
              return (
                <li key={t.text} className={i === 0 && t.votes.length > 0 && votersOf(member) >= TITLE_MIN_VOTES ? 'top' : ''}>
                  <span>{i === 0 && t.votes.length > 0 && votersOf(member) >= TITLE_MIN_VOTES && <i className="bx bx-crown" aria-hidden="true"></i>} {titleCase(t.text)}</span>
                  <button type="button" className={mine ? 'on' : ''} disabled={!loginOn} aria-pressed={mine} onClick={() => onVoteTitle(member.id, t.text, !mine)}>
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
            <b className={paidThisMonth ? 'ok' : 'warn'}>{paidThisMonth ? 'Đã đóng' : 'Chưa đóng'}</b>
            <span>{formatMoney(state.fundFee)}/tháng</span>
          </div>
        </div>
        {isAdmin && (
          <div className="sc-admin-fields">
            {fundUnlocked ? (
              <button type="button" className={`sc-btn ${paidThisMonth ? 'ghost' : ''} sc-span-2`} onClick={() => onAddDeposit(member.id, state.fundFee)}>
                <i className="bx bx-plus" aria-hidden="true"></i>
                Ghi nhận đóng quỹ {formatMoney(state.fundFee)}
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
              <b className="paid">{formatMoney(ledger.contributed)}</b>
              <span>{paidList.length} lượt đóng</span>
            </div>
            <div>
              <small>Chi phí các buổi đá</small>
              <b className="spent">{formatMoney(ledger.spent)}</b>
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
          {paidList.length ? (
            <div className="sc-table-wrap sc-deposit-table">
              <table className="sc-fund-table">
                <thead><tr><th scope="col">#</th><th scope="col">Ngày</th><th scope="col">Giờ</th><th scope="col" className="num">Số tiền</th></tr></thead>
                <tbody>
                  {paidList.map((d, i) => {
                    const w = depositWhen(d);
                    return (
                      <tr key={d.id} className="static">
                        <td className="muted">{i + 1}</td>
                        <td><b>{w.date}</b></td>
                        <td>{w.time || <span className="sc-muted">không rõ</span>}</td>
                        <td className="num sc-ok-text">+{formatMoney(d.amount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="sc-muted">Chưa có lần đóng quỹ nào được ghi nhận.</p>
          )}
        </div>

        {isAdmin && paidList.length > 0 && !fundUnlocked && (
          <p className="sc-muted sc-remove-hint">Thành viên này có lịch sử đóng quỹ, cần mở khóa quỹ để xóa.</p>
        )}
        {isAdmin && (paidList.length === 0 || fundUnlocked) && (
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
