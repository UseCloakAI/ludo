/* Announcements from Ludo's admins, read from the account service (announce.js) and shown as notices. */
import { startAnnouncements } from '../announce.js';
import { dialog, notify, closeDialogs } from '../core/overlays.js';

let news = null;
const SEV = { info: 'Heads up', general: 'Announcement', status: 'Status update', critical: 'Critical' };
export const startNews = () => { news ||= startAnnouncements(show); };
export const announced = (a) => news && news.mark(a);
export function read(n) {                                    // { title, body, sev, at }
  closeDialogs();
  dialog({ title: n.title, text: `${SEV[n.sev] || SEV.general} from Ludo, ${new Date(n.at).toLocaleString(undefined, { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`, list: n.body ? [n.body] : [] });
}
function show(a) {
  const sev = SEV[a.severity] ? a.severity : 'general', body = a.body || '', at = +new Date(a.created_at);
  notify({ title: a.title, text: body.length > 110 ? body.slice(0, 107).trimEnd() + '…' : body || `${SEV[sev]} from Ludo`, icon: sev, sev, body, act: 'read:', ms: sev === 'critical' ? 20000 : 12000, action: 'to read', open: () => read({ title: a.title, body, sev, at }) });
}
