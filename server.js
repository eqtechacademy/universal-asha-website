import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { q, one, ready, hashPw, checkPw, settings, limited } from './db.js';
import * as V from './views.js';
import { SCENES } from './photos.js';
import * as WA from './wa.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' });
  next();
});
// static first, so photos and CSS never wait for the database
app.use('/admin', express.static('public/admin', { index: 'index.html', maxAge: '5m' }));
app.use(express.static('public', { maxAge: '1d' }));
app.use(async (req, res, next) => { try { await ready(); next(); } catch (e) { next(e); } });

// ---------- public pages ----------
const CACHE = 'public, max-age=0, s-maxage=30, stale-while-revalidate=300';
const page = fn => async (req, res) => res.type('html').set('Cache-Control', CACHE).send(await fn(req));
app.get('/', page(V.home));
app.get('/about', page(V.about));
app.get('/services', page(V.servicesIndex));
app.get('/services/:slug', async (req, res, next) => {
  const s = await one('SELECT * FROM services WHERE slug=$1 AND active=1', [req.params.slug]);
  s ? res.type('html').set('Cache-Control', CACHE).send(await V.servicePage(s)) : next();
});
app.get('/founder', page(V.founder));
app.get('/locations', page(V.locations));
app.get('/contact', page(V.contact));
app.get('/credits', page(V.creditsPage));

