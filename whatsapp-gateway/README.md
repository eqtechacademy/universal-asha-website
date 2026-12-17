# Eqmax WhatsApp gateway

Keeps each business's linked WhatsApp open (through [Baileys](https://github.com/WhiskeySockets/Baileys), the same linked-device
connection WhatsApp Web uses), so the Bill Book app can show the QR, send bills and promotions with files, and receive replies
for the in-app live chat.

**It uses an unofficial connection.** WhatsApp can block numbers that send bulk messages this way. Sending is therefore slow
(a random 6 to 15 second pause between promotions) and capped (150 promotions per number per day). Tell your users.

**It has to run all the time.** It cannot run on Vercel or any host that stops idle processes. It needs a small always-on host
and a disk for the saved sessions (`DATA_DIR`), so a restart does not ask for the QR again.

## Run it on your computer

```powershell
npm run whatsapp
```

The app reads `WA_GATEWAY_URL` (default `http://127.0.0.1:8788`) and `WA_GATEWAY_SECRET` from `.env.local`; the gateway reads the
same `WA_GATEWAY_SECRET`, and `APP_URL` (where the app listens, `http://127.0.0.1:5173`) to call back with incoming messages.

## Run it on a server

```
docker build -t eqmax-whatsapp-gateway whatsapp-gateway
docker run -d --restart=always -p 8788:8788 -v eqmax-wa:/data \
  -e WA_GATEWAY_SECRET=<a long random value> -e APP_URL=https://<your app address> eqmax-whatsapp-gateway
```

Put it behind HTTPS (a reverse proxy or the host's own TLS). In Vercel set `WA_GATEWAY_URL` to its address and
`WA_GATEWAY_SECRET` to the same value. If the app is behind Vercel Deployment Protection, the gateway's calls to
`/api/whatsapp/hook` must get through it: give the gateway `APP_BYPASS` (the project's Vercel protection bypass secret): it sends it as `x-vercel-protection-bypass` on every call back to the app, and nowhere else.

| Variable | Meaning | Default |
|---|---|---|
| `WA_GATEWAY_SECRET` | Shared secret, 16+ characters. Required. | |
| `APP_URL` | Where the app listens. | `http://127.0.0.1:5173` |
| `DATA_DIR` | Saved sessions. Keep it on a disk that survives restarts. | `./data` |
| `PORT`, `HOST` | Where the gateway listens. | `8788`, `127.0.0.1` |
| `WA_DAILY_LIMIT` | Promotions per number per day. | `150` |
| `WA_MIN_DELAY_MS`, `WA_MAX_DELAY_MS` | Pause between promotions. | `6000`, `15000` |
| `WA_FAKE=1` | Test mode: a pretend phone, nothing is sent to WhatsApp. | off |
