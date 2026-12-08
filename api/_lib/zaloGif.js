'use strict';

/**
 * "@Bot gif" / "@Bot gif mèo": the bot drops a random GIF into the group.
 * Uses Giphy's random endpoint (GIPHY_API_KEY, rating g). Without a key the bot says so instead of failing silently.
 */

const { norm } = require('./zaloData');

/** Does the message ask for a GIF? ("gif", "gif mèo", "random gif", "cho cái gif") */
const gifIntent = (body) => /\bgif\b/.test(norm(body));

/** The topic after the word "gif" ("gif mèo ngầu" -> "mèo ngầu"), '' for a plain "gif". */
function gifTopic(body) {
  const rest = String(body || '').replace(/^.*?\bgif\b/i, '');
  return rest.replace(/\b(ngẫu nhiên|ngau nhien|random|đi|di|nha|nhé|nhe|cái|cai|một|mot|1)\b/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

// A plain "gif" draws from these: mostly cats, dogs and silly stuff
const POOL = ['cat', 'funny cat', 'cat fail', 'dog', 'funny dog', 'puppy', 'funny', 'meme', 'lol', 'epic fail', 'facepalm', 'dance', 'funny animals', 'football fail', 'bruh', 'crazy'];
// Vietnamese topics people are likely to type -> something Giphy understands
const ALIAS = { meo: 'cat', cho: 'dog', cun: 'puppy', hai: 'funny', vui: 'funny', bua: 'meme', 'vui ve': 'funny', 'cuoi': 'lol', 'ngu': 'fail', bong: 'football', 'bong da': 'football' };

/** The Giphy tag for a topic: its alias when we know one, the topic itself, or a random pick from POOL for a plain "gif". */
function gifTag(topic, rand = Math.random) {
  const t = norm(topic);
  if (!t) return POOL[Math.floor(rand() * POOL.length)];
  return ALIAS[t] || topic;
}

/** { url, title } of a random GIF, or null when Giphy has none / is not set up. Throws on network errors. */
async function randomGif(topic, { fetchImpl = globalThis.fetch, key = process.env.GIPHY_API_KEY, timeoutMs = 6000 } = {}) {
  if (!key) return { missingKey: true };
  const api = new URL('https://api.giphy.com/v1/gifs/random');
  api.searchParams.set('api_key', key);
  api.searchParams.set('rating', 'g');
  if (topic) api.searchParams.set('tag', topic);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let data;
  try {
    const res = await fetchImpl(api, { signal: ctl.signal });
    if (!res.ok) throw new Error(`giphy ${res.status}`);
    data = (await res.json()).data || {};
  } finally {
    clearTimeout(timer);
  }
  const images = data.images || {};
  // Zalo's sendPhoto takes JPEG/PNG/WebP up to 2 MB from a URL (no .gif): try an animated WebP that fits, else the GIF (Zalo may refuse it, then the link is sent)
  const webp = ['fixed_height', 'downsized_medium', 'fixed_width', 'original']
    .map((k) => images[k]).find((i) => i && /^https:\/\/media\d*\.giphy\.com\/.+\.webp/.test(i.webp || '') && Number(i.webp_size) > 0 && Number(i.webp_size) <= 1900000);
  const url = (webp && webp.webp) || (images.downsized && images.downsized.url) || (images.original && images.original.url) || '';
  return /^https:\/\/media\d*\.giphy\.com\//.test(url) ? { url, page: data.url || url, title: data.title || '' } : null;
}

// A mention nobody understood gets one of these (annoyed / eye-roll / what-the-heck)
const GRUMPY = ['annoyed', 'eye roll', 'facepalm', 'whatever', 'confused', 'angry cat', 'are you kidding me', 'seriously', 'disappointed', 'unimpressed'];

module.exports = { GRUMPY, gifIntent, gifTopic, gifTag, randomGif, POOL };