app.post('/api/lead', async (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // honeypot
  if (await limited('lead:' + req.ip, 8, 3600)) return res.status(429).json({ error: 'Too many enquiries. Please try again later.' });
  const t = (v, n) => String(v ?? '').trim().slice(0, n);
  const lead = { name: t(b.name, 80), phone: t(b.phone, 20), email: t(b.email, 120), service: t(b.service, 80), message: t(b.message, 1500), source: t(b.source, 120) };
  if (lead.name.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
  if (lead.phone.replace(/\D/g, '').length < 7) return res.status(400).json({ error: 'Please enter a valid phone number.' });
  if (lead.email && !/^\S+@\S+\.\S+$/.test(lead.email)) return res.status(400).json({ error: 'Please enter a valid email.' });
  const row = await one('INSERT INTO leads(name,phone,email,service,message,source) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
    [lead.name, lead.phone, lead.email, lead.service, lead.message, lead.source]);
  res.json({ ok: true });
  waitUntil(WA.onNewLead(lead, row.id)); // after the reply: the visitor never waits for WhatsApp
});

// ---------- WhatsApp gateway webhook ----------
app.post('/api/whatsapp/hook', (req, res) => {
  const given = Buffer.from(String(req.headers['x-gateway-secret'] || '')), want = Buffer.from(WA.SECRET);
  if (!want.length || given.length !== want.length || !timingSafeEqual(given, want)) return res.status(401).json({ error: 'Not allowed' });
  if (process.env.WA_HOOK_DEBUG === '1' && req.body?.type === 'message') console.log(`[gateway→site] to ${req.body.phone}:\n${req.body.text}`);
  res.json({ ok: true }); // alerts are one-way: replies are read on the phone itself
});

// ---------- admin auth: signed cookie, no server memory (works on serverless) ----------
const SECRET = process.env.SESSION_SECRET || '';
if (SECRET.length < 16) console.warn('Set SESSION_SECRET (16+ characters): admin sign-in is disabled until then.');
const sign = p => createHmac('sha256', SECRET).update(p).digest('base64url');
const makeToken = a => { const p = Buffer.from(JSON.stringify({ id: a.id, username: a.username, exp: Date.now() + 12 * 3600e3 })).toString('base64url'); return `${p}.${sign(p)}`; };
const readToken = tok => {
  if (SECRET.length < 16 || !tok) return null;
  const [p, s] = String(tok).split('.');
  if (!p || !s) return null;
  const want = Buffer.from(sign(p)), got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url').toString()); return o.exp > Date.now() ? o : null; } catch { return null; }
};
const cookie = req => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map(c => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
const secure = req => (req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
const auth = (req, res, next) => {
  const s = readToken(cookie(req).sid);
  if (!s) return res.status(401).json({ error: 'Not signed in' });
  req.admin = s; next();
};
const jsonOnly = (req, res, next) =>
  req.method === 'GET' || req.is('application/json') ? next() : res.status(415).json({ error: 'JSON only' });

app.post('/api/admin/login', async (req, res) => {
  if (await limited('login:' + req.ip, 10, 900)) return res.status(429).json({ error: 'Too many attempts. Wait a few minutes.' });
  if (SECRET.length < 16) return res.status(503).json({ error: 'Admin sign-in is not configured (SESSION_SECRET).' });
  const { username = '', password = '' } = req.body || {};
  const row = await one('SELECT * FROM admins WHERE username=$1', [String(username)]);
  if (!row || !checkPw(String(password), row)) return res.status(401).json({ error: 'Wrong username or password' });
  res.set('Set-Cookie', `sid=${makeToken(row)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure(req)}`).json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => {
  res.set('Set-Cookie', `sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure(req)}`).json({ ok: true });
});
app.get('/api/admin/session', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(readToken(cookie(req).sid) ? { ok: true, scenes: SCENES } : { ok: false });
});

const admin = express.Router();
admin.use(auth, jsonOnly, (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use('/api/admin', admin);

admin.get('/stats', async (req, res) => {
  const c = async sql => (await one(sql)).c;
  res.json({
    total: await c('SELECT COUNT(*)::int c FROM leads'),
    fresh: await c("SELECT COUNT(*)::int c FROM leads WHERE status='new'"),
    week: await c("SELECT COUNT(*)::int c FROM leads WHERE created >= now() - interval '7 days'"),
    won: await c("SELECT COUNT(*)::int c FROM leads WHERE status='won'"),
    byService: await q("SELECT COALESCE(NULLIF(service,''),'Not specified') name, COUNT(*)::int c FROM leads GROUP BY 1 ORDER BY c DESC"),
  });
});

const STATUSES = ['new', 'contacted', 'qualified', 'won', 'lost'];
admin.get('/leads', async (req, res) => {
  const { status = '', service = '', q: search = '' } = req.query, w = [], p = [];
  if (STATUSES.includes(status)) { p.push(status); w.push(`status=$${p.length}`); }
  if (service) { p.push(service); w.push(`service=$${p.length}`); }
  if (search) { p.push(`%${search}%`); w.push(`(name ILIKE $${p.length} OR phone ILIKE $${p.length} OR email ILIKE $${p.length} OR message ILIKE $${p.length})`); }
  res.json(await q(`SELECT * FROM leads ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT 1000`, p));
});
admin.patch('/leads/:id', async (req, res) => {
  const { status, notes } = req.body || {};
  if (status !== undefined) {
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Bad status' });
    await q('UPDATE leads SET status=$1 WHERE id=$2', [status, req.params.id]);
  }
  if (notes !== undefined) await q('UPDATE leads SET notes=$1 WHERE id=$2', [String(notes).slice(0, 2000), req.params.id]);
  res.json({ ok: true });
});
admin.delete('/leads/:id', async (req, res) => { await q('DELETE FROM leads WHERE id=$1', [req.params.id]); res.json({ ok: true }); });

const csvCell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
app.get('/api/admin/leads.csv', auth, async (req, res) => {
  const rows = await q('SELECT * FROM leads ORDER BY id DESC');
  const cols = ['id', 'created', 'name', 'phone', 'email', 'service', 'message', 'source', 'status', 'notes', 'replied'];
  res.type('text/csv').set('Content-Disposition', 'attachment; filename="leads.csv"')
    .send([cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c] instanceof Date ? r[c].toISOString() : r[c])).join(','))].join('\r\n'));
});

// services
const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const svcFields = b => {
  const t = (v, n) => String(v ?? '').trim().slice(0, n);
  return [t(b.title, 80), t(b.category, 40) || 'Stays', t(b.tagline, 140), t(b.summary, 300), t(b.description, 5000), t(b.features, 2000),
    SCENES.includes(b.scene) ? b.scene : 'living', t(b.image, 500), b.active ? 1 : 0, parseInt(b.sort) || 0];
};
admin.get('/services', async (req, res) => res.json(await q('SELECT * FROM services ORDER BY sort,id')));
admin.post('/services', async (req, res) => {
  const f = svcFields(req.body || {});
  if (!f[0]) return res.status(400).json({ error: 'Title is required' });
  const base = slugify(req.body.slug || f[0]) || 'service'; let slug = base, n = 1;
  while (await one('SELECT 1 FROM services WHERE slug=$1', [slug])) slug = `${base}-${++n}`;
  const r = await one('INSERT INTO services(slug,title,category,tagline,summary,description,features,scene,image,active,sort) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id', [slug, ...f]);
  res.json({ ok: true, id: r.id, slug });
});
admin.put('/services/:id', async (req, res) => {
  const f = svcFields(req.body || {});
  if (!f[0]) return res.status(400).json({ error: 'Title is required' });
  await q('UPDATE services SET title=$1,category=$2,tagline=$3,summary=$4,description=$5,features=$6,scene=$7,image=$8,active=$9,sort=$10 WHERE id=$11', [...f, req.params.id]);
  res.json({ ok: true });
});
admin.delete('/services/:id', async (req, res) => { await q('DELETE FROM services WHERE id=$1', [req.params.id]); res.json({ ok: true }); });

// locations
const locFields = b => {
  const t = (v, n) => String(v ?? '').trim().slice(0, n);
  return [t(b.name, 80), t(b.city, 80), t(b.blurb, 400), SCENES.includes(b.scene) ? b.scene : 'pool', b.active ? 1 : 0, parseInt(b.sort) || 0];
};
admin.get('/locations', async (req, res) => res.json(await q('SELECT * FROM locations ORDER BY sort,id')));
admin.post('/locations', async (req, res) => {
  const f = locFields(req.body || {}); if (!f[0]) return res.status(400).json({ error: 'Name is required' });
  await q('INSERT INTO locations(name,city,blurb,scene,active,sort) VALUES($1,$2,$3,$4,$5,$6)', f); res.json({ ok: true });
});
admin.put('/locations/:id', async (req, res) => {
  const f = locFields(req.body || {}); if (!f[0]) return res.status(400).json({ error: 'Name is required' });
  await q('UPDATE locations SET name=$1,city=$2,blurb=$3,scene=$4,active=$5,sort=$6,sample=0 WHERE id=$7', [...f, req.params.id]); res.json({ ok: true });
});
admin.delete('/locations/:id', async (req, res) => { await q('DELETE FROM locations WHERE id=$1', [req.params.id]); res.json({ ok: true }); });

// whatsapp
const wrapWa = fn => async (req, res) => { try { res.json(await fn(req)); } catch (e) { res.status(400).json({ error: e.message }); } };
admin.get('/wa', wrapWa(() => WA.status()));
admin.post('/wa/start', wrapWa(async () => { await WA.start(); return WA.status(); }));
admin.post('/wa/logout', wrapWa(async () => { await WA.logout(); return WA.status(); }));
admin.post('/wa/test-reply', wrapWa(async () => {
  const st = await settings();
  if (!st.alert_phone) throw new Error('Save an alert number first. The preview is sent there.');
  await WA.sendText(st.alert_phone, WA.fillTemplate(st.autoreply_text, { name: 'Priya Sharma', service: 'Service Apartments' }));
  return { ok: true };
}));
admin.post('/wa/test', wrapWa(async () => {
  const st = await settings();
  if (!st.alert_phone) throw new Error('Save an alert number first.');
  await WA.sendText(st.alert_phone, WA.leadText({ name: 'Test enquiry', phone: '0000000000', service: 'Alert test', message: 'If you can read this, WhatsApp alerts are working.' }));
  return { ok: true };
}));

// settings + password
const SETTING_KEYS = ['site_name', 'phone', 'whatsapp', 'email', 'address', 'hours', 'founder_name', 'founder_title', 'founder_quote', 'founder_bio', 'founder_image', 'alert_phone', 'alerts_enabled', 'autoreply_enabled', 'autoreply_text', 'country_code'];
admin.get('/settings', async (req, res) => res.json(await settings()));
admin.put('/settings', async (req, res) => {
  for (const k of SETTING_KEYS) if (k in (req.body || {})) await q('INSERT INTO settings(k,v) VALUES($1,$2) ON CONFLICT(k) DO UPDATE SET v=EXCLUDED.v', [k, String(req.body[k]).slice(0, 4000)]);
  res.json({ ok: true });
});
admin.post('/password', async (req, res) => {
  const { current = '', next = '' } = req.body || {};
  const row = await one('SELECT * FROM admins WHERE id=$1', [req.admin.id]);
  if (!row || !checkPw(String(current), row)) return res.status(400).json({ error: 'Current password is wrong' });
  if (String(next).length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  const { salt, hash } = hashPw(String(next));
  await q('UPDATE admins SET hash=$1,salt=$2 WHERE id=$3', [hash, salt, row.id]);
  res.json({ ok: true });
});

app.use(async (req, res) => res.status(404).type('html').send(await V.notFound()));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Server error' }); });

if (!process.env.VERCEL) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Site: http://localhost:${port}   Admin: http://localhost:${port}/admin/`));
}
export default app;
