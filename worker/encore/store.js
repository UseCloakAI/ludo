/* Blob store: R2 when bound, else KV (values ≤25 MB; MIDI ≤1 MB, SoundFonts ~0.3-3 MB). Same tiny API either way. */
export function blobs(env) {
  if (env.R2) return env.R2;
  const k = (key) => `encore:blob:${key}`;
  return {
    head: async (key) => (await env.KV.get(k(key), 'stream'))?.cancel().then(() => true) ?? null,
    get: async (key) => {
      const v = await env.KV.get(k(key), 'arrayBuffer');
      return v && { body: v, json: async () => JSON.parse(new TextDecoder().decode(v)) };
    },
    put: (key, v) => env.KV.put(k(key), v),
  };
}
