'use strict';

/** Club id (clubs.ts) -> football-data crest number; the PNGs live in api/_lib/crests/. */
const fs = require('fs');
const path = require('path');

const CREST = {
  'man-utd': 66, 'man-city': 65, liverpool: 64, arsenal: 57, chelsea: 61, tottenham: 73, 'real-madrid': 86, barcelona: 81,
  atletico: 78, bayern: 5, dortmund: 4, juventus: 109, 'ac-milan': 98, inter: 108, napoli: 113, psg: 524,
};

/** Club colour and name as on the web card (clubs.ts). */
const CLUB = {
  'man-utd': ['Manchester United', '#da291c'], 'man-city': ['Manchester City', '#6cabdd'], liverpool: ['Liverpool', '#c8102e'], arsenal: ['Arsenal', '#ef0107'],
  chelsea: ['Chelsea', '#034694'], tottenham: ['Tottenham', '#1b2a6b'], 'real-madrid': ['Real Madrid', '#d4a017'], barcelona: ['Barcelona', '#a50044'],
  atletico: ['Atlético Madrid', '#cb3524'], bayern: ['Bayern Munich', '#dc052d'], dortmund: ['Dortmund', '#e6b800'], juventus: ['Juventus', '#161616'],
  'ac-milan': ['AC Milan', '#fb090b'], inter: ['Inter Milan', '#0068a8'], napoli: ['Napoli', '#12a0d7'], psg: ['Paris Saint-Germain', '#004170'],
};
const DEFAULT_COLOR = '#1f7a4a';

/** { color, name } of the member's club, like the web card. */
function clubLook(member) {
  if (member.club === 'custom') return { color: /^#[0-9a-f]{6}$/i.test(member.clubColor || '') ? member.clubColor : DEFAULT_COLOR, name: member.clubName || '' };
  const c = CLUB[member.club];
  return { color: c ? c[1] : DEFAULT_COLOR, name: c ? c[0] : '' };
}

/** data: URI of the club's crest, or '' when unknown / missing. */
function crestHref(clubId) {
  const n = CREST[clubId];
  if (!n) return '';
  try { return `data:image/png;base64,${fs.readFileSync(path.join(__dirname, 'crests', `${n}.png`)).toString('base64')}`; } catch (err) { return ''; }
}

const CREST_IDS = Object.keys(CREST);

module.exports = { crestHref, clubLook, CREST_IDS };
