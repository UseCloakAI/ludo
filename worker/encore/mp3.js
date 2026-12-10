/* Pure-JS MP3 verifier, ID3v2 metadata reader, and stem-role classifier for Encore.
   Verifies real MPEG audio frames (2+ consecutive valid sync frames) so HTML error pages
   or corrupted downloads never pass as playable audio. */

const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V1_L2 = [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 0];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];

const SAMPLE_RATES = {
  3: [44100, 48000, 32000], // MPEG 1
  2: [22050, 24000, 16000], // MPEG 2
  0: [11025, 12000, 8000],  // MPEG 2.5
};

function readLatin1(u8, start, len) {
  let out = '';
  const end = Math.min(u8.length, start + len);
  for (let i = start; i < end; i++) {
    const c = u8[i];
    if (c === 0) break;
    if (c >= 0x20 && c <= 0x7e) out += String.fromCharCode(c);
  }
  return out.trim();
}

function decodeId3Text(u8, start, size) {
  if (size <= 1) return '';
  const enc = u8[start];
  const slice = u8.subarray(start + 1, Math.min(u8.length, start + size));
  try {
    if (enc === 3) return new TextDecoder('utf-8').decode(slice).replace(/\0/g, '').trim();
    if (enc === 1 || enc === 2) {
      const le = enc === 1 && slice.length >= 2 && slice[0] === 0xff && slice[1] === 0xfe;
      const off = (enc === 1 && slice.length >= 2 && ((slice[0] === 0xff && slice[1] === 0xfe) || (slice[0] === 0xfe && slice[1] === 0xff))) ? 2 : 0;
      return new TextDecoder(le ? 'utf-16le' : 'utf-16be').decode(slice.subarray(off)).replace(/\0/g, '').trim();
    }
  } catch {}
  return readLatin1(slice, 0, slice.length);
}

function parseId3v2(u8) {
  if (u8.length < 10 || u8[0] !== 0x49 || u8[1] !== 0x44 || u8[2] !== 0x33) {
    return { offset: 0, title: null, artist: null, durationMs: null };
  }
  const major = u8[3];
  const flags = u8[5];
  const size = ((u8[6] & 0x7f) << 21) | ((u8[7] & 0x7f) << 14) | ((u8[8] & 0x7f) << 7) | (u8[9] & 0x7f);
  const tagEnd = Math.min(u8.length, 10 + size + (flags & 0x10 ? 10 : 0));

  let title = null;
  let artist = null;
  let durationMs = null;

  if (major === 3 || major === 4) {
    let p = 10;
    if (flags & 0x40 && p + 4 <= tagEnd) {
      const ext = major === 4
        ? ((u8[p] & 0x7f) << 21) | ((u8[p + 1] & 0x7f) << 14) | ((u8[p + 2] & 0x7f) << 7) | (u8[p + 3] & 0x7f)
        : ((u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]) >>> 0;
      p += ext;
    }
    while (p + 10 <= tagEnd) {
      const id = readLatin1(u8, p, 4);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      const fSize = major === 4
        ? ((u8[p + 4] & 0x7f) << 21) | ((u8[p + 5] & 0x7f) << 14) | ((u8[p + 6] & 0x7f) << 7) | (u8[p + 7] & 0x7f)
        : ((u8[p + 4] << 24) | (u8[p + 5] << 16) | (u8[p + 6] << 8) | u8[p + 7]) >>> 0;
      p += 10;
      if (fSize <= 0 || p + fSize > tagEnd) break;
      if (id === 'TIT2' && !title) title = decodeId3Text(u8, p, Math.min(fSize, 256)) || null;
      else if (id === 'TPE1' && !artist) artist = decodeId3Text(u8, p, Math.min(fSize, 256)) || null;
      else if (id === 'TLEN' && !durationMs) {
        const ms = Number(decodeId3Text(u8, p, Math.min(fSize, 32)));
        if (Number.isFinite(ms) && ms > 1000) durationMs = ms;
      }
      p += fSize;
    }
  }

  return { offset: tagEnd, title, artist, durationMs };
}

