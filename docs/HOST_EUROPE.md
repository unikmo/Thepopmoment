# Host Europe VPS operations

The Pop Moment runs directly on Ubuntu 24.04. Caddy terminates TLS and reverse-proxies to the Node process on `127.0.0.1:39117`.

## Runtime

- Node.js 22
- PostgreSQL 16 (`DATABASE_URL`)
- `ffmpeg` at `/usr/bin/ffmpeg`
- Uploads: `/var/lib/thepopmoment/uploads`
- Sliced proof clips: `/var/lib/thepopmoment/clips`

## First install

```bash
sudo useradd --system --home /var/lib/thepopmoment --shell /usr/sbin/nologin thepopmoment
sudo mkdir -p /var/lib/thepopmoment/uploads /var/lib/thepopmoment/clips /opt/thepopmoment
sudo chown -R thepopmoment:thepopmoment /var/lib/thepopmoment
sudo -u postgres createuser thepopmoment
sudo -u postgres createdb -O thepopmoment thepopmoment
```

Copy the app to `/opt/thepopmoment`, install production dependencies, and write `/etc/thepopmoment.env` from `.env.example`.

```bash
cd /opt/thepopmoment
npm ci --omit=dev
set -a && source /etc/thepopmoment.env && set +a
npm run db:migrate
npm start
```

Exact start command:

```bash
HOST=127.0.0.1 PORT=39117 node src/server.mjs
```

## systemd

```ini
[Unit]
Description=The Pop Moment
After=network.target postgresql.service

[Service]
Type=simple
User=thepopmoment
WorkingDirectory=/opt/thepopmoment
EnvironmentFile=/etc/thepopmoment.env
ExecStart=/usr/bin/node src/server.mjs
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

## Caddy

```caddy
thepopmoment.com {
  encode gzip
  reverse_proxy 127.0.0.1:39117
}
```

## Booking and fulfilment

1. Client submits Spotlight or VIP on `/` and receives `PM-YYYYMMDD-XXXX` plus `/order/<public_token>`.
2. Operator reviews the order in `/admin`, sends a quote, and marks payment.
3. Approved/paid orders are batched by day/night, shoot date and Blindspot screen.
4. Export the Blindspot playlist CSV/JSON and ordered creative files.
5. Share `/freelancer/<token>` with the videographer. Capture 1 second before and 1 second after each 15-second ad.
6. Slice continuous raw footage with `ffmpeg` or accept pre-cut 17-second clips.
7. Verify and release the clip so the client can download it from the private order page.
