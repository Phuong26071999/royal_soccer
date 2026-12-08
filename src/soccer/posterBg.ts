/** Photo backgrounds for the lineup poster (files in public/bg, also used by the Zalo bot's picture). dim = how much black goes over it. */
export interface PosterBg { id: string; label: string; dim: number }

export const POSTER_BGS: PosterBg[] = [
  { id: 'stadium-blue', label: 'Sân vận động xanh', dim: 0.35 },
  { id: 'stadium-red', label: 'Sân vận động đỏ', dim: 0.4 },
  { id: 'halftone-red', label: 'Chấm bi đỏ', dim: 0.5 },
  { id: 'streak-red', label: 'Vệt sơn đỏ', dim: 0.65 },
  { id: 'pattern-grey', label: 'Hoa văn xám', dim: 0.7 },
  { id: 'shards-navy', label: 'Mảnh vỡ xanh navy', dim: 0.2 },
  { id: 'swirl-navy', label: 'Xoáy xanh navy', dim: 0.15 },
];

export const bgById = (id?: string) => POSTER_BGS.find((b) => b.id === id);
export const bgUrl = (id: string) => `/bg/${id}.jpg`;
