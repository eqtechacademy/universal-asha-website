import { q, settings } from './db.js';
import { photo, credits, LABELS } from './photos.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const para = s => String(s ?? '').split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
const safeUrl = u => (/^(https?:\/\/|\/)/i.test(u || '') ? u : '');
const art = (x, cls = '', eager = false) => safeUrl(x.image) ? `<img class="scene ${cls}" src="${esc(safeUrl(x.image))}" alt="${esc(x.title || x.name)}" ${eager ? '' : 'loading="lazy"'}>` : photo(x.scene, x.title || x.name, cls, eager);
const scene = (k, cls = '', eager = false) => photo(k, LABELS[k] || 'Interior', cls, eager);
const services = () => q('SELECT * FROM services WHERE active=1 ORDER BY sort,id');
const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);

const MARK = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="mark" viewBox="0 0 120 120"><path d="M13 52 L60 15 L107 52" fill="none" stroke="#E39B2D" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><path d="M35 60 V74 a25 25 0 0 0 50 0 V60" fill="none" stroke="var(--u,#fff)" stroke-width="9" stroke-linecap="round"/><path d="M52 88 V76 a8 8 0 0 1 16 0 V88 Z" fill="#E39B2D"/></symbol></svg>`;

const leadForm = (list, service = '', source = '') => `
<form class="lead-form" data-lead novalidate>
  <input type="hidden" name="source" value="${esc(source)}">
  <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
  <div class="row2">
    <label>Your name<input name="name" autocomplete="name" required maxlength="80"></label>
    <label>Phone / WhatsApp<input name="phone" type="tel" autocomplete="tel" required maxlength="20" inputmode="tel"></label>
  </div>
  <div class="row2">
    <label>Email <small>(optional)</small><input name="email" type="email" autocomplete="email" maxlength="120"></label>
    <label>Service you need<select name="service">
      <option value="">Not sure yet</option>
      ${list.map(s => `<option value="${esc(s.title)}"${s.title === service ? ' selected' : ''}>${esc(s.title)}</option>`).join('')}
    </select></label>
  </div>
  <label>Tell us what you are looking for<textarea name="message" rows="4" maxlength="1500" placeholder="Dates, number of guests, area, budget…"></textarea></label>
  <button class="btn btn-amber" type="submit">Send enquiry</button>
  <p class="consent">By sending this you agree that we may contact you by phone and WhatsApp about your enquiry.</p>
  <p class="form-msg" role="status" aria-live="polite"></p>
</form>`;

export async function layout({ title, desc, path = '/', body, hero = false }) {
  const [st, list] = await Promise.all([settings(), services()]);
  const cats = [...new Set(list.map(s => s.category))];
  const link = (href, label) => `<a href="${href}"${path === href ? ' aria-current="page"' : ''}>${label}</a>`;
  const sub = cats.map(c => `<div class="sub-col"><h4>${esc(c)}</h4>${list.filter(s => s.category === c).map(s => `<a href="/services/${esc(s.slug)}">${esc(s.title)}</a>`).join('')}</div>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(st.site_name)}</title><meta name="description" content="${esc(desc || '')}"><meta name="theme-color" content="#12264A">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&family=Outfit:wght@500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/styles.css"></head><body class="${hero ? 'has-hero' : ''}">${MARK}
<a class="skip" href="#main">Skip to content</a>
<header class="nav" id="nav"><div class="wrap nav-in">
  <a class="brand" href="/" aria-label="${esc(st.site_name)}, home"><svg class="brand-mark" viewBox="0 0 120 120" aria-hidden="true"><use href="#mark"/></svg><span class="brand-text"><b>UNIVERSAL</b><small>TRADING CO LLP</small></span></a>
  <nav class="links" id="menu" aria-label="Main">
    ${link('/', 'Home')}${link('/about', 'About us')}
    <div class="has-sub"><a href="/services"${path.startsWith('/services') ? ' aria-current="page"' : ''}>Services</a><button class="sub-btn" aria-label="Show services menu" aria-expanded="false"><svg viewBox="0 0 12 12" width="12" height="12"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>
      <div class="submenu">${sub}<a class="all" href="/services">All services →</a></div></div>
    ${link('/locations', 'Locations')}${link('/founder', 'Founder')}${link('/contact', 'Contact us')}
    <a href="/contact" class="btn btn-amber btn-sm">Enquire now</a>
  </nav>
  <button class="burger" id="burger" aria-label="Open menu" aria-expanded="false" aria-controls="menu"><span></span><span></span></button>
