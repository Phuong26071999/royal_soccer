import React from 'react';
import { Member } from '../types';
import { STAT_KEYS, STAT_LABELS, TIERS, ratingOf, statsOf } from '../utils';
import { clubColorOf, crestOf, inkFor } from '../clubs';
import { lookOf } from '../character';
import { CardStyle } from '../cardStyle';
import Avatar from './Avatar';
import Player3DImage from './Player3DImage';

export type CardMember = Pick<Member, 'id' | 'name' | 'number' | 'tier' | 'goals' | 'avatar' | 'club' | 'clubName' | 'clubLogo' | 'clubColor' | 'stats' | 'character'>;

interface Props {
  member: CardMember;
  matches: number;
  variant?: CardStyle;
}

const SHORT: Record<(typeof STAT_KEYS)[number], string> = { pac: 'TỐC', sho: 'SÚT', pas: 'CHU', dri: 'RÊ', def: 'THỦ', phy: 'LỰC' };

/** Player card (shield): the photo, or a customised player figure in the club's kit. Themed by the favourite club's colour. */
const PlayerCard = ({ member, matches, variant = 'ultimate' }: Props) => {
  const color = clubColorOf(member);
  const club = crestOf(member);
  const rating = ratingOf(member);
  const stats = statsOf(member);
  const lastName = member.name.trim().split(/\s+/).pop() || '';
  const style = { '--cc': color, '--ci': inkFor(color) } as React.CSSProperties;
  const label = `${member.name}, rating ${rating}, tier ${TIERS[member.tier].label}, ${member.goals} bàn, ${matches} trận`;

  return (
    <div className={`sc-ucard${variant === 'character' ? ' char' : ''}`} style={style} role="img" aria-label={label}>
      <div className="sc-ucard-in">
        <div className="sc-ucard-mark" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <span key={i}>{(club?.name || lastName).toUpperCase().slice(0, 8)}</span>)}</div>
        <div className="sc-ucard-head">
          <div className="sc-ucard-id">
            <b title={TIERS[member.tier].name}>{TIERS[member.tier].label}</b>
            <span title="Rating">{rating}</span>
            {club ? <img src={club.crest} alt="" referrerPolicy="no-referrer" /> : <i className="bx bx-shield-quarter" aria-hidden="true"></i>}
            <em>{member.number ?? '--'}</em>
          </div>
          {variant === 'character'
            ? <div className="sc-ucard-fig"><Player3DImage look={lookOf(member)} color={color} crest={club?.crest} number={member.number} /></div>
            : <div className="sc-ucard-photo"><Avatar member={member} size={112} /></div>}
        </div>
        <div className="sc-ucard-name">{member.name}</div>
        <div className="sc-ucard-stats">
          {STAT_KEYS.map((k) => <div key={k} title={STAT_LABELS[k]}><b>{stats[k]}</b><span>{SHORT[k]}</span></div>)}
        </div>
      </div>
    </div>
  );
};

export default PlayerCard;