function parseFrameHeader(u8, pos) {
  if (pos + 4 > u8.length) return null;
  const b0 = u8[pos], b1 = u8[pos + 1], b2 = u8[pos + 2], b3 = u8[pos + 3];
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;

  const ver = (b1 >> 3) & 3;
  const layer = (b1 >> 1) & 3;
  if (ver === 1 || (layer !== 1 && layer !== 2)) return null; // Layer III (1) or Layer II (2)

  const bi = (b2 >> 4) & 15;
  const si = (b2 >> 2) & 3;
  if (bi === 0 || bi === 15 || si === 3) return null;

  const table = ver === 3 ? (layer === 1 ? BITRATES_V1_L3 : BITRATES_V1_L2) : BITRATES_V2_L3;
  const bitrateKbps = table[bi];
  const sampleRate = SAMPLE_RATES[ver]?.[si];
  if (!bitrateKbps || !sampleRate) return null;

  const pad = (b2 >> 1) & 1;
  const channelMode = (b3 >> 6) & 3;
  const channels = channelMode === 3 ? 1 : 2;
  const samplesPerFrame = (ver === 3 || layer === 2) ? 1152 : 576;
  const frameLen = Math.floor(((samplesPerFrame / 8) * (bitrateKbps * 1000)) / sampleRate) + pad;
  if (frameLen < 24) return null;

  return { ver, layer, bitrateKbps, sampleRate, channels, samplesPerFrame, frameLen };
}

function readVbrFrames(u8, pos, hdr) {
  // Check Xing / Info header
  const sideInfo = hdr.ver === 3 ? (hdr.channels === 1 ? 17 : 32) : (hdr.channels === 1 ? 9 : 17);
  const xingPos = pos + 4 + sideInfo;
  if (xingPos + 12 <= u8.length) {
    const tag = readLatin1(u8, xingPos, 4);
    if (tag === 'Xing' || tag === 'Info') {
      const flags = ((u8[xingPos + 4] << 24) | (u8[xingPos + 5] << 16) | (u8[xingPos + 6] << 8) | u8[xingPos + 7]) >>> 0;
      if (flags & 1) {
        const frames = ((u8[xingPos + 8] << 24) | (u8[xingPos + 9] << 16) | (u8[xingPos + 10] << 8) | u8[xingPos + 11]) >>> 0;
        if (frames > 0) return frames;
      }
    }
  }
  // Check VBRI header
  const vbriPos = pos + 4 + 32;
  if (vbriPos + 18 <= u8.length && readLatin1(u8, vbriPos, 4) === 'VBRI') {
    const frames = ((u8[vbriPos + 14] << 24) | (u8[vbriPos + 15] << 16) | (u8[vbriPos + 16] << 8) | u8[vbriPos + 17]) >>> 0;
    if (frames > 0) return frames;
  }
  return 0;
}

/**
 * Verifies an ArrayBuffer contains a genuine MP3 stream and returns its audio metadata.
 * Throws if invalid or too short.
 */