</div></header>
<main id="main">${body}</main>
<footer class="foot"><div class="wrap foot-in">
  <div><a class="brand" href="/"><svg class="brand-mark" viewBox="0 0 120 120" aria-hidden="true"><use href="#mark"/></svg><span class="brand-text"><b>UNIVERSAL</b><small>TRADING CO LLP</small></span></a>
  <p>Stays, apartments, rentals and property care, under one roof.</p></div>
  <div><h4>Services</h4>${list.map(s => `<a href="/services/${esc(s.slug)}">${esc(s.title)}</a>`).join('')}</div>
  <div><h4>Company</h4><a href="/about">About us</a><a href="/founder">Founder</a><a href="/locations">Locations</a><a href="/contact">Contact us</a><a href="/credits">Photo credits</a></div>
  <div><h4>Reach us</h4>${st.phone ? `<a href="tel:${esc(st.phone)}">${esc(st.phone)}</a>` : ''}${st.email ? `<a href="mailto:${esc(st.email)}">${esc(st.email)}</a>` : ''}${st.address ? `<span>${esc(st.address)}</span>` : ''}${!st.phone && !st.email && !st.address ? '<a href="/contact">Send an enquiry</a>' : ''}</div>
</div><div class="wrap copy">© ${new Date().getFullYear()} ${esc(st.site_name)}. All rights reserved.</div></footer>
<script src="/main.js"></script></body></html>`;
}

const head = (kicker, h, p, img = 'lobby') => `<section class="page-head"><div class="ph-art">${scene(img, '', true)}</div><div class="ph-shade"></div><div class="wrap"><p class="kicker">${esc(kicker)}</p><h1>${h}</h1>${p ? `<p class="lead">${esc(p)}</p>` : ''}</div></section>`;

const card = s => `<a class="svc-card" href="/services/${esc(s.slug)}"><div class="svc-art">${art(s)}</div><div class="svc-body"><span class="tag">${esc(s.category)}</span><h3>${esc(s.title)}</h3><p>${esc(s.summary)}</p><span class="more">Explore →</span></div></a>`;

export async function home() {
  const list = await services();
  const slides = ['poolside', 'living', 'bedroom', 'pool'];
  return layout({
    title: 'Stays, Rentals & Property Care', desc: 'Service apartments, daily rentals, hostels, leasing and property management.', path: '/', hero: true,
    body: `
