// Eqmax WhatsApp gateway.
//
// Keeps each business's linked WhatsApp (a "linked device", like WhatsApp Web) open through Baileys, so the Eqmax Bill Book app can
// show the QR code, send bills, promotions and files, and receive replies for its live chat.
//
// It must run all the time, so it cannot live inside a serverless host. The app talks to it over HTTP with a shared secret, and it
// tells the app about incoming messages and state changes by calling the app's webhook.
//
// This uses an unofficial connection. WhatsApp can block numbers that send bulk messages this way, so sending is slowed and capped.
import { timingSafeEqual } from 'node:crypto'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import express, { type NextFunction, type Request, type Response } from 'express'
import pino from 'pino'
import QRCode from 'qrcode'

const env = process.env
const SECRET = env.WA_GATEWAY_SECRET ?? ''
const APP_URL = (env.APP_URL ?? 'http://127.0.0.1:5173').replace(/\/$/, '')
// Only for an app behind Vercel Deployment Protection: its bypass secret, sent with every call back to the app and nowhere else.
const APP_BYPASS = env.APP_BYPASS ?? ''
const DATA = env.DATA_DIR ?? './data'
const FAKE = env.WA_FAKE === '1'
const PORT = Number(env.PORT ?? 8788)
const HOST = env.HOST ?? '127.0.0.1'
const DAILY_LIMIT = Number(env.WA_DAILY_LIMIT ?? 150) // messages from promotions per number per day
const MIN_DELAY = Number(env.WA_MIN_DELAY_MS ?? 6000)
const MAX_DELAY = Number(env.WA_MAX_DELAY_MS ?? 15000)
const MAX_MEDIA = 5 * 1024 * 1024
if (SECRET.length < 16) { console.error('Set WA_GATEWAY_SECRET to a random value of at least 16 characters.'); process.exit(1) }

const log = pino({ level: env.LOG_LEVEL ?? 'warn' })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const pause = () => MIN_DELAY + Math.random() * Math.max(0, MAX_DELAY - MIN_DELAY)

type State = 'starting' | 'qr' | 'connected' | 'closed'
type Media = { base64: string; mimetype: string; fileName?: string }
type Job = { ref: string; to: string; text?: string; media?: Media }
type Session = {
  id: string; state: State; qr: string | null; phone: string | null; name: string | null
  sock?: any; retries: number; queue: Job[]; running: boolean; sentToday: { day: string; n: number }
}
const sessions = new Map<string, Session>()

