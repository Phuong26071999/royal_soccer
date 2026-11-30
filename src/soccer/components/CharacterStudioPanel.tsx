import React, { useEffect, useRef, useState } from 'react';
import { CharacterLook } from '../types';
import { PlayerOpts, ThumbKind, thumbOf } from '../character3dClient';
import { BACKDROPS, backdropUrl } from '../characterBackdrop';
import { useStudioPrefs } from '../characterPrefs';
import {
  ARMBANDS, ARMBAND_COLORS, BOOT_COLORS, COLLARS, EYE_COLORS, FACES, GLASSES, GLOVES, HAIR_CATALOG, HAIR_CATS, HAIR_COLORS, HAIR_PALETTE, HairCat, JERSEY_STYLES, PLATFORMS, stageOf, KIT_COLORS, POSES, SKIN_TONES,
  SLEEVE_TRIMS, TATTOOS, WRIST_COLORS, defaultLook, normalizeHex,
} from '../character';
import { ArmbandIcon, GlassesIcon, GloveIcon, TattooIcon, WristbandIcon } from './CharacterIcons';

type CategoryId = 'look' | 'hair' | 'face' | 'jersey' | 'kit' | 'boots' | 'acc' | 'pose' | 'env';
const CATEGORIES: Array<{ id: CategoryId; label: string; icon: string }> = [
  { id: 'look', label: 'Ngoại hình', icon: 'bx-user' },
  { id: 'hair', label: 'Tóc', icon: 'bx-cut' },
  { id: 'face', label: 'Khuôn mặt', icon: 'bx-happy' },
  { id: 'jersey', label: 'Áo đấu', icon: 'bx-t-shirt' },
  { id: 'kit', label: 'Quần & vớ', icon: 'bx-grid-alt' },
  { id: 'boots', label: 'Giày', icon: 'bx-walk' },
  { id: 'acc', label: 'Phụ kiện', icon: 'bx-glasses-alt' },
  { id: 'pose', label: 'Tư thế', icon: 'bx-run' },
  { id: 'env', label: 'Môi trường', icon: 'bx-image' },
];

interface Props {
  look: CharacterLook;
  setLook: (update: (l: CharacterLook) => CharacterLook) => void;
  /** Club colour: what an empty kit colour falls back to. */
  clubColor: string;
  crestSrc?: string;
  number: number | null;
  memberId: string;
}

/** True once the element has come (nearly) into view: thumbnails are only rendered for the cards the user can actually see. */
function useInView(ref: React.RefObject<Element>): boolean {
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return undefined;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '240px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen, ref]);
  return seen;
}

