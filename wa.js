// WhatsApp alerts and customer auto-replies through the Eqmax gateway.
// The gateway is a separate always-on process (`npm run wa`). It cannot run on Vercel: host it on a small always-on server
// and set WA_GATEWAY_URL (and the same WA_GATEWAY_SECRET) on this site. It is an unofficial WhatsApp Web link, so messages are kept few.
import { randomUUID } from 'node:crypto';
import { q, one, settings, setSetting, limited } from './db.js';

const env = process.env;
export const GW = (env.WA_GATEWAY_URL || 'http://127.0.0.1:8788').replace(/\/$/, '');
export const SECRET = env.WA_GATEWAY_SECRET || '';
const DAILY_CAP = 100;

export async function sessionId() {
  let id = (await settings()).wa_session;
  if (!id) { id = randomUUID(); await setSetting('wa_session', id); }
  return id;
}

async function gw(path, method = 'POST', body) {
  if (env.VERCEL && !env.WA_GATEWAY_URL) throw new Error('WhatsApp is not connected. Run the gateway on an always-on server and set WA_GATEWAY_URL here.');
  if (SECRET.length < 16) throw new Error('Set WA_GATEWAY_SECRET (16+ characters), then restart.');
  let r;
  try {
    r = await fetch(GW + path, { method, headers: { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}), signal: AbortSignal.timeout(8000) });
  } catch { throw new Error('The WhatsApp gateway is not running. Start it with: npm run wa'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'WhatsApp gateway error');
  return j;
}

export const status = async () => {
  try { return { reachable: true, ...(await gw(`/sessions/${await sessionId()}`, 'GET')) }; }
  catch (e) { return { reachable: false, state: 'offline', error: e.message }; }
};
export const start = async () => gw(`/sessions/${await sessionId()}/start`);
export const logout = async () => gw(`/sessions/${await sessionId()}/logout`);
export const sendText = async (to, text) => gw(`/sessions/${await sessionId()}/send`, 'POST', { to, text });

const clean = (s, n) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, n);
export const leadText = l =>
  `🏡 *New enquiry*\n*${clean(l.name, 80)}*\n📞 ${clean(l.phone, 20)}${l.email ? `\n✉️ ${clean(l.email, 120)}` : ''}\n🔖 ${clean(l.service, 80) || 'Service not chosen'}${l.message ? `\n💬 ${clean(l.message, 400)}` : ''}\n\nReply from Admin → Leads.`;

// Customers type 10-digit numbers without a country code. 0-prefixed local numbers are also accepted.
export const toIntl = (phone, cc = '91') => {
  let d = String(phone ?? '').replace(/\D/g, '');
  if (String(phone ?? '').trim().startsWith('00')) d = d.slice(2);
  d = d.replace(/^0+/, '');
  if (d.length === 10) d = String(cc).replace(/\D/g, '') + d;
  return d.length >= 11 && d.length <= 15 ? d : null;
};
export const fillTemplate = (tpl, lead) =>
  String(tpl).replaceAll('{name}', clean(lead.name, 80).split(' ')[0] || 'there').replaceAll('{service}', clean(lead.service, 80) || 'your enquiry').slice(0, 1000);

const sleep = ms => new Promise(r => setTimeout(r, ms));

// One reply per phone number per 24 hours, a daily cap, and a short human-looking pause. A visitor can type any number, so this
// keeps the form from being used to message someone else over and over.
async function autoReply(lead, id) {
  const mark = v => q('UPDATE leads SET replied=$1 WHERE id=$2', [v, id]);
  try {
    const st = await settings();
    if (st.autoreply_enabled !== '1') return;
    const to = toIntl(lead.phone, st.country_code);
    if (!to) return mark('skipped: invalid number');
    const recent = await q("SELECT phone FROM leads WHERE replied IN ('sent','sending') AND id<>$1 AND created >= now() - interval '1 day'", [id]);
    if (recent.some(r => toIntl(r.phone, st.country_code) === to)) return mark('skipped: already replied today');
    if (await limited('reply:day', DAILY_CAP, 86400)) return mark('skipped: daily limit');
    await mark('sending'); // claims the number before the pause, so a double submit cannot send twice
    await sleep(4000 + Math.random() * 6000);
    await sendText(to, fillTemplate(st.autoreply_text, lead));
    await mark('sent');
  } catch (e) { console.warn('WhatsApp auto-reply not sent:', e.message); await mark('failed: ' + e.message.slice(0, 80)).catch(() => {}); }
}

// Never throws and never blocks the visitor: a failed alert is logged and the lead is still saved.
export async function alertNewLead(lead) {
  try {
    const st = await settings();
    if (st.alerts_enabled !== '1' || !st.alert_phone) return;
    if (await limited('alert:day', DAILY_CAP, 86400)) return;
    await sendText(st.alert_phone, leadText(lead));
  } catch (e) { console.warn('WhatsApp alert not sent:', e.message); }
}

export async function onNewLead(lead, id) {
  await alertNewLead(lead);
  await autoReply(lead, id);
}
