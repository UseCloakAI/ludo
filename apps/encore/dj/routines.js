import { cuesFor } from './recordings.js';
import { checkPlan, planTransition, PRESETS, windowInfo } from './transitions.js';
import { tempoRatio, fit } from './keys.js';

// Keep lyrics clear in the absence of reliable separation. Bring the next
// record in at full speed if sync would require an audible tempo jump.
export function routine(engine, out, inn, { mode, genre, outPos, previous }) {
  const base = planTransition(engine, out, inn, { outPos });
  const ratio = tempoRatio(inn.bpm(), out.bpmNow());
  const a = out.track.analysis, b = inn.track.analysis;
  const stems = [out, inn].every(d => d.track.stemQuality?.ok);
  const echo = mode === 'dj' && previous !== 'echo' && !cuesFor(out.track.songKey).dry;
  const intro = cuesFor(inn.track.songKey);
  const house = /house/i.test(genre);
  const breaks = /drum (and|&) bass/i.test(genre);
  const lyrics = /pop|hip.?hop|rap|reggaeton/i.test(genre);
  const vocal = [windowInfo(out, outPos, outPos + 8 * out.period()),
    windowInfo(inn, inn.mixInPos(), inn.mixInPos() + 8 * inn.period())];
  const clash = vocal.every(w => w.vocal > 0.25);
  const fast = Math.abs(Math.log2(ratio)) > 0.1;
  const reliable = a.beatConfidence > 0.3 && b.beatConfidence > 0.3;
  const tonal = fit(out.key(), inn.key()) > 0;
  const plan = (type, beats, reason, extra = {}) => {
    const p = checkPlan({ type, beats, source: 'rules', reason, ...extra }, { stems });
    return { ...p, recordings: [out.track.songKey, inn.track.songKey], rate: fast ? 1 : ratio,
      fallback: mode === 'dj' && !stems ? 'No aligned stem pair' : null };
  };
  if (!reliable && breaks && mode === 'mix') return plan('handoff', 4, 'Ease the break into the next intro.');
  if (fast || !reliable && !house) {
    return plan(echo ? 'echo' : 'cut', 4, 'Change on the downbeat at the new tempo.');
  }
  if (mode === 'dj' && stems) {
    if (house && a.drift < 0.05 && b.drift < 0.05) {
      if (intro.earlyLead) return plan('vocals', 8, 'Open the vocal lane before the first line.');
      const p = plan('exchange', 32, 'Bring in drums, swap bass at bar five and keep one lead.');
      // Repeat a stable four-bar percussion intro once if the lead would
      // otherwise enter before the swap. Never loop a vocal or a drifting grid.
      const loop = b.loops?.find(l => (Math.abs(l.start - inn.mixInPos()) < 0.06 || intro.loopIntro && l.start < 30) && l.confidence > 0.7);
      if (loop && inn.track.mixInAt == null && loop.end < inn.duration() - 32 * inn.period()
          && Math.abs(loop.end - loop.start - 16 * inn.period()) < 0.04 && previous !== 'exchange') {
        p.loop = { start: loop.start, end: loop.end, beats: 16 };
      }
      return p;
    }
    if (breaks || !tonal && !lyrics) return plan('drums', 8, 'Swap the drums on the downbeat.');
    return plan('vocals', lyrics || clash ? 8 : 16, 'One lead over the incoming accompaniment.');
  }
  if (lyrics || clash || breaks || !house && !genre) {
    if (echo && !breaks) return plan('echo', 4, 'Leave space around the new vocal.');
    return plan('handoff', 4, 'Trade leads over the last beat of the bar.');
  }
  const beats = a.drift > 0.05 || b.drift > 0.05 ? 8 : 16;
  return plan(tonal && base.type !== 'bass' ? 'blend' : 'bass', beats, 'Trade the lows on a downbeat.');
}

// Last check at commit time. A seek, a mode change or a replaced deck
// can invalidate analysis and previously safe cue points.
export function validRoutine(plan, out, inn, outPos, inPos) {
  if (!plan || !Object.hasOwn(PRESETS, plan.type) ||
      plan.recordings?.[0] !== out.track.songKey || plan.recordings?.[1] !== inn.track.songKey) return false;
  if (![inPos, outPos, plan.rate, plan.beats].every(Number.isFinite) ||
      plan.rate < 0.93 || plan.rate > 1.075 || plan.beats < 0 || plan.beats > 32 ||
      inPos < 0 || inPos + plan.beats * inn.period() >= inn.duration() ||
      outPos < 0 || outPos >= out.duration() ||
      out.beatIndex(out.duration()) - out.beatIndex(outPos) + 0.01 < plan.beats) return false;
  if (PRESETS[plan.type].stems && (!inn.track.stemQuality?.ok || !out.track.stemQuality?.ok)) return false;
  if (plan.loop) {
    const { start, end, beats } = plan.loop;
    if (plan.type !== 'exchange' || beats !== 16 || start !== inPos || !(end < inn.duration()) ||
        Math.abs(end - start - beats * inn.period()) > 0.04 ||
        !inn.track.analysis.loops?.some(l => l.start === start && l.end === end && l.confidence > 0.7)) return false;
  }
  return true;
}