<section class="hero" id="top">
  <div class="slides" aria-hidden="true">${slides.map((k, i) => `<div class="slide${i ? '' : ' on'}">${scene(k, '', i === 0)}</div>`).join('')}</div>
  <div class="hero-shade"></div>
  <div class="wrap hero-copy">
    <p class="eyebrow">Stays <i></i> Apartments <i></i> Property care</p>
    <h1>Step into a space that<br><span class="amber">feels like home.</span></h1>
    <p class="lead">Beautifully furnished apartments, service stays and rentals, looked after from the first enquiry to the last goodbye.</p>
    <div class="cta"><a href="/services" class="btn btn-amber">Explore services</a><a href="/contact" class="btn btn-ghost">Plan my stay</a></div>
  </div>
  <div class="dots" aria-hidden="true">${slides.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>
</section>
<section class="stats"><div class="wrap">
  <div><b>${list.length}</b><span>Services under one roof</span></div><div><b>24×7</b><span>Host on call</span></div><div><b>1</b><span>Point of contact</span></div><div><b>0</b><span>Hidden charges</span></div>
</div></section>
<section class="sec"><div class="wrap">
  <header class="sec-head reveal"><p class="kicker">What we do</p><h2>Everything for your stay, rent or property.</h2></header>
  <div class="svc-grid">${list.map(card).join('')}</div>
</div></section>
<section class="sec sand"><div class="wrap split">
  <div class="split-art reveal">${scene('lounge')}</div>
  <div class="reveal"><p class="kicker">Why Universal</p><h2>Calm, honest and personal.</h2>
    <ul class="ticks"><li>Every property inspected before it is listed</li><li>Clear prices, with no surprise add-ons</li><li>A real person on WhatsApp, not a call-centre queue</li><li>Cleaning, linen and upkeep handled for you</li></ul>
    <a class="btn btn-navy" href="/about">More about us</a></div>
</div></section>
<section class="cta-band"><div class="wrap"><h2>Tell us what you need. We will do the rest.</h2><a class="btn btn-amber" href="/contact">Send an enquiry</a></div></section>`,
  });
}

export async function about() {
  return layout({
    title: 'About us', desc: 'About Universal Trading Co LLP.', path: '/about',
    body: `${head('About us', 'A home away from home, <span class="amber">managed with care.</span>', 'Universal Trading Co LLP brings stays, rentals and property management together.', 'lounge')}
<section class="sec"><div class="wrap split">
  <div class="reveal"><h2>Who we are</h2><p>We are a property and hospitality company. Guests come to us for apartments, lodging and hostels. Owners come to us to rent, lease or manage their property without the daily effort.</p><p>Everything we offer follows one idea: you should always know what you are getting, who to call, and what it costs.</p></div>
  <div class="split-art reveal">${scene('bedroom')}</div>
</div></section>
<section class="sec sand"><div class="wrap"><header class="sec-head"><p class="kicker">Our promise</p><h2>Three things we never compromise on.</h2></header>
  <div class="grid3">
    <article class="card reveal"><h3>Clean &amp; ready</h3><p>Every stay is cleaned, inspected and ready before you walk in.</p></article>
    <article class="card reveal d1"><h3>Honest pricing</h3><p>The price you are quoted is the price you pay.</p></article>
    <article class="card reveal d2"><h3>Always reachable</h3><p>A host on call, by phone or WhatsApp, whenever you need us.</p></article>
  </div></div></section>
<section class="cta-band"><div class="wrap"><h2>Meet the person behind the company.</h2><a class="btn btn-amber" href="/founder">Our founder</a></div></section>`,
  });
}

export async function servicesIndex() {
  const list = await services(), cats = [...new Set(list.map(s => s.category))];
  return layout({
    title: 'Services', desc: 'All services from Universal Trading Co LLP.', path: '/services',
    body: `${head('Our services', 'Choose the service <span class="amber">that fits you.</span>', 'Each service has its own page with details and a quick enquiry form.', 'resort')}
${cats.map(c => `<section class="sec ${cats.indexOf(c) % 2 ? 'sand' : ''}"><div class="wrap"><header class="sec-head"><p class="kicker">${esc(c)}</p></header><div class="svc-grid">${list.filter(s => s.category === c).map(card).join('')}</div></div></section>`).join('')}`,
  });
}

export async function servicePage(s) {
  const list = await services(), others = list.filter(x => x.id !== s.id);
  return layout({
    title: s.title, desc: s.summary, path: '/services/' + s.slug,
    body: `<section class="svc-hero"><div class="svc-hero-art">${art(s, '', true)}</div><div class="hero-shade"></div>
  <div class="wrap"><nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/services">Services</a> / ${esc(s.title)}</nav>
  <p class="eyebrow">${esc(s.category)}</p><h1>${esc(s.title)}</h1><p class="lead">${esc(s.tagline)}</p>
  <a href="#enquire" class="btn btn-amber">Enquire about ${esc(s.title)}</a></div></section>
<section class="sec"><div class="wrap detail">
  <div><h2>About this service</h2>${para(s.description)}
    <h3 class="mt">What is included</h3><ul class="feat">${lines(s.features).map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>
  <aside class="enquire" id="enquire"><h3>Enquire about ${esc(s.title)}</h3><p>We reply the same day.</p>${leadForm(list, s.title, '/services/' + s.slug)}</aside>
</div></section>
<section class="sec sand"><div class="wrap"><header class="sec-head"><p class="kicker">More services</p><h2>You may also like</h2></header><div class="svc-grid">${others.slice(0, 3).map(card).join('')}</div></div></section>`,
  });
}

export async function founder() {
  const st = await settings();
  const photo = safeUrl(st.founder_image) ? `<img class="scene" src="${esc(safeUrl(st.founder_image))}" alt="${esc(st.founder_name)}">` : `<div class="initial" aria-hidden="true">${esc((st.founder_name || 'F').trim()[0] || 'F')}</div>`;
  return layout({
    title: 'Founder', desc: `Meet ${st.founder_name}, ${st.founder_title}.`, path: '/founder',
    body: `${head('Founder', 'The vision behind <span class="amber">Universal.</span>', '', 'poolside')}
<section class="sec"><div class="wrap founder">
  <div class="portrait reveal">${photo}</div>
  <div class="reveal"><h2>${esc(st.founder_name)}</h2><p class="role">${esc(st.founder_title)}</p>
    <blockquote>“${esc(st.founder_quote)}”</blockquote>${para(st.founder_bio)}<a class="btn btn-navy" href="/contact">Get in touch</a></div>
</div></section>`,
  });
}

export async function locations() {
  const rows = await q('SELECT * FROM locations WHERE active=1 ORDER BY sort,id');
  return layout({
    title: 'Locations', desc: 'Where we operate.', path: '/locations',
    body: `${head('Locations', 'Find us <span class="amber">where you need us.</span>', 'Tell us the area you prefer and we will match you to a property.', 'building')}
<section class="sec"><div class="wrap"><div class="svc-grid">${rows.map(l => `<article class="svc-card static"><div class="svc-art">${art(l)}</div><div class="svc-body">${l.sample ? '<span class="tag">Sample</span>' : ''}<h3>${esc(l.name)}</h3><p class="city">${esc(l.city)}</p><p>${esc(l.blurb)}</p></div></article>`).join('')}</div>
<p class="note">Don’t see your area? <a href="/contact">Ask us</a>, we are growing.</p></div></section>`,
  });
}

export async function contact() {
  const [st, list] = await Promise.all([settings(), services()]);
  const row = (k, v, href) => v ? `<div><dt>${k}</dt><dd>${href ? `<a href="${esc(href)}">${esc(v)}</a>` : esc(v)}</dd></div>` : '';
  const map = st.address ? `<iframe class="map" title="Map" loading="lazy" src="https://www.google.com/maps?q=${encodeURIComponent(st.address)}&output=embed"></iframe>` : '';
  return layout({
    title: 'Contact us', desc: 'Contact Universal Trading Co LLP.', path: '/contact',
    body: `${head('Contact us', 'Let’s find <span class="amber">your place.</span>', 'Send an enquiry and we will reply the same day.', 'dining')}
<section class="sec"><div class="wrap contact">
  <div><h2>Send an enquiry</h2>${leadForm(list, '', '/contact')}</div>
  <div><h2>Get in touch</h2><dl class="info">${row('Phone', st.phone, st.phone && 'tel:' + st.phone)}${row('WhatsApp', st.whatsapp, st.whatsapp && 'https://wa.me/' + st.whatsapp.replace(/\D/g, ''))}${row('Email', st.email, st.email && 'mailto:' + st.email)}${row('Office', st.address)}${row('Hours', st.hours)}</dl>
  ${!st.phone && !st.email && !st.address ? '<p class="note">Contact details are added from Admin → Settings. The form on this page works right away.</p>' : ''}${map}</div>
</div></section>`,
  });
}

export const notFound = () => layout({ title: 'Page not found', path: '', body: `${head('404', 'That page <span class="amber">isn’t here.</span>')}<section class="sec"><div class="wrap"><a class="btn btn-navy" href="/">Back home</a></div></section>` });

export async function creditsPage() {
  const rows = credits();
  return layout({
    title: 'Photo credits', desc: 'Photographers and licences for the images on this website.', path: '/credits',
    body: `${head('Photo credits', 'Photographs <span class="amber">used on this site.</span>', 'All photos are freely licensed from Wikimedia Commons. Thank you to the photographers.', 'resort')}
<section class="sec"><div class="wrap"><ul class="credits">${rows.map(r => `<li><img src="/img/${esc(r.key)}.jpg" alt="" loading="lazy" width="120" height="80"><div><b>${esc(r.title)}</b><br>by ${esc(r.author)} · <a href="${esc(r.licenseUrl)}" rel="noopener">${esc(r.license)}</a> · <a href="${esc(r.source)}" rel="noopener">Source</a></div></li>`).join('')}</ul></div></section>`,
  });
}
