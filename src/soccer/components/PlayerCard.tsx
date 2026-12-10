import React from 'react';
import { Member } from '../types';
import { TIERS, ratingOf, topTitle } from '../utils';
import { clubColorOf, crestOf, inkFor } from '../clubs';
import { lookOf, stageOf } from '../character';
import { CardStyle } from '../cardStyle';
import { backdropUrl } from '../characterBackdrop';
import Avatar from './Avatar';
import Player3DImage from './Player3DImage';

export type CardMember = Pick<Member, 'id' | 'name' | 'number' | 'tier' | 'goals' | 'assists' | 'avatar' | 'club' | 'clubName' | 'clubLogo' | 'clubColor' | 'character' | 'titles'>;

interface Props {
  member: CardMember;
  matches: number;
  variant?: CardStyle;
}

/** Player card (shield): the photo (Ultimate) or a customised 3D player in the club's kit (Nhân vật). Themed by the favourite club's colour. */
const PlayerCard = ({ member, matches, variant = 'ultimate' }: Props) => {
  const bg = variant === 'character' ? backdropUrl(stageOf(lookOf(member)).env, 480, 720) : '';
  const color = clubColorOf(member);
  const club = crestOf(member);
  const rating = ratingOf(member);
  const last = member.name.trim().split(/\s+/).pop() || '';
  const style = { '--cc': color, '--ci': inkFor(color) } as React.CSSProperties;
  const label = `${member.name}, rating ${rating}, tier ${TIERS[member.tier].label}, ${member.goals} bàn, ${member.assists || 0} kiến tạo, ${matches} trận`;

  return (
    <div className={`sc-ucard${variant === 'character' ? ' char' : ''}${bg ? ' has-bg' : ''}`} style={style} role="img" aria-label={label}>
      <div className="sc-ucard-in" style={bg ? { backgroundImage: `url(${bg})` } : undefined}>
        <div className="sc-ucard-mark" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <span key={i}>{(club?.name || last).toUpperCase().slice(0, 8)}</span>)}</div>
        <div className="sc-ucard-head">
          <div className="sc-ucard-id">
            <b title={TIERS[member.tier].name}>{TIERS[member.tier].label}</b>
            {member.number !== null && <em>{member.number}</em>}
            {club ? <img className="sc-ucard-crest" src={club.crest} alt="" referrerPolicy="no-referrer" /> : <span className="sc-ucard-crest empty" aria-hidden="true" />}
          </div>
          {variant === 'character'
            ? <div className="sc-ucard-fig"><Player3DImage look={lookOf(member)} color={color} crest={club?.crest} number={member.number} /></div>
            : <div className="sc-ucard-photo"><Avatar member={member} size={112} /></div>}
        </div>
        <div className="sc-ucard-name">{member.name}</div>
        {topTitle(member) && <div className="sc-ucard-title">{topTitle(member)}</div>}
        <div className="sc-ucard-stats">
          <div><b>{member.goals}</b><span>BÀN</span></div>
          <div><b>{member.assists || 0}</b><span>KIẾN TẠO</span></div>
          <div><b>{matches}</b><span>TRẬN</span></div>
        </div>
      </div>
    </div>
  );
};

export default PlayerCard;
