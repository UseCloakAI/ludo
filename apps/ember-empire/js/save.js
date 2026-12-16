/* Saves: on this computer, in localStorage under ember_*. A "game" is one sky (a player profile with its own
   level, XP, Influence and planets). New games start blank: no planets, level 1. */
import { VERSION } from './data.js';

const KEY = 'ember_saves';

function read() {
  try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (d && Array.isArray(d.games)) return d; } catch {}
  return { v: 1, games: [] };
}
function write(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch { return false; } }

export const listGames = () => read().games.slice().sort((a, b) => b.updated - a.updated);
export const getGame = (id) => read().games.find((g) => g.id === id) || null;

export function newGame(name) {
  const d = read();
  const g = { id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, created: Date.now(), updated: Date.now(),
    level: 1, xp: 0, influence: 0, planets: [], focus: null, build: VERSION };
  d.games.push(g); write(d);
  return g;
}

export function saveGame(g) {
  const d = read(); g.updated = Date.now();
  const i = d.games.findIndex((x) => x.id === g.id);
  if (i >= 0) d.games[i] = g; else d.games.push(g);
  return write(d);
}

export function deleteGame(id) { const d = read(); d.games = d.games.filter((g) => g.id !== id); write(d); }

// A whole game as a file, and back. Imports get a fresh id so they never overwrite a game on this computer.
export function exportGame(g) { return JSON.stringify({ ember: 1, build: VERSION, game: g }); }
export function importGame(text) {
  let d; try { d = JSON.parse(text); } catch { return { error: "That file isn't an Ember & Empire save." }; }
  const g = d && d.ember === 1 && d.game;
  if (!g || !Array.isArray(g.planets) || typeof g.level !== 'number') return { error: "That file isn't an Ember & Empire save." };
  g.id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  if (getGame(g.id)) return { error: 'Try again.' };
  if (listGames().some((x) => x.name === g.name)) g.name = `${g.name} (imported)`;
  return saveGame(g) ? { game: g } : { error: "Couldn't import: this browser's storage is full." };
}
