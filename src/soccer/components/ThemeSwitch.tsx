import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { THEMES, ThemeId, ThemeOption } from '../theme';

const PHOTO = `${process.env.PUBLIC_URL || ''}/team-photo.jpg`;

/** Miniature of the site in one theme. Uses the theme's own fixed colours, so it never follows the active theme. */
const Preview = ({ t }: { t: ThemeOption }) => {
  const p = t.preview;
  const style = {
    '--tp-bg': p.bg, '--tp-surface': p.surface, '--tp-accent': p.accent, '--tp-ink': p.ink, '--tp-veil': p.veil,
    '--tp-scene': p.scene ? `url(${p.scene})` : 'none', '--tp-hero': p.hero, '--tp-photo': `url(${PHOTO})`,
  } as React.CSSProperties;
  return (
    <div className="sc-tp-shot" style={style} aria-hidden="true">
      <div className="sc-tp-scene"></div>
      <div className="sc-tp-bar"><i></i><b></b><span></span><span></span><span className="on"></span><span></span></div>
      <div className="sc-tp-body">
        <div className="sc-tp-side"><span className="on"></span><span></span><span></span><span></span></div>
        <div className="sc-tp-main">
          <div className="sc-tp-hero"><b></b><em></em></div>
          <div className="sc-tp-cards"><div><i></i></div><div><i></i></div><div className="hi"></div></div>
        </div>
      </div>
    </div>
  );
};

/** Header button that opens a gallery of theme preview cards; every card switches the theme on click. */
const ThemeSwitch = ({ theme, onChange }: { theme: ThemeId; onChange: (id: ThemeId) => void }) => {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const current = THEMES.find((t) => t.id === theme) || THEMES[0];

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const trigger = triggerRef.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      trigger?.focus();
    };
  }, [open]);

  return (
    <>
      <button ref={triggerRef} type="button" className="sc-theme" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-label={`Giao diện: ${current.label}. Đổi giao diện`} title="Đổi giao diện">
        <i className="bx bx-palette sc-theme-icon" aria-hidden="true"></i>
        <span className="sc-theme-dot on" style={{ background: current.swatch }}></span>
      </button>
      {open && createPortal(
        <div className="sc-tp-overlay" onClick={() => setOpen(false)}>
          <div className="sc-tp" role="dialog" aria-modal="true" aria-labelledby="sc-tp-title" onClick={(e) => e.stopPropagation()}>
            <div className="sc-tp-head">
              <div>
                <h2 id="sc-tp-title">Giao diện</h2>
                <p>Chọn phong cách hiển thị cho cả trang. Lựa chọn được lưu trên thiết bị này.</p>
              </div>
              <button ref={closeRef} type="button" className="sc-icon-btn" onClick={() => setOpen(false)} aria-label="Đóng"><i className="bx bx-x"></i></button>
            </div>
            <div className="sc-tp-grid" role="radiogroup" aria-label="Chọn giao diện">
              {THEMES.map((t) => {
                const on = t.id === theme;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={`sc-tp-card${on ? ' on' : ''}`}
                    style={{ '--tp-accent': t.preview.accent } as React.CSSProperties}
                    onClick={() => { onChange(t.id); setOpen(false); }}
                  >
                    <Preview t={t} />
                    {on && <span className="sc-tp-check" aria-hidden="true"><i className="bx bx-check"></i></span>}
                    <span className="sc-tp-info">
                      <span className="sc-tp-name">{t.label}{on && <em>Đang sử dụng</em>}</span>
                      <span className="sc-tp-desc">{t.desc}</span>
                      <span className="sc-tp-palette" aria-hidden="true">{t.palette.map((c) => <i key={c} style={{ background: c }}></i>)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default ThemeSwitch;
