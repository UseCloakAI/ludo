// cuts: [{ t, before, after }], the average brightness (0 to 1) of the frames either side. A jump of more than `stops` reads as a mistake
export function exposures(cuts, stops = 1.6) {
  return cuts.filter((c) => c.before > 0.02 && c.after > 0.02 && Math.abs(Math.log2(c.after / c.before)) > stops)
    .map((c) => `${c.t.toFixed(2)} s: the picture jumps ${Math.abs(Math.log2(c.after / c.before)).toFixed(1)} stops ${c.after > c.before ? "brighter" : "darker"} on the cut`);
}
