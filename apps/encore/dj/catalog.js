// Encore /song IDs expire. A hint is useful only while it resolves to the same
// bytes. Never promote a hint to a shared preference or replace a user's save.
export const acoustic = '2a163e99d1f22739de71a8ebdb6b06e103f86baa279ab80e797a10ca4f50f97f';
export const studio = 'b1b359780b4a42d1f4150c2552db2cdba660c7f70dd34f966323760ea26b1bd6';
export const rejected = (song) => song?.id === acoustic.slice(0, 16) || song?.audio?.sha256 === acoustic;
export const firework = (q) => /^(katy perry firework|firework katy perry)$/i.test(String(q).replace(/[^a-z0-9]+/gi, ' ').trim());

export function studioMatch(song) {
  return !rejected(song) && (song?.audio?.sha256 === studio ||
    (song?.source?.page === 'https://www.youtube.com/watch?v=KLc5qNAzLaM' &&
     /^katy perry$/i.test(song.artist) && /^firework$/i.test(song.title) &&
     /^(?:katy perry\s*[-–—:]?\s*)?firework(?:\s*[([](?:official )?audio[)\]])?$/i.test(song.name || '') &&
     Math.abs(song.audio?.durationSec - 227.893) < 2));
}
