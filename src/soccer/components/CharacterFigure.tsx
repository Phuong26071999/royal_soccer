import React from 'react';
import { CharacterLook } from '../types';
import { shade } from '../character';
import { inkFor } from '../clubs';

interface Props {
  look: CharacterLook;
  /** Kit colour (the favourite club's colour). */
  color: string;
  /** Badge on the chest (the favourite club's crest). */
  crest?: string;
  number: number | null;
  className?: string;
}

const DARK = '#1c1410';
/** Tattoo ink: blue-black, readable on every skin tone. */
const INK = '#1f2f66';

/** Hair that sits behind the head (long hair, afro). */
const hairBack = (style: number, c: string) => {
  if (style === 4) return <path d="M41 44 Q38 20 60 20 Q82 20 79 44 L82 84 Q70 79 60 82 Q50 79 38 84 Z" fill={c} />;
  if (style === 6) return <circle cx="60" cy="38" r="26" fill={c} />;
  if (style === 9) return <path d="M70 34 Q98 36 91 84 Q90 58 72 48 Z" fill={c} />;
  return null;
};

/** Hair that sits on top of the head. */
const hairFront = (style: number, c: string) => {
  switch (style) {
    case 0: return <path d="M42 47 Q39 25 60 24 Q81 25 78 47 Q75 36 60 35 Q45 36 42 47 Z" fill={c} />;
    case 1: return <path d="M43 45 Q43 29 60 28.5 Q77 29 77 45 Q73 35 60 34.5 Q47 35 43 45 Z" fill={c} opacity=".9" />;
    case 2: return (
      <>
        <path d="M42 47 Q38 25 62 23 Q81 24 78 47 Q76 35 66 33 Q52 31 42 47 Z" fill={c} />
        <path d="M47 31 Q58 16 76 28 Q64 25 47 31 Z" fill={c} />
      </>
    );
    case 3: return (
      <g fill={c}>
        <circle cx="45" cy="39" r="7" /><circle cx="51" cy="31" r="7.5" /><circle cx="60" cy="28" r="8" />
        <circle cx="69" cy="31" r="7.5" /><circle cx="75" cy="39" r="7" /><circle cx="60" cy="35" r="7" />
      </g>
    );
    case 4: return <path d="M42 47 Q44 28 60 28 Q76 28 78 47 Q70 35 60 35 Q50 35 42 47 Z" fill={c} />;
    case 5: return (
      <>
        <path d="M54 33 Q60 8 66 33 L66 40 L54 40 Z" fill={c} />
        <path d="M43 44 Q44 33 54 32 L54 38 Q46 38 43 44 Z M77 44 Q76 33 66 32 L66 38 Q74 38 77 44 Z" fill={c} opacity=".55" />
      </>
    );
    case 6: return <path d="M42 45 Q46 33 60 33 Q74 33 78 45 Q70 38 60 38 Q50 38 42 45 Z" fill={c} />;
    case 8: return (
      <>
        <path d="M42 47 Q39 26 60 25 Q81 26 78 47 Q75 36 60 35.5 Q45 36 42 47 Z" fill={c} />
        <circle cx="60" cy="20" r="7" fill={c} />
      </>
    );
    case 9: return <path d="M42 47 Q39 26 60 25 Q81 26 78 47 Q75 36 60 35.5 Q45 36 42 47 Z" fill={c} />;
    case 10: return <path d="M42.5 46 Q39 23 60 22.5 Q81 23 77.5 46 L76.5 38.5 L43.5 38.5 Z" fill={c} />;
    case 11: return (
      <>
        <path d="M46 36 Q49 19 66 21 Q80 23 74 36 Q64 30 46 36 Z" fill={c} />
        <path d="M42 47 Q41 37 46 35 L46 45 Z M78 47 Q79 37 74 35 L74 45 Z" fill={c} opacity=".5" />
      </>
    );
    case 12: return <path d="M42 47 L39.5 30 L47 34 L48 21 L55 30 L60 17 L65 30 L72 21 L73 34 L80.5 30 L78 47 Q75 36 60 35.5 Q45 36 42 47 Z" fill={c} />;
    case 13: return (
      <>
        <path d="M42 49 Q39 34 48 29 L50 40 Q46 42 46 51 Z M78 49 Q81 34 72 29 L70 40 Q74 42 74 51 Z" fill={c} />
        <path d="M48 29.5 Q60 23 72 29.5 Q60 27.5 48 29.5 Z" fill={c} />
      </>
    );
    default: return null; // 7: bald
  }
};

