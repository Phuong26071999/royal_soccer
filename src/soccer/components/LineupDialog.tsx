import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CLUBS } from '../clubs';
import { renderLineupSheet } from '../lineupSheet';
import { Match, SoccerState } from '../types';
import { formatMatchDate } from '../utils';

/** The lineup picture of a match, drawn with the poster look saved on the site (same as what the Zalo bot sends). */
const LineupDialog = ({ match, state, onClose }: { match: Match; state: SoccerState; onClose: () => void }) => {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let stale = false;
    let made = '';
    const byId = new Map(state.members.map((m) => [m.id, m]));
    const crest = (id?: string) => CLUBS.find((c) => c.id === id)?.crest.replace('https://crests.football-data.org/', '/crests/');
    renderLineupSheet({
      when: formatMatchDate(match.date),
      place: [match.location, match.address].filter(Boolean).join(' · '),
      bg: state.poster?.bg || '',
      teams: match.teams.map((ids, i) => ({
        name: `Đội ${i + 1}`,
        pitch: match.pitchTeam === i + 1,
        logo: crest(i ? state.poster?.logo2 : state.poster?.logo1),
        members: ids.map((id) => byId.get(id)).filter((m): m is NonNullable<typeof m> => !!m).map((m) => ({ name: m.name, number: m.number, tier: m.tier })),
      })),
    }).then((b) => {
      if (stale) return;
      made = URL.createObjectURL(b);
      setUrl(made);
    }).catch((e) => setError(e instanceof Error ? e.message : 'Không tạo được ảnh.'));
    return () => { stale = true; if (made) URL.revokeObjectURL(made); };
  }, [match, state]);

  // rendered at the page root: a match card clips/contains fixed-position children, which cut the dialog off
  return createPortal(
    <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sc-dialog sc-poster-dialog" role="dialog" aria-modal="true" aria-label="Đội hình của trận">
        <button type="button" className="sc-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        {url ? (
          <div className="sc-poster-frame">
            <img className="sc-poster-sheet" src={url} alt="Đội hình hai đội" />
            <div className="sc-poster-icons">
              <a className="sc-poster-icon" href={url} download="doi-hinh.jpg" title="Tải ảnh JPG" aria-label="Tải ảnh JPG"><i className="bx bx-download" aria-hidden="true"></i></a>
            </div>
          </div>
        ) : <p className={error ? 'sc-error' : 'sc-muted'}>{error || 'Đang tạo ảnh...'}</p>}
      </div>
    </div>,
    document.querySelector('.sc-page') || document.body,
  );
};

export default LineupDialog;
