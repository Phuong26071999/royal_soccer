// Sound effects: tiny WebAudio synth, no audio files. Browsers only allow audio after a user gesture, so the
// context is created lazily on the first call (always triggered by a tap/click).

let ctx: AudioContext | null = null;
let muted = false;
try { muted = localStorage.getItem('sc-tower-mute') === '1'; } catch { /* default: sound on */ }

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem('sc-tower-mute', m ? '1' : '0'); } catch { /* not remembered */ }
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
  if (muted) return;
  try {
    ctx = ctx || new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  } catch { /* no audio support: the game is silent */ }
}

const buzz = (ms: number | number[]) => { try { if (!muted) navigator.vibrate?.(ms); } catch { /* unsupported */ } };

export type Sfx = 'release' | 'land' | 'perfect' | 'miss' | 'topple' | 'stage';

/** `combo` raises the pitch of the perfect chime a semitone-ish step per consecutive perfect. */
export function play(kind: Sfx, combo = 0) {
  switch (kind) {
    case 'release': tone(520, 0.08, 'triangle', 0.08, 330); break;
    case 'land': tone(150, 0.14, 'sine', 0.3, 60); buzz(12); break;
    case 'perfect': {
      const f = 660 * Math.pow(1.0595, Math.min(combo, 12) * 2);
      tone(f, 0.16, 'triangle', 0.22);
      tone(f * 1.5, 0.22, 'triangle', 0.18, undefined, 0.07);
      buzz(22);
      break;
    }
    case 'stage': [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'square', 0.09, undefined, i * 0.09)); break;
    case 'miss': tone(280, 0.45, 'sawtooth', 0.14, 70); buzz([40, 30, 60]); break;
    case 'topple': tone(120, 0.9, 'sawtooth', 0.18, 35); tone(90, 0.7, 'square', 0.1, 30, 0.12); buzz([60, 40, 90, 40, 120]); break;
  }
}