// ───────────── talking to the app ─────────────
async function tell(body: Record<string, unknown>) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await fetch(`${APP_URL}/api/whatsapp/hook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gateway-secret': SECRET, ...(APP_BYPASS ? { 'x-vercel-protection-bypass': APP_BYPASS } : {}) }, body: JSON.stringify(body) })
      if (r.ok) return
      log.warn({ status: r.status }, 'the app refused a webhook')
    } catch (e) { log.warn({ err: String(e) }, 'could not reach the app') }
    await sleep(1000 * (attempt + 1))
  }
}
const announce = (s: Session) => tell({ type: 'state', businessId: s.id, state: s.state, phone: s.phone, name: s.name })

// ───────────── sessions ─────────────
const dirOf = (id: string) => join(DATA, 'sessions', id)
const today = () => new Date().toISOString().slice(0, 10)

function fresh(id: string): Session {
  return { id, state: 'starting', qr: null, phone: null, name: null, retries: 0, queue: [], running: false, sentToday: { day: today(), n: 0 } }
}

async function start(id: string): Promise<Session> {
  let s = sessions.get(id)
  if (s && s.state !== 'closed') return s
  s = s ?? fresh(id)
  s.state = 'starting'; s.qr = null
  sessions.set(id, s)
  await mkdir(dirOf(id), { recursive: true })
  if (FAKE) { s.state = 'qr'; s.qr = await QRCode.toDataURL(`EQMAX-FAKE-${id}-${Date.now()}`, { width: 280 }); return s }
  await connect(s)
  return s
}

async function connect(s: Session) {
  const baileys: any = await import('@whiskeysockets/baileys')
  const makeWASocket = baileys.default ?? baileys.makeWASocket
  const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers, downloadMediaMessage, isLidUser } = baileys
  const { state, saveCreds } = await useMultiFileAuthState(dirOf(s.id))
  const version = (await fetchLatestBaileysVersion().catch(() => null))?.version
  const sock = makeWASocket({ ...(version ? { version } : {}), auth: state, logger: log, browser: Browsers.macOS('Eqmax Bill Book'), syncFullHistory: false, markOnlineOnConnect: false })
  s.sock = sock
  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (u: any) => {
    if (s.sock !== sock) return
    if (u.qr) { s.state = 'qr'; s.qr = await QRCode.toDataURL(u.qr, { width: 280 }); await announce(s) }
    if (u.connection === 'open') {
      s.state = 'connected'; s.qr = null; s.retries = 0
      s.phone = String(sock.user?.id ?? '').split(':')[0].split('@')[0] || null; s.name = sock.user?.name ?? null
      await announce(s)
    }
    if (u.connection === 'close') {
      const code = u.lastDisconnect?.error?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        await rm(dirOf(s.id), { recursive: true, force: true })
        s.state = 'closed'; s.qr = null; s.phone = null; s.name = null; s.sock = undefined
        await announce(s)
      } else if (s.retries < 8) {
        // After the QR is scanned WhatsApp asks for a restart (515). Anything else is a dropped connection: try again.
        s.retries++; s.state = 'starting'
        setTimeout(() => connect(s).catch((e) => log.error(e)), code === DisconnectReason.restartRequired ? 200 : Math.min(30_000, 2000 * s.retries))
      } else { s.state = 'closed'; s.sock = undefined; await announce(s) }
    }
  })

  sock.ev.on('messages.upsert', async ({ messages }: any) => {
    for (const m of messages) {
      try {
        const jid: string = m.key?.remoteJid ?? ''
        if (!jid || jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid.endsWith('@newsletter') || !m.message) continue
        const body = m.message
        if (body.protocolMessage || body.reactionMessage || body.senderKeyDistributionMessage) continue
        // WhatsApp now sometimes hides the phone number behind an "@lid" id. The real number comes along as the alternate id.
        const real = isLidUser(jid) && m.key.remoteJidAlt ? m.key.remoteJidAlt : jid
        const phone = real.split('@')[0].split(':')[0]
        const kind = ['imageMessage', 'documentMessage', 'videoMessage', 'audioMessage', 'stickerMessage'].find((k) => body[k])
        const inner = kind ? body[kind] : null
        const text = body.conversation ?? body.extendedTextMessage?.text ?? inner?.caption ?? ''
        let media: Media | undefined
        if (kind && Number(inner.fileLength ?? 0) <= MAX_MEDIA) {
          const buffer = await downloadMediaMessage(m, 'buffer', {}, { logger: log, reuploadRequest: sock.updateMediaMessage })
          media = { base64: Buffer.from(buffer).toString('base64'), mimetype: inner.mimetype ?? 'application/octet-stream', fileName: inner.fileName ?? `${kind.replace('Message', '')}-${m.key.id}` }
        }
        await tell({ type: 'message', businessId: s.id, id: m.key.id, phone, lid: isLidUser(real), name: m.pushName ?? null, text, media, fromMe: !!m.key.fromMe, at: Number(m.messageTimestamp ?? 0) || Math.floor(Date.now() / 1000) })
      } catch (e) { log.warn({ err: String(e) }, 'could not read a message') }
    }
  })
}

/**
 * "Link with phone number instead", the other way WhatsApp Web offers: WhatsApp gives an 8-character code, and the person types it
 * on their phone under Linked devices. It asks WhatsApp to notify that number, so it is only requested when the person asks.
 */
async function pairingCode(id: string, phone: string): Promise<string> {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) throw new Error('Enter the phone number with its country code, like 919876543210')
  const s = await start(id)
  if (s.state === 'connected') throw new Error('This business is already linked to a WhatsApp number')
  if (FAKE) return 'FAKE-1234'
  // The code can only be asked for once the connection to WhatsApp is open, which is when the QR code first appears.
  for (let i = 0; i < 40 && s.state !== 'qr'; i++) await sleep(250)
  if (s.state !== 'qr' || !s.sock) throw new Error('WhatsApp is not ready yet. Try again in a few seconds.')
  const raw = String(await s.sock.requestPairingCode(digits))
  return raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw
}

async function send(s: Session, to: string, text?: string, media?: Media): Promise<string> {
  if (s.state !== 'connected') throw new Error('WhatsApp is not linked. Scan the QR code first.')
  const digits = to.replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) throw new Error('That is not a valid phone number')
  if (FAKE) { const id = `fake-${Date.now()}-${Math.floor(Math.random() * 100000)}`; await announceFakeSend(s, id, digits, text, media); return id }
  const found = await s.sock.onWhatsApp(`${digits}@s.whatsapp.net`)
  if (!found?.[0]?.exists) throw new Error('That number is not on WhatsApp')
  const jid = found[0].jid
  let content: Record<string, unknown>
  if (media) {
    const buffer = Buffer.from(media.base64, 'base64')
    if (buffer.length > MAX_MEDIA) throw new Error('That file is too big. Send files under 5 MB.')
    content = media.mimetype.startsWith('image/') ? { image: buffer, caption: text || undefined }
      : media.mimetype.startsWith('video/') ? { video: buffer, caption: text || undefined }
      : { document: buffer, mimetype: media.mimetype, fileName: media.fileName ?? 'file', caption: text || undefined }
  } else content = { text: text ?? '' }
  const sent = await s.sock.sendMessage(jid, content)
  return sent.key.id
}

// In test mode nothing leaves this computer: a "sent" message is just handed back to the app as the phone's own message.
async function announceFakeSend(s: Session, id: string, to: string, text?: string, media?: Media) {
  await tell({ type: 'message', businessId: s.id, id, phone: to, name: null, text: text ?? '', media, fromMe: true, at: Math.floor(Date.now() / 1000), echo: true })
}

/** Promotions go out one at a time with a random pause, and stop at the daily limit. */
async function drain(s: Session) {
  if (s.running) return
  s.running = true
  try {
    while (s.queue.length) {
      const job = s.queue.shift()!
      if (s.sentToday.day !== today()) s.sentToday = { day: today(), n: 0 }
      if (s.sentToday.n >= DAILY_LIMIT) {
        await tell({ type: 'status', businessId: s.id, ref: job.ref, status: 'failed', error: `Daily limit of ${DAILY_LIMIT} messages reached. Try again tomorrow.` })
        continue
      }
      try {
        const id = await send(s, job.to, job.text, job.media)
        s.sentToday.n++
        await tell({ type: 'status', businessId: s.id, ref: job.ref, status: 'sent', waId: id })
      } catch (e) { await tell({ type: 'status', businessId: s.id, ref: job.ref, status: 'failed', error: (e as Error).message }) }
      if (s.queue.length) await sleep(pause())
    }
  } finally { s.running = false }
}

// ───────────── HTTP ─────────────
const app = express()
app.use(express.json({ limit: '12mb' }))
app.use((req: Request, res: Response, next: NextFunction) => {
  const given = Buffer.from(String(req.headers.authorization ?? ''))
  const want = Buffer.from(`Bearer ${SECRET}`)
  if (given.length !== want.length || !timingSafeEqual(given, want)) return void res.status(401).json({ error: 'Not allowed' })
  next()
})
const session = (req: Request, res: Response): Session | null => {
  const id = String(req.params.id)
  if (!UUID.test(id)) { res.status(400).json({ error: 'Bad business id' }); return null }
  return sessions.get(id) ?? null
}
const view = (s: Session | null) => (s ? { state: s.state, qr: s.state === 'qr' ? s.qr : null, phone: s.phone, name: s.name, queued: s.queue.length, sentToday: s.sentToday.n, dailyLimit: DAILY_LIMIT } : { state: 'none', qr: null, phone: null, name: null, queued: 0, sentToday: 0, dailyLimit: DAILY_LIMIT })

app.get('/health', (_req, res) => void res.json({ ok: true, fake: FAKE, sessions: sessions.size }))
app.get('/sessions/:id', (req, res) => { const s = session(req, res); if (!res.headersSent) res.json(view(s)) })
app.post('/sessions/:id/start', async (req, res) => {
  if (!UUID.test(req.params.id)) return void res.status(400).json({ error: 'Bad business id' })
  res.json(view(await start(req.params.id)))
})
app.post('/sessions/:id/pair', async (req, res) => {
  if (!UUID.test(req.params.id)) return void res.status(400).json({ error: 'Bad business id' })
  try { res.json({ code: await pairingCode(req.params.id, String(req.body?.phone ?? '')) }) } catch (e) { res.status(400).json({ error: String((e as Error).message).slice(0, 200) }) }
})
app.post('/sessions/:id/logout', async (req, res) => {
  const s = session(req, res)
  if (res.headersSent) return
  if (s?.sock) { try { await s.sock.logout() } catch { /* already gone */ } }
  await rm(dirOf(String(req.params.id)), { recursive: true, force: true })
  sessions.delete(String(req.params.id))
  await tell({ type: 'state', businessId: req.params.id, state: 'none', phone: null, name: null })
  res.json(view(null))
})
app.post('/sessions/:id/send', async (req, res) => {
  const s = session(req, res)
  if (res.headersSent) return
  try {
    if (!s) throw new Error('WhatsApp is not linked. Scan the QR code first.')
    const id = await send(s, String(req.body?.to ?? ''), req.body?.text, req.body?.media)
    res.json({ id })
  } catch (e) { res.status(400).json({ error: (e as Error).message }) }
})
app.post('/sessions/:id/bulk', (req, res) => {
  const s = session(req, res)
  if (res.headersSent) return
  if (!s || s.state !== 'connected') return void res.status(400).json({ error: 'WhatsApp is not linked. Scan the QR code first.' })
  const jobs: Job[] = Array.isArray(req.body?.messages) ? req.body.messages.slice(0, 500) : []
  s.queue.push(...jobs)
  drain(s).catch((e) => log.error(e))
  res.json({ queued: jobs.length, remainingToday: Math.max(0, DAILY_LIMIT - s.sentToday.n) })
})

if (FAKE) {
  // Test helpers: pretend the phone scanned the QR, or that a customer wrote.
  app.post('/dev/:id/scan', async (req, res) => {
    const s = sessions.get(String(req.params.id))
    if (!s) return void res.status(404).json({ error: 'Start the session first' })
    s.state = 'connected'; s.qr = null; s.phone = String(req.body?.phone ?? '919000000000'); s.name = String(req.body?.name ?? 'Test phone')
    await announce(s)
    res.json(view(s))
  })
  app.post('/dev/:id/incoming', async (req, res) => {
    await tell({ type: 'message', businessId: req.params.id, id: `fake-in-${Date.now()}-${Math.floor(Math.random() * 1000)}`, phone: String(req.body?.from), name: req.body?.name ?? null, text: String(req.body?.text ?? ''), media: req.body?.media, fromMe: false, at: Math.floor(Date.now() / 1000) })
    res.json({ ok: true })
  })
}

const server = app.listen(PORT, HOST, async () => {
  console.log(`Eqmax WhatsApp gateway on http://${HOST}:${PORT}${FAKE ? ' (test mode: nothing is sent to WhatsApp)' : ''}`)
  // Linked numbers reconnect by themselves after a restart.
  if (!FAKE) {
    const known = await readdir(join(DATA, 'sessions')).catch(() => [] as string[])
    for (const id of known) if (UUID.test(id)) start(id).catch((e) => log.error(e))
  }
})
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { server.close(); process.exit(0) })
