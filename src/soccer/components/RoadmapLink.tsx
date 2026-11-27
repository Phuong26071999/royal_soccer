import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  /** Route map image URL; renders nothing when empty. */
  src: string;
  /** Venue name, shown in the viewer and used for the accessible labels. */
  name: string;
  /** Google Maps link of the pitch, offered as a button inside the viewer. */
  mapUrl?: string;
  className?: string;
}

/** "Lộ trình" chip that opens the route map of a pitch in a framed viewer. The viewer is portalled to <body>. */
const RoadmapLink = ({ src, name, mapUrl, className = 'sc-map-link' }: Props) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!src) return null;
  return (
    <>
      <button type="button" className={className} onClick={(e) => { e.stopPropagation(); setOpen(true); }} aria-label={`Xem lộ trình đến ${name}`}>
        <i className="bx bx-trip" aria-hidden="true"></i>Lộ trình
      </button>
      {open && createPortal(
        <div className="sc-rm-overlay" onClick={() => setOpen(false)}>
          <div className="sc-rm" role="dialog" aria-modal="true" aria-label={`Lộ trình đến ${name}`} onClick={(e) => e.stopPropagation()}>
            <div className="sc-rm-head">
              <span className="sc-rm-icon" aria-hidden="true"><i className="bx bx-trip"></i></span>
              <div className="sc-rm-title"><small>Lộ trình đến</small><b>{name}</b></div>
              <button type="button" className="sc-rm-close" onClick={() => setOpen(false)} aria-label="Đóng"><i className="bx bx-x"></i></button>
            </div>
            <div className="sc-rm-frame"><img src={src} alt={`Bản đồ lộ trình đến ${name}`} /></div>
            <div className="sc-rm-foot">
              <span>Bấm ra ngoài hoặc nhấn Esc để đóng</span>
              {mapUrl && /^https:\/\//i.test(mapUrl) && (
                <a className="sc-rm-maps" href={mapUrl} target="_blank" rel="noopener noreferrer"><i className="bx bx-map-pin" aria-hidden="true"></i>Mở Google Maps</a>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default RoadmapLink;
