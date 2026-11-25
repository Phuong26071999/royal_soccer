import React from 'react';
import { THEMES, ThemeId } from '../theme';

/** Two-way theme picker in the header: one round swatch per theme, the active one ringed. */
const ThemeSwitch = ({ theme, onChange }: { theme: ThemeId; onChange: (id: ThemeId) => void }) => (
  <div className="sc-theme" role="group" aria-label="Giao diện">
    <i className="bx bx-palette sc-theme-icon" aria-hidden="true"></i>
    {THEMES.map((t) => (
      <button
        key={t.id}
        type="button"
        className={`sc-theme-dot${theme === t.id ? ' on' : ''}`}
        style={{ background: t.swatch }}
        aria-pressed={theme === t.id}
        aria-label={`Giao diện ${t.label}`}
        title={t.label}
        onClick={() => onChange(t.id)}
      />
    ))}
  </div>
);

export default ThemeSwitch;
