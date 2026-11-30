import React, { useEffect, useState } from 'react';
import { CharacterLook } from '../types';
import { crestSrcFor, snapshotOf } from '../character3dClient';
import { useStudioPrefs } from '../characterPrefs';
import { stageOf } from '../character';
import CharacterFigure from './CharacterFigure';

interface Props {
  look: CharacterLook;
  color: string;
  /** Crest image URL of the club (football-data or the member's own). */
  crest?: string;
  number: number | null;
  className?: string;
}

/** The 3D player as a still image; the flat figure shows while it is being built or when 3D is unavailable. */
const Player3DImage = ({ look, color, crest, number, className }: Props) => {
  const [shot, setShot] = useState<{ key: string; url: string } | null>(null);
  const crestSrc = crestSrcFor(crest);
  const [prefs] = useStudioPrefs();
  const platform = stageOf(look).platform;
  const key = JSON.stringify([look, color, crestSrc || '', number, prefs.pose, platform]);
  useEffect(() => {
    let alive = true;
    snapshotOf({ look, color, crestSrc, number }, { pose: prefs.pose, platform }).then((url) => { if (alive && url) setShot({ key, url }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return shot && shot.key === key
    ? <img className={`sc-fig-3d${className ? ` ${className}` : ''}`} src={shot.url} alt="" draggable={false} />
    : <CharacterFigure look={look} color={color} crest={crest} number={number} />;
};

export default Player3DImage;
