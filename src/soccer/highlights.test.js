const { ValidationError, youtubeIdOf, parseSheet, videoForSheet } = require('../../api/_lib/soccerStore');

const sheet = (over = {}) => ({
  version: 1,
  source: 'goal-tracker',
  publishedAt: '2026-12-10T12:00:00.000Z',
  videos: [
    { youtubeId: 'Jt5-i4A1clY', offset: 0, duration: 7127 },
    { youtubeId: 'l2mAYwKcCro', offset: -60.04, duration: 7029 },
  ],
  duration: 7127,
  teams: { A: 'Áo trắng', B: 'Áo xanh' },
  score: { A: 1, B: 1 },
  goals: [
    { n: 2, team: 'B', start: 1275, end: 1296, score: '1-1' },
    { n: 1, team: 'A', start: 749.98, end: 765, score: '1-0' },
  ],
  ...over,
});

describe('youtube links', () => {
  it('reads the video id of every link shape the Video tab accepts', () => {
    expect(youtubeIdOf('https://www.youtube.com/watch?v=Jt5-i4A1clY')).toBe('Jt5-i4A1clY');
    expect(youtubeIdOf('https://m.youtube.com/watch?si=x&v=DMAXIoTAxFE&feature=youtu.be')).toBe('DMAXIoTAxFE');
    expect(youtubeIdOf('https://youtu.be/l2mAYwKcCro?t=3')).toBe('l2mAYwKcCro');
    expect(youtubeIdOf('https://www.youtube.com/live/l2mAYwKcCro')).toBe('l2mAYwKcCro');
    expect(youtubeIdOf('not a link')).toBe('');
  });
});

describe('goal sheet from goal-tracker', () => {
  it('sorts the goals and counts the score again', () => {
    const clean = parseSheet(sheet({ score: { A: 9, B: 9 } }));
    expect(clean.goals.map((g) => [g.n, g.team, g.start, g.score])).toEqual([[1, 'A', 750, '1-0'], [2, 'B', 1275, '1-1']]);
    expect(clean.score).toEqual({ A: 1, B: 1 });
    expect(clean.videos[1].offset).toBe(-60);
    expect(clean.source).toBeUndefined();
  });

  it('keeps each video\'s YouTube note with its line breaks', () => {
    const videos = sheet().videos.map((v, k) => ({ ...v, youtubeNote: k ? '' : 'Tỉ số: 1 – 1\r\n\n0:00 Bắt đầu\n12:29 Bàn 1\u0007' }));
    const clean = parseSheet(sheet({ videos }));
    expect(clean.videos[0].youtubeNote).toBe('Tỉ số: 1 – 1\n\n0:00 Bắt đầu\n12:29 Bàn 1');
    expect(clean.videos[1]).not.toHaveProperty('youtubeNote');
    expect(() => parseSheet(sheet({ videos: [{ ...videos[0], youtubeNote: 'x'.repeat(5001) }] }))).toThrow(ValidationError);
  });

  it('refuses clips outside the match, backwards or too long', () => {
    const bad = (goal) => () => parseSheet(sheet({ goals: [goal] }));
    expect(bad({ team: 'A', start: 7000, end: 7200 })).toThrow(ValidationError);
    expect(bad({ team: 'A', start: 100, end: 90 })).toThrow(ValidationError);
    expect(bad({ team: 'A', start: 100, end: 401 })).toThrow(ValidationError);
    expect(bad({ team: 'C', start: 100, end: 110 })).toThrow(ValidationError);
  });

  it('refuses other versions, bad video ids and too many goals', () => {
    expect(() => parseSheet(sheet({ version: 2 }))).toThrow(ValidationError);
    expect(() => parseSheet(sheet({ videos: [{ youtubeId: 'x', offset: 0, duration: 10 }] }))).toThrow(ValidationError);
    const many = Array.from({ length: 101 }, (_, i) => ({ team: 'A', start: i, end: i + 1 }));
    expect(() => parseSheet(sheet({ goals: many }))).toThrow(ValidationError);
  });

  it('finds the video entry holding every YouTube link of the sheet', () => {
    const state = {
      videos: [
        { id: 'old', links: ['https://www.youtube.com/watch?v=Jt5-i4A1clY'] },
        { id: 'v9', links: ['https://youtu.be/l2mAYwKcCro', 'https://www.youtube.com/watch?v=Jt5-i4A1clY'] },
      ],
    };
    expect(videoForSheet(state, parseSheet(sheet())).id).toBe('v9');
    expect(videoForSheet({ videos: [state.videos[0]] }, parseSheet(sheet()))).toBeUndefined();
  });
});