export function parseMp3(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.length < 4096) throw new Error('MP3 too small');

  // Reject obvious HTML/XML/JSON/text payloads immediately
  const head = readLatin1(u8, 0, 32).toLowerCase();
  if (/^(<!doctype|<html|<xml|\{|\[)/.test(head)) throw new Error('not an MP3 file');

  const id3 = parseId3v2(u8);
  const scanLimit = Math.min(u8.length - 8, id3.offset + 65536);

  let firstPos = -1;
  let firstHdr = null;

  for (let p = id3.offset; p < scanLimit; p++) {
    if (u8[p] !== 0xff || (u8[p + 1] & 0xe0) !== 0xe0) continue;
    const h1 = parseFrameHeader(u8, p);
    if (!h1) continue;
    const p2 = p + h1.frameLen;
    if (p2 + 4 > u8.length) continue;
    const h2 = parseFrameHeader(u8, p2);
    if (!h2 || h2.ver !== h1.ver || h2.layer !== h1.layer || h2.sampleRate !== h1.sampleRate) continue;
    // Require a third matching frame when buffer allows to avoid false sync positives
    const p3 = p2 + h2.frameLen;
    if (p3 + 4 <= u8.length) {
      const h3 = parseFrameHeader(u8, p3);
      if (!h3 || h3.ver !== h1.ver || h3.sampleRate !== h1.sampleRate) continue;
    }
    firstPos = p;
    firstHdr = h1;
    break;
  }

  if (!firstHdr) throw new Error('no valid MP3 frames found');

  // Account for trailing ID3v1 tag (128 bytes)
  const hasId3v1 = u8.length > 128 && u8[u8.length - 128] === 0x54 && u8[u8.length - 127] === 0x41 && u8[u8.length - 126] === 0x47;
  const audioBytes = Math.max(1, u8.length - firstPos - (hasId3v1 ? 128 : 0));

  const vbrFrames = readVbrFrames(u8, firstPos, firstHdr);
  let durationSec;
  if (vbrFrames > 0) {
    durationSec = (vbrFrames * firstHdr.samplesPerFrame) / firstHdr.sampleRate;
  } else if (id3.durationMs && id3.durationMs > 5000 && id3.durationMs < 1800000) {
    durationSec = id3.durationMs / 1000;
  } else {
    // Sample up to 64 frames to detect average bitrate in case of headerless VBR
    let p = firstPos, count = 0, sumBr = 0;
    while (count < 64 && p + 4 <= u8.length) {
      const h = parseFrameHeader(u8, p);
      if (!h || h.sampleRate !== firstHdr.sampleRate) break;
      sumBr += h.bitrateKbps;
      count++;
      p += h.frameLen;
    }
    const avgKbps = count > 0 ? sumBr / count : firstHdr.bitrateKbps;
    durationSec = (audioBytes * 8) / (avgKbps * 1000);
  }

  durationSec = Math.round(durationSec * 10) / 10;
  if (!Number.isFinite(durationSec) || durationSec < 5) throw new Error('MP3 duration too short');

  const avgBitrateKbps = Math.round((audioBytes * 8) / (durationSec * 1000));

  return {
    bytes: u8.length,
    durationSec,
    bitrateKbps: Math.max(32, Math.min(320, avgBitrateKbps || firstHdr.bitrateKbps)),
    sampleRate: firstHdr.sampleRate,
    channels: firstHdr.channels,
    title: id3.title,
    artist: id3.artist,
  };
}

/* ---------- Stem Role Classification & Multitrack Label Cleaning ---------- */

const STEM_PATTERNS = [
  { role: 'vocals', label: 'Vocals', family: 'vocals', re: /\b(vocals?|vox|lvox|lead[\s_-]?vox|lead[\s_-]?vocal|lead[\s_-]?comp|voice|acapella|a[\s_-]?capella|singing|choir|bgv|bg[\s_-]?vox|backing[\s_-]?vox|backing[\s_-]?vocal|howl|bridge[\s_-]?take|od[\s_-]?take|harmonies|harmony)\b/i },
  { role: 'drums', label: 'Drums', family: 'drums', re: /\b(drums?|percussion|perc|kick|snare|hi[\s_-]?hat|hats?|cymbals?|crash|ride|beats?|kit|toms?|clap|claps|shaker|tambourine|timpani|stick|linn|sn)\b/i },
  { role: 'bass', label: 'Bass', family: 'bass', re: /\b(bass|sub[\s_-]?bass|808|low[\s_-]?end|minimoog|dx7[\s_-]?bass)\b/i },
  { role: 'guitar', label: 'Guitar', family: 'guitar', re: /\b(guitars?|gtr|acoustic[\s_-]?gtr|electric[\s_-]?gtr|rhythm[\s_-]?gtr|lead[\s_-]?gtr)\b/i },
  { role: 'keys', label: 'Keys', family: 'piano', re: /\b(piano|keys|keyboards?|organ|rhodes|wurli|clav|clavinet|harpsichord|ep)\b/i },
  { role: 'synth', label: 'Synth', family: 'synth_pad', re: /\b(synths?|synclavier|synclaviar|pads?|arps?|theremin|strings?|orchestra|brass|horns?|sax|saxophone|flute|marimba|bells?)\b/i },
  { role: 'instrumental', label: 'Instrumental', family: 'ensemble', re: /\b(instrumental|inst|backing|karaoke|no[\s_-]?vocals?|music[\s_-]?only|accompaniment|band)\b/i },
  { role: 'other', label: 'Other', family: 'other', re: /\b(other|others|rest|misc|fx|effects|intro|hits|counter|click|metronome)\b/i },
];

export function detectStemRole(text) {
  const clean = String(text || '').replace(/[_./-]+/g, ' ');
  for (const p of STEM_PATTERNS) {
    if (p.re.test(clean)) return { role: p.role, label: p.label, family: p.family };
  }
  return null;
}

export function isCountInTrack(text) {
  return /\b(bar[\s_-]?counter|click[\s_-]?track|metronome|count[\s_-]?in)\b/i.test(String(text || ''));
}

export function cleanStemLabel(fileName, fallback = 'Stem') {
  let s = String(fileName || '').split('/').pop() || '';
  s = s.replace(/\.[a-z0-9]{2,5}$/i, '');
  // Strip common studio multitrack prefixes/suffixes like "Audio01_", "Track_02)", "001_", "_01", "_1", "-PiSh_01"
  s = s.replace(/^(?:audio|track)?\s*0*\d{1,3}\s*[)._ -]+\s*/i, '');
  s = s.replace(/-[A-Za-z0-9]{2,6}_0?\d+$/i, '');
  s = s.replace(/[_\s]+0?\d$/i, '');
  s = s.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s || fallback;
}

export const DEFAULT_SPLIT_STEMS = [
  { id: 'vocals', role: 'vocals', label: 'Vocals', family: 'vocals' },
  { id: 'drums', role: 'drums', label: 'Drums', family: 'drums' },
  { id: 'bass', role: 'bass', label: 'Bass', family: 'bass' },
  { id: 'other', role: 'other', label: 'Other', family: 'other' },
];
