const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let SCENES = [], tab = 'dash';
async function api(path, method = 'GET', body) {
  const r = await fetch('/api/admin' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/login') { showLogin(); throw new Error('Signed out'); }
  if (!r.ok) throw new Error(j.error || 'Request failed');
  return j;
}
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2600); };
const fail = e => toast(e.message);
function showLogin() { $('#app').hidden = true; $('#login').hidden = false; }
async function boot() {
  try { const me = await api('/session'); if (!me.ok) return showLogin(); SCENES = me.scenes; $('#login').hidden = true; $('#app').hidden = false; go(tab); } catch { showLogin(); }
}
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); $('#loginErr').textContent = '';
  try { await api('/login', 'POST', f); e.target.reset(); boot(); } catch (err) { $('#loginErr').textContent = err.message; }
});
$('#logout').onclick = async () => { await api('/logout', 'POST', {}).catch(() => {}); showLogin(); };
$('#tabs').onclick = e => { const b = e.target.closest('button'); if (b) go(b.dataset.t); };
function go(t) {
  tab = t; document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  clearInterval(poll); ({ dash, leads, services, locations, whatsapp, settings })[t]().catch(fail); $('#view').focus();
}
let poll;
const view = h => ($('#view').innerHTML = h);
const fmt = d => new Date(d).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

async function dash() {
  const s = await api('/stats'), max = Math.max(1, ...s.byService.map(x => x.c));
  view(`<h1>Dashboard</h1><div class="cards">
    <div class="stat hot"><b>${s.fresh}</b><span>New leads to call</span></div><div class="stat"><b>${s.week}</b><span>Leads this week</span></div>
    <div class="stat"><b>${s.total}</b><span>Total leads</span></div><div class="stat"><b>${s.won}</b><span>Won</span></div></div>
    <div class="panel"><h3>Leads by service</h3><br>${s.byService.length ? `<div class="bars">${s.byService.map(x => `<div><span>${esc(x.name)}</span><i style="width:${x.c / max * 100}%"></i><b>${x.c}</b></div>`).join('')}</div>` : '<p class="muted">No leads yet. Enquiries from the website will appear here.</p>'}</div>`);
}