/** An option card showing a real 3D render of that option (rendered by the shared studio, cached). */
const ThumbCard = ({ kind, id, label, active, opts, patch, extra, tall, sub, star, onPick }: {
  kind: ThumbKind; id: string | number; label: string; active: boolean; opts: PlayerOpts; patch?: Partial<CharacterLook>; extra?: { pose?: string; time?: number }; tall?: boolean; sub?: string; star?: { on: boolean; toggle: () => void }; onPick: () => void;
}) => {
  const [url, setUrl] = useState<string | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref);
  const keyed = JSON.stringify([kind, id, patch, extra, opts.look.skin, opts.look.hairColor, opts.look.eyeColor, opts.look.primary, opts.look.secondary, opts.look.accent, opts.look.collar, opts.look.hair, opts.look.face, opts.look.jersey, opts.color, opts.crestSrc, opts.number, kind === 'pose' ? opts.look : '']);
  useEffect(() => {
    if (!seen) return undefined;
    let alive = true;
    thumbOf(kind, id, opts, patch, extra).then((u) => { if (alive && u) setUrl(u); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyed, seen]);
  const card = (
    <button type="button" role="radio" aria-checked={active} aria-label={sub ? `${label} (${sub})` : label} title={sub ? `${label} · ${sub}` : label} className={`sc-th${active ? ' on' : ''}${tall ? ' tall' : ''}`} onClick={onPick}>
      <span className="sc-th-img" ref={ref}>{url ? <img src={url} alt="" draggable={false} /> : <i className="bx bx-loader-alt bx-spin" aria-hidden="true"></i>}</span>
      <small>{label}</small>
      {sub && <em className="sc-th-sub">{sub}</em>}
    </button>
  );
  if (!star) return card;
  return (
    <div className="sc-th-wrap">
      {card}
      <button type="button" className={'sc-th-star' + (star.on ? ' on' : '')} aria-pressed={star.on} aria-label={star.on ? `Bỏ yêu thích ${label}` : `Yêu thích ${label}`} title={star.on ? 'Bỏ yêu thích' : 'Yêu thích'} onClick={star.toggle}><i className={`bx ${star.on ? 'bxs-star' : 'bx-star'}`} aria-hidden="true"></i></button>
    </div>
  );
};

/** An option card with a drawn icon (glasses, tattoos, bands, gloves). */
const IconCard = ({ label, active, onPick, children, swatch }: { label: string; active: boolean; onPick: () => void; children: React.ReactNode; swatch?: string }) => (
  <button type="button" role="radio" aria-checked={active} aria-label={label} title={label} className={`sc-ic${active ? ' on' : ''}`} onClick={onPick} style={swatch ? ({ '--sw': swatch } as React.CSSProperties) : undefined}>
    <span className="sc-ic-img">{children}</span>
    <small>{label}</small>
  </button>
);

const Swatches = ({ label, colors, names, value, onPick, auto, big }: { label: string; colors: string[]; names?: string[]; value: string; onPick: (c: string) => void; auto?: { active: boolean; onPick: () => void }; big?: boolean }) => (
  <div className={'sc-swatches' + (big ? ' big' : '')} role="radiogroup" aria-label={label}>
    {auto && <button type="button" role="radio" aria-checked={auto.active} className={`sc-sw-auto${auto.active ? ' on' : ''}`} onClick={auto.onPick} title="Theo màu đội">Theo đội</button>}
    {colors.map((c, i) => (
      <button key={c} type="button" role="radio" aria-checked={!auto?.active && value === c} aria-label={`${label} ${names ? names[i] : c}`} title={names ? `${names[i]} ${c}` : c} className={!auto?.active && value === c ? 'on' : ''} style={{ background: c }} onClick={() => onPick(c)} />
    ))}
    <label className="sc-sw-pick" title="Chọn màu bất kỳ">
      <input type="color" aria-label={`${label}: chọn màu bất kỳ`} value={value || '#888888'} onChange={(e) => onPick(e.target.value.toLowerCase())} />
      <i className="bx bx-palette" aria-hidden="true"></i>
    </label>
  </div>
);

const Section = ({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) => (
  <section className="sc-sec"><h4><i className={`bx ${icon}`} aria-hidden="true"></i>{title}</h4><div className="sc-sec-body">{children}</div></section>
);

const Chips = ({ label, items, value, onPick }: { label: string; items: string[]; value: number; onPick: (i: number) => void }) => (
  <div className="sc-chips-pick" role="radiogroup" aria-label={label}>
    {items.map((s, i) => <button key={s} type="button" role="radio" aria-checked={value === i} className={value === i ? 'on' : ''} onClick={() => onPick(i)}>{s}</button>)}
  </div>
);

const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

const FAV_KEY = 'sc-hair-favs';
/** Favourite hairstyles, kept in this browser only. */
function useHairFavs(): [number[], (id: number) => void] {
  const [favs, setFavs] = useState<number[]>(() => {
    try { const v = JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); return Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : []; } catch { return []; }
  });
  const toggle = (id: number) => setFavs((f) => {
    const next = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
    try { localStorage.setItem(FAV_KEY, JSON.stringify(next)); } catch { /* private mode: keep in memory */ }
    return next;
  });
  return [favs, toggle];
}

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();

/** Hairstyle picker: categories, search, favourites and a section of famous footballers' styles, each card a real 3D render. */
const HairPicker = ({ look, opts, onPick, onReset }: { look: CharacterLook; opts: PlayerOpts; onPick: (id: number) => void; onReset: () => void }) => {
  const [catId, setCatId] = useState<HairCat>('all');
  const [query, setQuery] = useState('');
  const [onlyFav, setOnlyFav] = useState(false);
  const [favs, toggleFav] = useHairFavs();
  const q = fold(query.trim());
  const list = HAIR_CATALOG.filter((h) => (catId === 'all' || h.cats.includes(catId)) && (!onlyFav || favs.includes(h.id)) && (!q || fold(h.name + ' ' + (h.player || '')).includes(q)));
  const legends = catId === 'all' && !q && !onlyFav ? list.filter((h) => h.cats.includes('legend')) : [];
  const rest = legends.length ? list.filter((h) => !h.cats.includes('legend')) : list;
  const card = (h: (typeof HAIR_CATALOG)[number]) => (
    <ThumbCard key={h.id} kind="hair" id={h.id} label={h.name} sub={h.player} active={look.hair === h.id} opts={opts} patch={{ hair: h.id }} onPick={() => onPick(h.id)} star={{ on: favs.includes(h.id), toggle: () => toggleFav(h.id) }} />
  );
  return (
    <>
      <div className="sc-hair-tools">
        <label className="sc-hair-search"><i className="bx bx-search" aria-hidden="true"></i>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm kiểu tóc hoặc cầu thủ…" aria-label="Tìm kiểu tóc" />
        </label>
        <button type="button" className="sc-pillbtn" onClick={() => list.length && onPick(pick(list).id)} title="Chọn ngẫu nhiên một kiểu tóc"><i className="bx bx-dice-5" aria-hidden="true"></i>Ngẫu nhiên</button>
        <button type="button" className="sc-pillbtn" onClick={onReset} title="Đặt lại kiểu và màu tóc"><i className="bx bx-reset" aria-hidden="true"></i>Đặt lại tóc</button>
        <button type="button" className={'sc-pillbtn' + (onlyFav ? ' on' : '')} aria-pressed={onlyFav} onClick={() => setOnlyFav((v) => !v)}><i className={`bx ${onlyFav ? 'bxs-star' : 'bx-star'}`} aria-hidden="true"></i>Yêu thích{favs.length ? ` (${favs.length})` : ''}</button>
      </div>
      <div className="sc-hair-cats" role="tablist" aria-label="Nhóm kiểu tóc">
        {HAIR_CATS.map((c) => <button key={c.id} type="button" role="tab" aria-selected={catId === c.id} className={catId === c.id ? 'on' : ''} onClick={() => setCatId(c.id)}>{c.label}</button>)}
      </div>
      {legends.length > 0 && (
        <Section title="Kiểu tóc cầu thủ nổi tiếng" icon="bx-trophy">
          <div className="sc-th-grid" role="radiogroup" aria-label="Kiểu tóc cầu thủ nổi tiếng">{legends.map(card)}</div>
        </Section>
      )}
      <Section title={legends.length ? 'Kiểu tóc cơ bản' : 'Kiểu tóc'} icon="bx-cut">
        {rest.length ? <div className="sc-th-grid" role="radiogroup" aria-label="Kiểu tóc">{rest.map(card)}</div> : <p className="sc-muted">{legends.length ? '' : 'Không có kiểu tóc phù hợp.'}</p>}
      </Section>
    </>
  );
};

/** Customisation panel of the 3D player: category pills, sections with visual option cards, colour swatches, reset and randomise. */
const CharacterStudioPanel = ({ look, setLook, clubColor, crestSrc, number, memberId }: Props) => {
  const [cat, setCat] = useState<CategoryId>('look');
  const [prefs, setPrefs] = useStudioPrefs();
  const [hexText, setHexText] = useState(look.hairColor);
  useEffect(() => { setHexText((t) => (normalizeHex(t) === look.hairColor ? t : look.hairColor)); }, [look.hairColor]);
  const opts: PlayerOpts = { look, color: clubColor, crestSrc, number };
  const set = <K extends keyof CharacterLook>(key: K, value: CharacterLook[K]) => setLook((l) => ({ ...l, [key]: value }));
  const jersey = look.jersey === undefined ? 8 : look.jersey;
  const sleeve = look.sleeve === undefined ? 1 : look.sleeve;

  const randomize = () => setLook((l) => ({
    ...l,
    skin: pick(SKIN_TONES), hair: pick(HAIR_CATALOG).id, hairColor: pick(HAIR_COLORS), face: Math.floor(Math.random() * FACES.length), eyeColor: pick(EYE_COLORS),
    jersey: Math.floor(Math.random() * JERSEY_STYLES.length), collar: Math.floor(Math.random() * COLLARS.length),
    secondary: pick(KIT_COLORS), accent: pick(['#ffffff', '#111111', '#f5c542']), boots: pick(BOOT_COLORS),
  }));

  return (
    <div className="sc-studio">
      <div className="sc-studio-head">
        <div className="sc-studio-tabs" role="tablist" aria-label="Nhóm tùy chỉnh">
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)} title={c.label}>
              <i className={`bx ${c.icon}`} aria-hidden="true"></i><span>{c.label}</span>
            </button>
          ))}
        </div>
        <div className="sc-studio-actions">
          <button type="button" className="sc-pillbtn" onClick={randomize} title="Chọn ngẫu nhiên"><i className="bx bx-dice-5" aria-hidden="true"></i>Ngẫu nhiên</button>
          <button type="button" className="sc-pillbtn" onClick={() => setLook(() => defaultLook(memberId))} title="Đặt lại về mặc định"><i className="bx bx-reset" aria-hidden="true"></i>Đặt lại</button>
        </div>
      </div>

      <div className="sc-studio-body" role="tabpanel">
        {cat === 'look' && (
          <>
            <Section title="Màu da" icon="bx-user"><Swatches label="Màu da" colors={SKIN_TONES} value={look.skin} onPick={(c) => set('skin', c)} big /></Section>
            <Section title="Màu mắt" icon="bx-show"><Swatches label="Màu mắt" colors={EYE_COLORS} value={look.eyeColor} onPick={(c) => set('eyeColor', c)} /></Section>
          </>
        )}

        {cat === 'hair' && (
          <>
            <HairPicker look={look} opts={opts} onPick={(id) => set('hair', id)} onReset={() => setLook((l) => { const d = defaultLook(memberId); return { ...l, hair: d.hair, hairColor: d.hairColor }; })} />
            <Section title="Màu tóc" icon="bx-palette">
              <Swatches label="Màu tóc" colors={HAIR_COLORS} names={HAIR_PALETTE.map((p) => p.name)} value={look.hairColor} onPick={(c) => set('hairColor', c)} big />
              <div className="sc-hex-row">
                <input className={'sc-hex-input' + (hexText && !normalizeHex(hexText) ? ' bad' : '')} aria-label="Mã màu tóc (hex RGB)" placeholder="#RRGGBB" maxLength={7} spellCheck={false} value={hexText}
                  onChange={(e) => { const v = e.target.value; setHexText(v); const hex = normalizeHex(v); if (hex) set('hairColor', hex); }}
                  onBlur={() => setHexText(look.hairColor)} />
                <small className="sc-muted">Mã RGB đầy đủ, ví dụ #ff6a00</small>
              </div>
            </Section>
          </>
        )}

        {cat === 'face' && (
          <Section title="Biểu cảm" icon="bx-happy">
            <div className="sc-th-grid" role="radiogroup" aria-label="Biểu cảm">
              {FACES.map((name, i) => <ThumbCard key={name} kind="face" id={i} label={name} active={look.face === i} opts={opts} patch={{ face: i }} onPick={() => set('face', i)} />)}
            </div>
          </Section>
        )}

        {cat === 'jersey' && (
          <>
            <Section title="Kiểu áo" icon="bx-t-shirt">
              <div className="sc-th-grid" role="radiogroup" aria-label="Kiểu áo">
                {JERSEY_STYLES.map((name, i) => <ThumbCard key={name} kind="jersey" id={i} label={name} active={jersey === i} opts={opts} patch={{ jersey: i }} onPick={() => set('jersey', i)} />)}
              </div>
            </Section>
            <Section title="Màu áo" icon="bx-palette">
              <div className="sc-colorrow"><small>Chính</small><Swatches label="Màu chính" colors={KIT_COLORS} value={look.primary || clubColor} auto={{ active: !look.primary, onPick: () => set('primary', '') }} onPick={(c) => set('primary', c)} /></div>
              <div className="sc-colorrow"><small>Phụ</small><Swatches label="Màu phụ" colors={KIT_COLORS} value={look.secondary || ''} auto={{ active: !look.secondary, onPick: () => set('secondary', '') }} onPick={(c) => set('secondary', c)} /></div>
              <div className="sc-colorrow"><small>Nhấn</small><Swatches label="Màu nhấn" colors={KIT_COLORS} value={look.accent || ''} auto={{ active: !look.accent, onPick: () => set('accent', '') }} onPick={(c) => set('accent', c)} /></div>
            </Section>
            <Section title="Cổ áo & tay áo" icon="bx-slider">
              <Chips label="Kiểu cổ" items={COLLARS} value={look.collar || 0} onPick={(i) => set('collar', i)} />
              <Chips label="Viền tay áo" items={SLEEVE_TRIMS} value={sleeve} onPick={(i) => set('sleeve', i)} />
              <p className="sc-muted sc-studio-note">Logo đội (ngực trái) và số áo lấy theo "Đội bóng yêu thích" và số áo của thành viên.</p>
            </Section>
          </>
        )}

        {cat === 'kit' && (
          <>
            <Section title="Quần" icon="bx-grid-alt">
              <div className="sc-th-grid sm" role="radiogroup" aria-label="Màu quần">
                <ThumbCard kind="shorts" id="auto" label="Theo đội" active={!look.shorts} opts={opts} patch={{ shorts: '' }} onPick={() => set('shorts', '')} />
                {KIT_COLORS.map((c) => <ThumbCard key={c} kind="shorts" id={c} label={c} active={look.shorts === c} opts={opts} patch={{ shorts: c }} onPick={() => set('shorts', c)} />)}
              </div>
            </Section>
            <Section title="Vớ" icon="bx-layer">
              <div className="sc-th-grid sm" role="radiogroup" aria-label="Màu vớ">
                <ThumbCard kind="socks" id="auto" label="Trắng" active={!look.socks} opts={opts} patch={{ socks: '' }} onPick={() => set('socks', '')} />
                {KIT_COLORS.map((c) => <ThumbCard key={c} kind="socks" id={c} label={c} active={look.socks === c} opts={opts} patch={{ socks: c }} onPick={() => set('socks', c)} />)}
              </div>
              <p className="sc-muted sc-studio-note">Sọc trên vớ lấy màu chính và màu phụ của áo; sọc quần lấy màu nhấn.</p>
            </Section>
          </>
        )}

        {cat === 'boots' && (
          <Section title="Giày bóng đá" icon="bx-walk">
            <div className="sc-th-grid sm" role="radiogroup" aria-label="Màu giày">
              {BOOT_COLORS.map((c) => <ThumbCard key={c} kind="boots" id={c} label={c} active={(look.boots || BOOT_COLORS[0]) === c} opts={opts} patch={{ boots: c }} onPick={() => set('boots', c)} />)}
            </div>
          </Section>
        )}

        {cat === 'acc' && (
          <>
            <Section title="Kính" icon="bx-glasses-alt">
              <div className="sc-ic-row" role="radiogroup" aria-label="Kính">
                {GLASSES.map((name, i) => <IconCard key={name} label={name} active={(look.glasses || 0) === i} onPick={() => set('glasses', i)}><GlassesIcon kind={i} /></IconCard>)}
              </div>
            </Section>
            <Section title="Hình xăm" icon="bx-star">
              <div className="sc-ic-row" role="radiogroup" aria-label="Hình xăm">
                {TATTOOS.map((name, i) => <IconCard key={name} label={name} active={(look.tattoo || 0) === i} onPick={() => set('tattoo', i)}><TattooIcon kind={i} /></IconCard>)}
              </div>
            </Section>
            <Section title="Băng đội trưởng" icon="bx-badge">
              <div className="sc-ic-row" role="radiogroup" aria-label="Băng đội trưởng">
                {ARMBANDS.map((name, i) => <IconCard key={name} label={name} active={(look.armband || 0) === i} onPick={() => set('armband', i)}>{i ? <ArmbandIcon color={ARMBAND_COLORS[i]} /> : <GlassesIcon kind={0} />}</IconCard>)}
              </div>
            </Section>
            <Section title="Băng cổ tay" icon="bx-circle">
              <div className="sc-ic-row" role="radiogroup" aria-label="Băng cổ tay">
                <IconCard label="Không" active={!look.wristband} onPick={() => set('wristband', '')}><GlassesIcon kind={0} /></IconCard>
                {WRIST_COLORS.map((c) => <IconCard key={c} label={c} active={look.wristband === c} onPick={() => set('wristband', c)}><WristbandIcon color={c} /></IconCard>)}
              </div>
            </Section>
            <Section title="Găng tay" icon="bx-hand">
              <div className="sc-ic-row" role="radiogroup" aria-label="Găng tay">
                {GLOVES.map((name, i) => <IconCard key={name} label={name} active={(look.gloves || 0) === i} onPick={() => set('gloves', i)}><GloveIcon kind={i} /></IconCard>)}
              </div>
            </Section>
          </>
        )}

        {cat === 'pose' && (
          <Section title="Tư thế" icon="bx-run">
            <div className="sc-th-grid pose" role="radiogroup" aria-label="Tư thế">
              {POSES.map((p) => <ThumbCard key={p.id} kind="pose" id={p.id} label={p.label} tall active={prefs.pose === p.id} opts={opts} extra={{ pose: p.id, time: p.time }} onPick={() => setPrefs({ pose: p.id })} />)}
            </div>
            <p className="sc-muted sc-studio-note">Các hoạt cảnh chạy nhẹ trong khung xem, dùng nút Tạm dừng để giữ nguyên.</p>
          </Section>
        )}

        {cat === 'env' && (
          <>
            <Section title="Nền" icon="bx-image">
              <div className="sc-bg-grid" role="radiogroup" aria-label="Nền">
                {BACKDROPS.map((b) => (
                  <button key={b.id} type="button" role="radio" aria-checked={stageOf(look).env === b.id} className={`sc-bg${stageOf(look).env === b.id ? ' on' : ''}${b.id === 'none' ? ' none' : ''}`} onClick={() => set('env', b.id)} title={b.label}>
                    <span style={b.id === 'none' ? undefined : { backgroundImage: `url(${backdropUrl(b.id, 120, 170)})` }} />
                    <small>{b.label}</small>
                  </button>
                ))}
              </div>
            </Section>
            <Section title="Bục" icon="bx-disc">
              <Chips label="Bục" items={['Bục LED', 'Sân cỏ', 'Bục trơn']} value={PLATFORMS.indexOf(stageOf(look).platform)} onPick={(i) => set('platform', PLATFORMS[i])} />
            </Section>
          </>
        )}
      </div>
    </div>
  );
};

export default CharacterStudioPanel;
