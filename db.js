// Postgres (Neon) data layer. Works the same locally and on Vercel: set DATABASE_URL.
import pg from 'pg';
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in .env (a Neon / Postgres connection string).');
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000 });
export const q = async (sql, params = []) => (await pool.query(sql, params)).rows;
export const one = async (sql, params = []) => (await q(sql, params))[0];

export const hashPw = (pw, salt = randomBytes(16).toString('hex')) => ({ salt, hash: scryptSync(pw, salt, 64).toString('hex') });
export const checkPw = (pw, row) => {
  const a = Buffer.from(scryptSync(pw, row.salt, 64).toString('hex')), b = Buffer.from(row.hash);
  return a.length === b.length && timingSafeEqual(a, b);
};

export const settings = async () => Object.fromEntries((await q('SELECT k,v FROM settings')).map(r => [r.k, r.v]));
export const setSetting = (k, v) => q('INSERT INTO settings(k,v) VALUES($1,$2) ON CONFLICT(k) DO UPDATE SET v=EXCLUDED.v', [k, v]);

// Rate limiting that survives serverless (every request may hit a different instance).
export async function limited(key, max, seconds) {
  await q("DELETE FROM rate WHERE ts < now() - interval '1 day'");
  await q('INSERT INTO rate(k) VALUES($1)', [key]);
  const r = await one('SELECT COUNT(*)::int c FROM rate WHERE k=$1 AND ts > now() - ($2 || \' seconds\')::interval', [key, String(seconds)]);
  return r.c > max;
}

const DEFAULTS = {
  site_name: 'Universal Trading Co LLP',
  phone: '', whatsapp: '', email: '', address: '', hours: 'Mon – Sat, 9:30 am – 6:30 pm',
  founder_name: 'Our Founder', founder_title: 'Founder & Managing Partner',
  founder_quote: 'A home is not a place you reach. It is a feeling we make ready for you.',
  founder_bio: 'Universal Trading Co LLP was started with one belief: finding a place to stay, rent or lease should feel calm, honest and personal. From a single apartment stay to a full property portfolio, we look after every detail so guests and owners can simply enjoy the space.\n\nEdit this biography, name and photo link from Admin → Settings.',
  founder_image: '',
  alerts_enabled: '0', alert_phone: '', country_code: '91', autoreply_enabled: '0',
  autoreply_text: 'Hi {name}, thank you for contacting Universal Trading Co LLP about {service}. We have received your enquiry and a member of our team will call or message you shortly.\n\n— Team Universal',
};

const SERVICES = [
  ['service-apartments', 'Service Apartments', 'Stays', 'Furnished, serviced, ready to move in', 'Furnished apartments with housekeeping for short and extended stays.', 'Hotel-style convenience with the space and privacy of a home. Our service apartments come fully furnished with Wi-Fi, kitchenette, regular cleaning and linen change, for business trips, relocations and medical stays of a week or many months.', 'Furnished 1, 2 & 3 BHK\nHigh-speed Wi-Fi\nHousekeeping & linen change\nKitchenette & laundry\nFlexible week / month terms\nSingle monthly invoice', 'living', 2],
  ['daily-rental-apartments', 'Daily Rental Apartments', 'Stays', 'Book by the night', 'Clean, comfortable apartments for a night, a weekend or a week.', 'When you only need a good place for a night or two. Self check-in apartments in well-connected neighbourhoods, priced by the day with no long commitments.', 'Self check-in\nPay per night\nCentral locations\nAir-conditioned rooms\nClean linen every stay\nInstant WhatsApp support', 'apartment', 3],
  ['lodging', 'Lodging', 'Stays', 'Simple, safe rooms', 'Comfortable private rooms with the essentials done right.', 'Straightforward lodging for travellers who want a clean bed, hot water and a safe building without paying for extras. Single, double and family rooms with 24-hour reception.', 'Single / double / family rooms\nHot water & AC options\n24-hour reception\nCCTV-secured premises\nTransparent daily rates', 'bedroom', 4],
  ['hostels-pg', 'Hostels & PG', 'Stays', 'Monthly stays for students & professionals', 'Safe, well-managed shared stays with meals and Wi-Fi.', 'Paying-guest and hostel accommodation for students and working professionals: furnished shared or single rooms, home-style meals, laundry and strict safety. Monthly plans, clear house rules and a manager on site.', 'Single, double & dorm beds\nHome-style meals\nWi-Fi & laundry\nSecurity & CCTV\nMonthly plans, no hidden fees', 'hostel', 5],
  ['renting-leasing', 'Renting & Leasing', 'Property', 'Residential & commercial spaces', 'Residential and commercial spaces on flexible rental and lease terms.', 'Looking for a flat, shop or office on rent or lease? We shortlist verified properties to your budget and location, handle viewings, negotiate terms and prepare clear agreements so you can move in with confidence.', 'Verified properties\nBudget-matched shortlist\nSite visits arranged\nRental / lease agreements\nMove-in support', 'building', 6],
  ['property-management', 'Property Management', 'Property', 'Owners relax, we run it', 'End-to-end care for your property: tenants, upkeep and income.', 'Own an apartment or building and want it earning without the daily effort? We market it, screen guests and tenants, collect rent, arrange maintenance and send you transparent monthly statements.', 'Guest & tenant sourcing\nRent collection & reporting\nMaintenance & repairs\nHousekeeping & inspections\nLegal paperwork support\nMonthly owner statements', 'lobby', 7],
];
const LOCATIONS = [
  ['City Centre', 'Sample location', 'Apartments and service stays close to business districts, hospitals and transport.', 'building', 1],
  ['Coastal & Lakeside', 'Sample location', 'Resort-style stays with pools and gardens for holidays and celebrations.', 'pool', 2],
  ['Student & Tech Hubs', 'Sample location', 'Hostels, PG and monthly rooms near colleges and tech parks.', 'hostel', 3],
];

