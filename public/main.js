const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nav = $('#nav'), burger = $('#burger'), menu = $('#menu');
const onScroll = () => nav.classList.toggle('solid', scrollY > 30);
onScroll(); addEventListener('scroll', onScroll, { passive: true });
burger.addEventListener('click', () => {
  const o = menu.classList.toggle('open'); burger.setAttribute('aria-expanded', o);
  burger.setAttribute('aria-label', o ? 'Close menu' : 'Open menu');
});
$$('.sub-btn').forEach(b => b.addEventListener('click', () => {
  const h = b.closest('.has-sub'); const o = h.classList.toggle('open'); b.setAttribute('aria-expanded', o);
}));
document.addEventListener('keydown', e => { if (e.key === 'Escape') { $$('.has-sub.open').forEach(h => h.classList.remove('open')); menu.classList.remove('open'); burger.setAttribute('aria-expanded', false); } });
// hero slideshow
const slides = $$('.slide'), dots = $$('.dots i');
if (slides.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let i = 0;
  setInterval(() => {
    slides[i].classList.remove('on'); dots[i]?.classList.remove('on');
    i = (i + 1) % slides.length; slides[i].classList.add('on'); dots[i]?.classList.add('on');
  }, 5500);
}
// reveal
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
$$('.reveal').forEach(el => io.observe(el));
// lead forms
$$('[data-lead]').forEach(f => f.addEventListener('submit', async e => {
  e.preventDefault();
  const msg = $('.form-msg', f), btn = $('button', f); msg.className = 'form-msg';
  const body = Object.fromEntries(new FormData(f));
  if (!body.name?.trim() || !body.phone?.trim()) { msg.textContent = 'Please enter your name and phone number.'; msg.classList.add('err'); return; }
  btn.disabled = true; msg.textContent = 'Sending…';
  try {
    const r = await fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Something went wrong');
    f.reset(); msg.textContent = 'Thank you! We have received your enquiry and will contact you shortly.'; msg.classList.add('ok');
  } catch (err) { msg.textContent = err.message; msg.classList.add('err'); }
  btn.disabled = false;
}));