const STATUS = ['new', 'contacted', 'qualified', 'won', 'lost'];
let LF = { status: '', service: '', q: '' };
async function leads() {
  const [rows, svcs] = await Promise.all([api('/leads?' + new URLSearchParams(LF)), api('/services')]);
  view(`<h1>Leads</h1><div class="bar">
    <label class="grow">Search<input id="fq" value="${esc(LF.q)}" placeholder="Name, phone, email, message"></label>
    <label>Status<select id="fs"><option value="">All</option>${STATUS.map(s => `<option ${LF.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label>Service<select id="fv"><option value="">All</option>${svcs.map(s => `<option ${LF.service === s.title ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}</select></label>
    <a class="btn amber" href="/api/admin/leads.csv" download>Export CSV</a></div>
  ${rows.length ? `<div class="wrapx"><table class="tbl"><thead><tr><th>Received</th><th>Contact</th><th>Service</th><th>Message</th><th>Status</th><th>Notes</th><th></th></tr></thead><tbody>${rows.map(r => `<tr class="${r.status}" data-id="${r.id}">
    <td>${fmt(r.created)}</td><td><b>${esc(r.name)}</b><br><a href="tel:${esc(r.phone)}">${esc(r.phone)}</a>${r.phone ? ` · <a href="https://wa.me/${esc(r.phone.replace(/\D/g, ''))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}${r.email ? `<br><a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : ''}</td>
    <td>${esc(r.service) || '<span class="muted">—</span>'}<br><small class="muted">${esc(r.source)}</small></td><td class="msg">${esc(r.message)}</td>
    <td><select class="st" aria-label="Status for ${esc(r.name)}">${STATUS.map(s => `<option ${r.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>${r.replied ? `<br><small class="muted" title="WhatsApp auto-reply">Auto-reply: ${esc(r.replied)}</small>` : ''}</td>
    <td><input class="nt" aria-label="Notes for ${esc(r.name)}" value="${esc(r.notes)}" placeholder="Add note"></td><td><button class="btn danger del">Delete</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No leads match. Enquiries from the website will appear here.</div>'}`);
  const re = () => { LF = { q: $('#fq').value, status: $('#fs').value, service: $('#fv').value }; leads().catch(fail); };
  $('#fs').onchange = $('#fv').onchange = re; let t; $('#fq').oninput = () => { clearTimeout(t); t = setTimeout(() => { re(); setTimeout(() => { const i = $('#fq'); i.focus(); i.setSelectionRange(99, 99); }, 50); }, 350); };
  $('#view').querySelectorAll('tr[data-id]').forEach(tr => {
    const id = tr.dataset.id;
    tr.querySelector('.st').onchange = e => api('/leads/' + id, 'PATCH', { status: e.target.value }).then(() => { tr.className = e.target.value; toast('Status saved'); }).catch(fail);
    tr.querySelector('.nt').onchange = e => api('/leads/' + id, 'PATCH', { notes: e.target.value }).then(() => toast('Note saved')).catch(fail);
    tr.querySelector('.del').onclick = () => confirm('Delete this lead permanently?') && api('/leads/' + id, 'DELETE').then(() => leads()).catch(fail);
  });
}

const dlg = $('#dlg');
const sceneOpts = v => SCENES.map(s => `<option ${v === s ? 'selected' : ''}>${s}</option>`).join('');
async function services() {
  const rows = await api('/services');
  view(`<h1>Services</h1><div class="bar"><p class="muted grow">Each active service gets its own page, a place in the Services menu and an option in the enquiry forms.</p><button class="btn amber" id="add">+ Add service</button></div>
  <div class="wrapx"><table class="tbl"><thead><tr><th>Order</th><th>Service</th><th>Category</th><th>Page</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td>${r.sort}</td><td><b>${esc(r.title)}</b><br><small class="muted">${esc(r.tagline)}</small></td><td>${esc(r.category)}</td><td><a href="/services/${esc(r.slug)}" target="_blank" rel="noopener">/services/${esc(r.slug)}</a></td><td><span class="pill ${r.active ? 'on' : 'off'}">${r.active ? 'Live' : 'Hidden'}</span></td><td><button class="btn" data-e="${r.id}">Edit</button></td></tr>`).join('')}</tbody></table></div>`);
  $('#add').onclick = () => svcForm({ active: 1, scene: 'living', category: 'Stays', sort: rows.length + 1 });
  $('#view').querySelectorAll('[data-e]').forEach(b => b.onclick = () => svcForm(rows.find(r => r.id == b.dataset.e)));
}
function svcForm(s) {
  const isNew = !s.id;
  dlg.innerHTML = `<form class="dform" method="dialog"><h2>${isNew ? 'Add service' : 'Edit ' + esc(s.title)}</h2>
  <div class="r2"><label>Title<input name="title" required maxlength="80" value="${esc(s.title)}"></label><label>Category <small class="muted">(groups the menu)</small><input name="category" list="cats" value="${esc(s.category)}"><datalist id="cats"><option>Stays</option><option>Property</option></datalist></label></div>
  <label>Tagline<input name="tagline" maxlength="140" value="${esc(s.tagline)}"></label>
  <label>Short summary (shown on cards)<textarea name="summary" rows="2" maxlength="300">${esc(s.summary)}</textarea></label>
  <label>Full description<textarea name="description" rows="5">${esc(s.description)}</textarea></label>
  <label>What is included <small class="muted">(one per line)</small><textarea name="features" rows="5">${esc(s.features)}</textarea></label>
  <div class="r2"><label>Photo<select name="scene">${sceneOpts(s.scene)}</select></label><label>Own photo URL <small class="muted">(optional, replaces the photo)</small><input name="image" placeholder="https://… or /uploads/…" value="${esc(s.image)}"></label></div>
  <div class="r2"><label>Menu order<input name="sort" type="number" value="${s.sort ?? 0}"></label><label class="chk"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Live on website</label></div>
  <div class="act">${isNew ? '' : '<button type="button" class="btn danger" id="rm">Delete</button>'}<button type="button" class="btn" id="cx">Cancel</button><button class="btn primary" id="sv" value="x">Save</button></div></form>`;
  dlg.showModal();
  const f = dlg.querySelector('form');
  $('#cx').onclick = () => dlg.close();
  f.onsubmit = async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f)); d.active = f.active.checked;
    try { await api('/services' + (isNew ? '' : '/' + s.id), isNew ? 'POST' : 'PUT', d); dlg.close(); toast('Service saved'); services(); } catch (err) { fail(err); }
  };
  if (!isNew) $('#rm').onclick = async () => { if (confirm(`Delete "${s.title}" and its page permanently?`)) { await api('/services/' + s.id, 'DELETE').catch(fail); dlg.close(); services(); } };
}

async function locations() {
  const rows = await api('/locations');
  view(`<h1>Locations</h1><div class="bar"><p class="muted grow">Shown on the Locations page. Entries marked Sample are placeholders: edit one to replace it.</p><button class="btn amber" id="add">+ Add location</button></div>
  <div class="wrapx"><table class="tbl"><thead><tr><th>Name</th><th>City / area</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(r.name)}</b> ${r.sample ? '<span class="pill">Sample</span>' : ''}</td><td>${esc(r.city)}</td><td><span class="pill ${r.active ? 'on' : 'off'}">${r.active ? 'Live' : 'Hidden'}</span></td><td><button class="btn" data-e="${r.id}">Edit</button></td></tr>`).join('')}</tbody></table></div>`);
  $('#add').onclick = () => locForm({ active: 1, scene: 'pool', sort: rows.length + 1 });
  $('#view').querySelectorAll('[data-e]').forEach(b => b.onclick = () => locForm(rows.find(r => r.id == b.dataset.e)));
}
function locForm(l) {
  const isNew = !l.id;
  dlg.innerHTML = `<form class="dform"><h2>${isNew ? 'Add location' : 'Edit location'}</h2>
  <div class="r2"><label>Name<input name="name" required value="${esc(l.name)}"></label><label>City / area<input name="city" value="${esc(l.city)}"></label></div>
  <label>Description<textarea name="blurb" rows="3">${esc(l.blurb)}</textarea></label>
  <div class="r2"><label>Photo<select name="scene">${sceneOpts(l.scene)}</select></label><label>Order<input name="sort" type="number" value="${l.sort ?? 0}"></label></div>
  <label class="chk"><input type="checkbox" name="active" ${l.active ? 'checked' : ''}> Live on website</label>
  <div class="act">${isNew ? '' : '<button type="button" class="btn danger" id="rm">Delete</button>'}<button type="button" class="btn" id="cx">Cancel</button><button class="btn primary">Save</button></div></form>`;
  dlg.showModal(); const f = dlg.querySelector('form'); $('#cx').onclick = () => dlg.close();
  f.onsubmit = async e => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); d.active = f.active.checked;
    try { await api('/locations' + (isNew ? '' : '/' + l.id), isNew ? 'POST' : 'PUT', d); dlg.close(); toast('Location saved'); locations(); } catch (err) { fail(err); } };
  if (!isNew) $('#rm').onclick = async () => { if (confirm('Delete this location?')) { await api('/locations/' + l.id, 'DELETE').catch(fail); dlg.close(); locations(); } };
}

async function settings() {
  const s = await api('/settings'), f = (k, label, extra = '') => `<label>${label}<input name="${k}" value="${esc(s[k])}" ${extra}></label>`;
  view(`<h1>Settings</h1><div class="panel"><h3>Company &amp; contact</h3><br><form class="form" id="sf">
    ${f('site_name', 'Company name')}<div class="r2">${f('phone', 'Phone', 'type="tel"')}${f('whatsapp', 'WhatsApp number (with country code)')}</div>${f('email', 'Email', 'type="email"')}${f('address', 'Office address')}${f('hours', 'Opening hours')}
    <h3>Founder page</h3>${f('founder_name', 'Founder name')}${f('founder_title', 'Title')}${f('founder_image', 'Photo URL (optional)')}
    <label>Quote<input name="founder_quote" value="${esc(s.founder_quote)}"></label><label>Biography<textarea name="founder_bio" rows="6">${esc(s.founder_bio)}</textarea></label>
    <button class="btn primary" style="justify-self:start">Save settings</button></form></div>
  <div class="panel"><h3>Change password</h3><br><form class="form" id="pf"><label>Current password<input name="current" type="password" autocomplete="current-password" required></label><label>New password (8+ characters)<input name="next" type="password" autocomplete="new-password" minlength="8" required></label><button class="btn amber" style="justify-self:start">Change password</button></form></div>`);
  $('#sf').onsubmit = async e => { e.preventDefault(); try { await api('/settings', 'PUT', Object.fromEntries(new FormData(e.target))); toast('Settings saved'); } catch (err) { fail(err); } };
  $('#pf').onsubmit = async e => { e.preventDefault(); try { await api('/password', 'POST', Object.fromEntries(new FormData(e.target))); e.target.reset(); toast('Password changed'); } catch (err) { fail(err); } };
}

const WA_TEXT = { offline: 'Gateway not running', none: 'Not linked', starting: 'Starting…', qr: 'Waiting for QR scan', connected: 'Connected', closed: 'Disconnected' };
async function whatsapp() {
  clearInterval(poll);
  const [w, s] = await Promise.all([api('/wa'), api('/settings')]);
  const on = w.state === 'connected';
  view(`<h1>WhatsApp alerts</h1>
  <div class="panel"><h3>1. Link the sending phone</h3><p class="muted">Messages are sent from a phone linked like WhatsApp Web. Use the business number, not a personal one.</p><br>
    <p>Status: <span class="pill ${on ? 'on' : 'off'}">${WA_TEXT[w.state] || esc(w.state)}</span>${on ? ` &nbsp;<b>${esc(w.name || '')}</b> ${esc(w.phone || '')}` : ''}</p>
    ${w.error ? `<p class="err" style="margin-top:10px">${esc(w.error)}</p>` : ''}
    ${w.state === 'qr' && w.qr ? `<p style="margin:14px 0 6px">On the phone: WhatsApp → Linked devices → Link a device, then scan:</p><img src="${esc(w.qr)}" width="240" height="240" alt="WhatsApp link QR code" style="border:1px solid var(--line);border-radius:12px">` : ''}
    <div class="bar" style="margin:16px 0 0">${on ? '<button class="btn danger" id="wlo">Unlink phone</button>' : w.reachable ? '<button class="btn amber" id="wst">Show QR code</button>' : ''}</div></div>
  <div class="panel"><h3>2. Who gets the alerts</h3><br><form class="form" id="af">
    <label>Alert number (with country code, digits only)<input name="alert_phone" inputmode="tel" value="${esc(s.alert_phone || '')}" placeholder="e.g. 919876543210"></label>
    <label class="chk"><input type="checkbox" name="alerts_enabled" ${s.alerts_enabled === '1' ? 'checked' : ''}> Send a WhatsApp message for every new website enquiry</label>
    <div class="bar" style="margin:0"><button class="btn primary">Save</button><button type="button" class="btn" id="wt" ${on ? '' : 'disabled'}>Send test alert</button></div></form>
    <p class="muted" style="margin-top:12px">Alerts are one short message per enquiry, capped at 100 a day. The gateway also keeps promotions slowed and capped at 150 a day.</p></div>
  <div class="panel"><h3>3. Auto-reply to customers</h3><p class="muted">Sends the customer a WhatsApp message right after they submit the form (a few seconds later, so it feels natural).</p><br><form class="form" id="arf">
    <label class="chk"><input type="checkbox" name="autoreply_enabled" ${s.autoreply_enabled === '1' ? 'checked' : ''}> Reply automatically to new enquiries</label>
    <label>Default country code (added when a customer types a 10-digit number)<input name="country_code" inputmode="numeric" maxlength="3" value="${esc(s.country_code || '91')}" style="max-width:120px"></label>
    <label>Message <small class="muted">({name} = customer's first name, {service} = service they chose)</small><textarea name="autoreply_text" rows="5" maxlength="900">${esc(s.autoreply_text || '')}</textarea></label>
    <div class="bar" style="margin:0"><button class="btn primary">Save auto-reply</button><button type="button" class="btn" id="art" ${on ? '' : 'disabled'}>Send me a preview</button></div></form>
    <p class="muted" style="margin-top:12px">Safeguards: one reply per phone number per day, 100 a day in total, and none if the number looks invalid. Replies stop automatically if the gateway is off.</p></div>`);
  const go2 = () => whatsapp().catch(fail);
  $('#arf').onsubmit = async e => { e.preventDefault(); const f = e.target;
    try { await api('/settings', 'PUT', { autoreply_enabled: f.autoreply_enabled.checked ? '1' : '0', country_code: f.country_code.value.replace(/\D/g, '') || '91', autoreply_text: f.autoreply_text.value }); toast('Auto-reply saved'); } catch (err) { fail(err); } };
  $('#art').onclick = async () => { try { await api('/wa/test-reply', 'POST', {}); toast('Preview sent to your alert number'); } catch (err) { fail(err); } };
  $('#wst')?.addEventListener('click', async () => { try { await api('/wa/start', 'POST', {}); } catch (e) { return fail(e); } go2(); });
  $('#wlo')?.addEventListener('click', async () => { if (confirm('Unlink this phone? Alerts stop until you link again.')) { await api('/wa/logout', 'POST', {}).catch(fail); go2(); } });
  $('#af').onsubmit = async e => { e.preventDefault(); const f = e.target;
    try { await api('/settings', 'PUT', { alert_phone: f.alert_phone.value.replace(/\D/g, ''), alerts_enabled: f.alerts_enabled.checked ? '1' : '0' }); toast('Saved'); go2(); } catch (err) { fail(err); } };
  $('#wt').onclick = async () => { try { await api('/wa/test', 'POST', {}); toast('Test alert sent'); } catch (err) { fail(err); } };
  if (w.state === 'qr' || w.state === 'starting') poll = setInterval(() => { if (tab === 'whatsapp' && !document.activeElement?.closest('#af')) go2(); }, 3000);
}
boot();