/** Eyes, brows and mouth for one of the six faces. */
const face = (kind: number, hairColor: string) => {
  const line = { stroke: DARK, strokeWidth: 1.8, fill: 'none', strokeLinecap: 'round' as const };
  switch (kind) {
    case 1: return (
      <>
        <circle cx="53" cy="49" r="1.9" fill={DARK} /><circle cx="67" cy="49" r="1.9" fill={DARK} />
        <path d="M49 44 L57 46 M71 44 L63 46" {...line} />
        <path d="M55 59.5 L65 59.5" {...line} />
      </>
    );
    case 2: return (
      <>
        <path d="M49.5 50 Q53 45 56.5 50 M63.5 50 Q67 45 70.5 50" {...line} />
        <path d="M51.5 56 Q60 69 68.5 56 Z" fill="#7a1f1f" />
        <path d="M53 56.6 L67 56.6 L66 59 L54 59 Z" fill="#fff" />
      </>
    );
    case 3: return (
      <>
        <rect x="47.5" y="44" width="11.5" height="7.5" rx="3" fill="#0d0d0d" /><rect x="61" y="44" width="11.5" height="7.5" rx="3" fill="#0d0d0d" />
        <path d="M59 47 L61 47" stroke="#0d0d0d" strokeWidth="1.6" />
        <path d="M54 59 Q61 63 67 57.5" {...line} />
      </>
    );
    case 4: return (
      <>
        <circle cx="53" cy="49" r="3" fill="#fff" stroke={DARK} strokeWidth=".8" /><circle cx="67" cy="49" r="3" fill="#fff" stroke={DARK} strokeWidth=".8" />
        <circle cx="53" cy="49.3" r="1.4" fill={DARK} /><circle cx="67" cy="49.3" r="1.4" fill={DARK} />
        <path d="M49 42.5 Q53 40 57 42.5 M63 42.5 Q67 40 71 42.5" {...line} />
        <ellipse cx="60" cy="60.5" rx="3" ry="4" fill="#7a1f1f" />
      </>
    );
    case 5: return (
      <>
        <circle cx="53" cy="48.5" r="1.9" fill={DARK} /><circle cx="67" cy="48.5" r="1.9" fill={DARK} />
        <path d="M49 44 Q53 42 57 44 M63 44 Q67 42 71 44" {...line} />
        <path d="M52 57 Q56 52.5 60 55.5 Q64 52.5 68 57 Q64 59 60 57.5 Q56 59 52 57 Z" fill={hairColor} />
        <path d="M55.5 61.5 Q60 64.5 64.5 61.5" {...line} />
      </>
    );
    case 6: return (
      <>
        <circle cx="53" cy="49" r="1.9" fill={DARK} /><circle cx="67" cy="49" r="1.9" fill={DARK} />
        <path d="M49 44 Q53 42 57 44 M63 42 Q67 39 71 43" {...line} />
        <path d="M54 58.5 Q60 60.5 67.5 55" {...line} />
      </>
    );
    case 7: return (
      <>
        <circle cx="53" cy="49" r="1.9" fill={DARK} /><circle cx="67" cy="49" r="1.9" fill={DARK} />
        <path d="M49 46.5 L57 43.5 M71 46.5 L63 43.5" {...line} />
        <path d="M54.5 61.5 Q60 56.5 65.5 61.5" {...line} />
        <path d="M49.5 53 Q47.8 56.2 49.5 57.2 Q51.2 56.2 49.5 53 Z" fill="#6ec1ff" />
      </>
    );
    case 8: return (
      <>
        <circle cx="53" cy="49" r="1.9" fill={DARK} />
        <path d="M63.5 49.5 Q67 46 70.5 49.5" {...line} />
        <path d="M49 44 Q53 42 57 44 M63 43 Q67 41 71 43" {...line} />
        <path d="M52 56.5 Q60 66.5 68 56.5" {...line} />
      </>
    );
    case 9: return (
      <>
        <path d="M43 52 Q44 73 60 73 Q76 73 77 52 Q74 62 60 63 Q46 62 43 52 Z" fill={hairColor} />
        <circle cx="53" cy="48.5" r="1.9" fill={DARK} /><circle cx="67" cy="48.5" r="1.9" fill={DARK} />
        <path d="M49 43.5 Q53 41.5 57 43.5 M63 43.5 Q67 41.5 71 43.5" {...line} />
        <path d="M54.5 60.2 Q60 63.5 65.5 60.2" stroke="#f3dcc7" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </>
    );
    case 10: return (
      <>
        <circle cx="53" cy="49" r="5.4" fill="#fff" fillOpacity=".3" stroke={DARK} strokeWidth="1.4" /><circle cx="67" cy="49" r="5.4" fill="#fff" fillOpacity=".3" stroke={DARK} strokeWidth="1.4" />
        <path d="M58.4 48.5 Q60 47 61.6 48.5" {...line} strokeWidth={1.2} />
        <circle cx="53" cy="49" r="1.7" fill={DARK} /><circle cx="67" cy="49" r="1.7" fill={DARK} />
        <path d="M53 58 Q60 64.5 67 58" {...line} />
      </>
    );
    case 11: return (
      <>
        <circle cx="53" cy="49.5" r="1.9" fill={DARK} /><circle cx="67" cy="49.5" r="1.9" fill={DARK} />
        <path d="M48 42.5 L57 46.5 M72 42.5 L63 46.5" {...line} />
        <path d="M54 60.5 Q60 56.5 66 60.5" {...line} />
      </>
    );
    default: return (
      <>
        <circle cx="53" cy="49" r="1.9" fill={DARK} /><circle cx="67" cy="49" r="1.9" fill={DARK} />
        <path d="M49 44 Q53 42 57 44 M63 44 Q67 42 71 44" {...line} />
        <path d="M53 57 Q60 64.5 67 57" {...line} />
      </>
    );
  }
};

