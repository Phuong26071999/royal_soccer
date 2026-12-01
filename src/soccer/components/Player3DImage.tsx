import React, { useEffect, useState } from 'react';
import { CharacterLook } from '../types';
import { crestSrcFor, snapshotOf } from '../character3dClient';
import { stageOf } from '../character';
import CharacterFigure from './CharacterFigure';

interface Props {
  look: CharacterLook;
  color: string;
  /** Crest image URL of the club (football-data or the member's own). */
  crest?: string;
  number: number | null;
  className?: string;
  /** Pose override and no base: used for the podium (the member's own pose and base are used otherwise). */
  pose?: string;
  bare?: boolean;
  /** Puts the winner's cup on the ground beside the player. */
  trophy?: boolean;
}

/** The 3D player as a still image; a soft placeholder shows while it is being built, the flat figure only when 3D is unavailable. */
const Player3DImage = ({ look, color, crest, number, className, pose: poseOverride, bare, trophy }: Props) => {
  const [shot, setShot] = useState<{ key: string; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const crestSrc = crestSrcFor(crest);
  const stage = stageOf(look);
  const platform = bare ? '' : stage.platform;
  const pose = poseOverride || stage.pose;
  const key = JSON.stringify([look, color, crestSrc || '', number, pose, platform, Boolean(trophy), Boolean(bare)]);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    snapshotOf({ look, color, crestSrc, number }, { pose, platform, trophy, ball: !bare, straight: bare }).then((url) => { if (!alive) return; if (url) setShot({ key, url }); else setFailed(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return shot && shot.key === key
    ? <img className={`sc-fig-3d${className ? ` ${className}` : ''}`} src={shot.url} alt="" draggable={false} />
    : failed
      ? <CharacterFigure look={look} color={color} crest={crest} number={number} />
      : <span className="sc-fig-loading" aria-hidden="true"><i className="bx bx-loader-alt bx-spin"></i></span>;
};

export default Player3DImage;
