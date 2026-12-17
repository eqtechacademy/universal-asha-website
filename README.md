# Universal Trading Co LLP — website

Public website (Home, About, Services with a page per service, Locations, Founder, Contact), an admin portal at `/admin/`
(leads, services, locations, settings, WhatsApp) and optional WhatsApp alerts / auto-reply.

Live: https://universaltrading.vercel.app

## Run locally
    npm install
    copy .env.example .env     # set DATABASE_URL (Neon/Postgres) and SESSION_SECRET
    npm start                  # http://localhost:3000  (admin: /admin/)

## Deploy
Vercel (Express preset). Set `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_USER`, `ADMIN_PASS` as environment variables.
`ADMIN_PASS` creates the first admin on first request. Change it in Admin → Settings.

## WhatsApp alerts and auto-reply
Need the gateway (`whatsapp-gateway/`, not in this repo; copy it from the Eqmax app) running on an always-on server, not on Vercel.
Set `WA_GATEWAY_URL` and `WA_GATEWAY_SECRET` on the site. Promotions stay slowed and capped at 150 a day.

## Photos
Freely licensed photos from Wikimedia Commons, credited on `/credits` (`public/img/credits.json`).