async function init() {
  await q(`
CREATE TABLE IF NOT EXISTS admins(id SERIAL PRIMARY KEY, username TEXT UNIQUE, hash TEXT, salt TEXT);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS rate(k TEXT, ts TIMESTAMPTZ DEFAULT now());
CREATE INDEX IF NOT EXISTS rate_k ON rate(k, ts);
CREATE TABLE IF NOT EXISTS services(
  id SERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, category TEXT DEFAULT 'Stays',
  tagline TEXT DEFAULT '', summary TEXT DEFAULT '', description TEXT DEFAULT '', features TEXT DEFAULT '',
  scene TEXT DEFAULT 'living', image TEXT DEFAULT '', active INT DEFAULT 1, sort INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS locations(
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, city TEXT DEFAULT '', blurb TEXT DEFAULT '',
  scene TEXT DEFAULT 'pool', sample INT DEFAULT 0, active INT DEFAULT 1, sort INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS leads(
  id SERIAL PRIMARY KEY, created TIMESTAMPTZ DEFAULT now(), name TEXT, phone TEXT, email TEXT,
  service TEXT, message TEXT, source TEXT, status TEXT DEFAULT 'new', notes TEXT DEFAULT '', replied TEXT DEFAULT '');`);
  for (const [k, v] of Object.entries(DEFAULTS)) await q('INSERT INTO settings(k,v) VALUES($1,$2) ON CONFLICT DO NOTHING', [k, v]);
  if (!(await one('SELECT COUNT(*)::int c FROM services')).c)
    for (const s of SERVICES) await q('INSERT INTO services(slug,title,category,tagline,summary,description,features,scene,sort) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', s);
  if (!(await one('SELECT COUNT(*)::int c FROM locations')).c)
    for (const l of LOCATIONS) await q('INSERT INTO locations(name,city,blurb,scene,sample,sort) VALUES($1,$2,$3,$4,1,$5)', l);
  if (!(await one('SELECT COUNT(*)::int c FROM admins')).c) {
    const user = process.env.ADMIN_USER || 'admin';
    const pw = process.env.ADMIN_PASS || randomBytes(6).toString('base64url');
    const { salt, hash } = hashPw(pw);
    await q('INSERT INTO admins(username,hash,salt) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [user, hash, salt]);
    console.log(`\n  First admin created. Username: ${user}${process.env.ADMIN_PASS ? '' : `   Password: ${pw}`}\n  Change it in Admin → Settings right away.\n`);
  }
}
let started;
export const ready = () => (started ??= init().catch(e => { started = undefined; throw e; }));
