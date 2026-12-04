// Catalogue. `hue` drives the ambient background; `url` launches the game (null = coming soon).
export const GAMES = [
  { id: 'rlr', title: 'Red Light Riviera', studio: 'Erebus Studios', genre: 'Open world · Crime',
    blurb: 'A neon coastal city after midnight. Drive, hustle and stay out of the light.',
    hue: [350, 18], glyph: 'rlr', url: null, badge: 'Featured' },
  { id: 'ghostline', title: 'Ghostline', studio: 'Ludo Originals', genre: 'Stealth · Puzzle',
    blurb: 'Slip through a city of signals. Every wire is a path, every camera a clock.',
    hue: [190, 230], glyph: 'ghost', url: null },
  { id: 'driftwire', title: 'Driftwire', studio: 'Ludo Originals', genre: 'Arcade racer',
    blurb: 'Elevated mag-rails, no brakes. Hold the line or lose the run.',
    hue: [28, 330], glyph: 'drift', url: null },
  { id: 'static', title: 'Static Run', studio: 'Ludo Originals', genre: 'Endless runner',
    blurb: 'Outrun the noise. The longer you last, the louder it gets.',
    hue: [160, 200], glyph: 'static', url: null },
  { id: 'ledger', title: 'Neon Ledger', studio: 'Ludo Originals', genre: 'Heist · Strategy',
    blurb: 'Plan the job, pick the crew, balance the books before sunrise.',
    hue: [270, 310], glyph: 'ledger', url: null },
  { id: 'pale', title: 'Pale Signal', studio: 'Ludo Originals', genre: 'Horror',
    blurb: 'A radio station at the edge of the map keeps broadcasting your name.',
    hue: [210, 180], glyph: 'pale', url: null },
  { id: 'hush', title: 'Hush', studio: 'Ludo Originals', genre: 'Co-op · Stealth',
    blurb: 'Two players, one sound meter. Whisper or wake the house.',
    hue: [45, 15], glyph: 'hush', url: null },
];

export const MEDIA = [
  { id: 'music', title: 'Music', genre: 'Soundtracks', blurb: 'Every Ludo score in one place.', hue: [300, 260], glyph: 'music' },
  { id: 'clips', title: 'Captures', genre: 'Gallery', blurb: 'Screenshots and clips you have saved.', hue: [200, 240], glyph: 'clips' },
  { id: 'tv', title: 'Watch', genre: 'Video', blurb: 'Trailers, dev diaries and streams.', hue: [0, 30], glyph: 'tv' },
];

// Simple original glyphs for tile art (100x100 viewBox).
export const GLYPHS = {
  rlr: '<circle cx="50" cy="44" r="18" fill="#ff3b5c"/><path d="M14 78 H86" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".8"/><path d="M24 70 H76" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".45"/>',
  ghost: '<path d="M30 80 V45 a20 20 0 0 1 40 0 V80 l-7-6 -6 6 -7-6 -7 6 -6-6Z" fill="#fff" opacity=".92"/><circle cx="43" cy="47" r="3.5" fill="#0b1a2b"/><circle cx="57" cy="47" r="3.5" fill="#0b1a2b"/>',
  drift: '<path d="M14 68 C40 68 50 32 86 32" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M14 80 C44 80 56 44 86 44" stroke="#ffb347" stroke-width="3" fill="none" stroke-linecap="round" opacity=".8"/>',
  static: '<g fill="#fff">' + Array.from({length: 7}, (_, i) => `<rect x="${18 + i * 10}" y="${50 - (i % 3 + 1) * 8}" width="6" height="${(i % 3 + 1) * 16}" rx="3" opacity="${.5 + (i % 2) * .4}"/>`).join('') + '</g>',
  ledger: '<rect x="28" y="22" width="44" height="56" rx="6" fill="none" stroke="#fff" stroke-width="4"/><path d="M38 38 H62 M38 50 H62 M38 62 H52" stroke="#e7b6ff" stroke-width="4" stroke-linecap="round"/>',
  pale: '<circle cx="50" cy="52" r="6" fill="#fff"/><path d="M36 38 a20 20 0 0 0 0 28 M64 38 a20 20 0 0 1 0 28 M26 28 a34 34 0 0 0 0 48 M74 28 a34 34 0 0 1 0 48" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" opacity=".8"/>',
  hush: '<path d="M50 20 V62" stroke="#fff" stroke-width="7" stroke-linecap="round"/><circle cx="50" cy="78" r="4" fill="#fff"/><path d="M22 50 h10 M68 50 h10" stroke="#ffd27a" stroke-width="4" stroke-linecap="round"/>',
  music: '<path d="M40 70 V30 L70 24 V64" stroke="#fff" stroke-width="5" fill="none" stroke-linejoin="round"/><circle cx="34" cy="70" r="8" fill="#fff"/><circle cx="64" cy="64" r="8" fill="#fff"/>',
  clips: '<rect x="20" y="30" width="60" height="42" rx="8" fill="none" stroke="#fff" stroke-width="5"/><circle cx="50" cy="51" r="10" fill="#fff"/>',
  tv: '<rect x="18" y="28" width="64" height="42" rx="8" fill="none" stroke="#fff" stroke-width="5"/><path d="M45 41 L58 49 L45 57Z" fill="#fff"/><path d="M38 80 H62" stroke="#fff" stroke-width="5" stroke-linecap="round"/>',
};
