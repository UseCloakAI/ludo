/* Which renderer this launch uses. High ("hd") and Low are separate material
   families with separate downloads, picked once at start: neither has to carry
   the other's shaders or textures. */
export const GFX = { hd: false, layers: null, albedo: { value: null }, normal: { value: null } };
export function pickRenderer(hd) { GFX.hd = !!hd; }
