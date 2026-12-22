/* Shared HTTP helpers for Ludo's Worker. */
export const err = (status, code, message) => Object.assign(new Error(message), { status, code });

export const send = (body, status = 200, headers = {}) => new Response(
  typeof body === 'string' || body instanceof ArrayBuffer || body?.getReader ? body : JSON.stringify(body),
  { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });

// Who may call the APIs from a browser: Ludo itself (prod, previews, any host it's served from), local dev,
// and the extra origins in EXTRA_ORIGINS (e.g. a game's public web copy).
export function originOk(req, env) {
  const o = req.headers.get('origin');
  if (!o) return false;
  if (o === new URL(req.url).origin) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return true;
  return (env.EXTRA_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean).includes(o);
}

export function cors(req, env, pub) {
  const o = req.headers.get('origin');
  const allow = pub ? '*' : o && originOk(req, env) ? o : null;
  return allow ? { 'access-control-allow-origin': allow, 'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type,x-ludo-app,authorization', 'access-control-max-age': '86400', vary: 'origin' } : {};
}
