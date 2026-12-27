# The Pop Moment

Company launches and milestones on an eligible Times Square screen. This repository is the Host Europe VPS booking backend and Blindspot/freelancer admin for [thepopmoment.com](https://thepopmoment.com).

The live app is a Node.js 22 server with local PostgreSQL 16, local disk uploads, SMTP mail, and `ffmpeg` proof slicing. It listens on `HOST`/`PORT` (default `127.0.0.1:39117`) behind Caddy.

## Packages

| Package | Price | What the client gets |
| --- | ---: | --- |
| Spotlight | $778 | One 15-second daytime or nighttime play, filmed proof |
| VIP Launch | $1,890 | Day and night plays, photo/video proof, 20 UNIKMO cards |

Add-ons: priority 3-day digital delivery +$250; creative preparation +$295 per creative.

## Host Europe start

```bash
cp .env.example /etc/thepopmoment.env
# edit secrets, DATABASE_URL, SMTP and storage paths
npm ci --omit=dev
npm run db:migrate
npm start
```

`npm start` runs `node src/server.mjs`. The process migrates schema on startup, then listens on `127.0.0.1:39117` unless `HOST`/`PORT` are set.

Required environment variables:

```text
HOST=127.0.0.1
PORT=39117
SITE_URL=https://thepopmoment.com
DATABASE_URL=postgres://USER:PASSWORD@127.0.0.1:5432/thepopmoment
UPLOAD_DIR=/var/lib/thepopmoment/uploads
CLIPS_DIR=/var/lib/thepopmoment/clips
FFMPEG_PATH=/usr/bin/ffmpeg
ADMIN_DASHBOARD_PASSWORD=
ADMIN_SESSION_SECRET=
SMTP_HOST=mail.thepopmoment.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=
SMTP_PASS=
SMTP_FROM=The Pop Moment <hello@thepopmoment.com>
OPERATOR_EMAIL=hello@thepopmoment.com
```

SMTP is optional in development and tests: missing mail settings are logged and skipped.

## What the server provides

- Public Spotlight/VIP landing page with live pricing and `POST /api/bookings`
- Private client order page at `/order/<public_token>`
- Admin at `/admin` with password login, order lifecycle, VIP print/shipping, batches and Blindspot playlist export
- Tokenized freelancer brief at `/freelancer/<token>`
- 17-second capture windows (`start - 1s` to `end + 1s`) and admin `ffmpeg` slicing into `CLIPS_DIR`

Order references look like `PM-YYYYMMDD-XXXX`. Payment stays Stripe-ready through `payment_status`, `payment_link` and `payment_reference` without requiring live Stripe keys.

## Tests

```bash
npm test
```

See [`docs/HOST_EUROPE.md`](docs/HOST_EUROPE.md) for the VPS layout, Caddy reverse proxy and directory permissions.
