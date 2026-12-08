'use strict';

/** Club id (clubs.ts) -> football-data crest number; the PNGs live in api/_lib/crests/. */
const fs = require('fs');
const path = require('path');

const CREST = {
  'man-utd': 66, 'man-city': 65, liverpool: 64, arsenal: 57, chelsea: 61, tottenham: 73, 'real-madrid': 86, barcelona: 81,
  atletico: 78, bayern: 5, dortmund: 4, juventus: 109, 'ac-milan': 98, inter: 108, napoli: 113, psg: 524,
};

/** data: URI of the club's crest, or '' when unknown / missing. */
function crestHref(clubId) {
  const n = CREST[clubId];
  if (!n) return '';
  try { return `data:image/png;base64,${fs.readFileSync(path.join(__dirname, 'crests', `${n}.png`)).toString('base64')}`; } catch (err) { return ''; }
}

module.exports = { crestHref };