/** Eyes/brows/mouth (and the face tattoo) of a face, in the 120x200 figure's coordinates; also painted onto the 3D head. */
export const FaceArt = ({ kind, hairColor, tattoo }: { kind: number; hairColor: string; tattoo: number }) => (
  <>
    {face(kind, hairColor)}
    {tattoo === 5 && (
      <>
        <path d="M70.5 53.5 Q68.6 57 70.5 58.4 Q72.4 57 70.5 53.5 Z" fill={INK} opacity=".9" />
        <path d="M45 43 L48.5 45.5 L45.5 47.5 L49 50" fill="none" stroke={INK} strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" opacity=".85" />
      </>
    )}
  </>
);

/** A front-facing football player drawn in SVG: skin, hair, face, tattoo, kit in the team colour and the team badge. */
const CharacterFigure = ({ look, color, crest, number, className }: Props) => {
  const ink = inkFor(color);
  const skin = look.skin;
  const skinShade = shade(skin, -0.14);
  const shorts = shade(color, -0.5);
  const torso = 'M36 74 Q36 70 46 70 L52 70 Q60 77 68 70 L74 70 Q84 70 84 74 L86 118 L34 118 Z';
  const t = { fill: 'none', stroke: INK, strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, opacity: 0.85 };

  const sleeve = (
    <g>
      <path d="M23 99 L18.5 124 L27.5 127 L31 103 Z" fill={skin} />
      <circle cx="22.5" cy="128.5" r="4.6" fill={skin} />
      {look.tattoo === 1 && <path d="M21.6 109 L29.6 111.2 M21 114.5 L28.8 116.8 M20.4 120 L27.8 122.2" {...t} />}
      {look.tattoo === 2 && (
        <>
          <path d="M23 99 L18.5 124 L27.5 127 L31 103 Z" fill={INK} opacity=".35" />
          <path d="M23.5 104 L28.5 106.5 L22.5 109.5 L28 112 L21.5 115 L27 117.5 L20.5 120.5 L26 123" {...t} strokeWidth={1.1} />
        </>
      )}
      <path d="M36 74 L21 97 L31 104 L42 84 Z" fill={color} />
      <path d="M21 97 L31 104 L29.6 106.6 L19.4 99.6 Z" fill={ink} opacity=".85" />
    </g>
  );

  return (
    <svg className={className} viewBox="0 0 120 200" role="presentation" aria-hidden="true" focusable="false">
      <ellipse cx="60" cy="196" rx="32" ry="3.2" fill="#000" opacity=".28" />
      {hairBack(look.hair, look.hairColor)}

      {/* legs, socks and boots */}
      <g>
        <rect x="38" y="148" width="16" height="24" fill={skin} /><rect x="66" y="148" width="16" height="24" fill={skin} />
        {look.tattoo === 3 && (
          <>
            <path d="M39.5 154.5 L43 159 L46 154.5 L49.5 159 L52.5 155 M39.5 161 L43 164 L46 161 L49.5 164 L52.5 161.5" {...t} />
            <path d="M67.5 154.5 L71 159 L74 154.5 L77.5 159 L80.5 155 M67.5 161 L71 164 L74 161 L77.5 164 L80.5 161.5" {...t} />
          </>
        )}
        <rect x="37" y="166" width="18" height="22" rx="2" fill={color} /><rect x="65" y="166" width="18" height="22" rx="2" fill={color} />
        <rect x="37" y="170" width="18" height="3" fill={ink} opacity=".85" /><rect x="65" y="170" width="18" height="3" fill={ink} opacity=".85" />
        <rect x="33" y="185" width="25" height="9.5" rx="4.5" fill="#15171c" /><rect x="62" y="185" width="25" height="9.5" rx="4.5" fill="#15171c" />
      </g>
      <path d="M34 116 L86 116 L90 152 L64 152 L60 137 L56 152 L30 152 Z" fill={shorts} />
      <path d="M34 116 L86 116 L86.6 121 L33.4 121 Z" fill={ink} opacity=".5" />

      {/* arms and jersey */}
      {sleeve}
      <g transform="translate(120 0) scale(-1 1)">{sleeve}</g>
      <rect x="53.5" y="62" width="13" height="13" fill={skinShade} />
      <path d={torso} fill={color} />
      {look.tattoo === 4 && <path d="M55.5 70 L58 73.5 L60 70.5 L62 73.5 L64.5 70 M57 67.5 L60 69.5 L63 67.5" fill="none" stroke={INK} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" opacity=".85" />}
      <path d="M52 70 Q60 80 68 70" fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" opacity=".9" />

      {/* badge + number */}
      {crest ? <image href={crest} x="42.5" y="77" width="13" height="13" preserveAspectRatio="xMidYMid meet" /> : <circle cx="49" cy="83.5" r="5" fill={ink} opacity=".35" />}
      {number !== null && <text x="60" y="108" textAnchor="middle" fontSize="15" fontWeight="800" fill={ink} fontFamily="'Barlow Condensed', 'Oswald', Impact, sans-serif">{number}</text>}

      {/* head */}
      <circle cx="43" cy="50" r="3.6" fill={skinShade} /><circle cx="77" cy="50" r="3.6" fill={skinShade} />
      <ellipse cx="60" cy="48" rx="17" ry="20" fill={skin} />
      {hairFront(look.hair, look.hairColor)}
      {face(look.face, look.hairColor)}
      {look.tattoo === 5 && (
        <>
          <path d="M70.5 53.5 Q68.6 57 70.5 58.4 Q72.4 57 70.5 53.5 Z" fill={INK} opacity=".9" />
          <path d="M45 43 L48.5 45.5 L45.5 47.5 L49 50" {...t} strokeWidth={1.1} />
        </>
      )}
    </svg>
  );
};

export default CharacterFigure;
