// Real, freely licensed photographs (Wikimedia Commons). Authors and licences are listed on the /credits page.
import { readFileSync } from 'node:fs';

export const SCENES = ['poolside', 'living', 'bedroom', 'room', 'pool', 'resort', 'dining', 'kitchen', 'apartment', 'hostel', 'lobby', 'lounge', 'building'];
export const LABELS = {
  poolside: 'Poolside', living: 'Living room', bedroom: 'Luxury suite', room: 'Bedroom', pool: 'Resort pool', resort: 'Pool & garden',
  dining: 'Dining room', kitchen: 'Kitchen', apartment: 'Apartment', hostel: 'Hostel dorm', lobby: 'Lobby', lounge: 'Lounge', building: 'Apartment building',
};
export const src = key => `/img/${SCENES.includes(key) ? key : 'living'}.jpg`;
export const photo = (key, alt, cls = '', eager = false) =>
  `<img class="scene ${cls}" src="${src(key)}" alt="${String(alt).replace(/"/g, '&quot;')}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;

export const credits = () => {
  try { return JSON.parse(readFileSync(new URL('./public/img/credits.json', import.meta.url), 'utf8')); } catch { return []; }
};
