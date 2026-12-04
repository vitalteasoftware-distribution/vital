# Deployment guide (for IT — Mr. Adil)

This sets up the API server on a cloud Ubuntu machine. Every step is a command you can copy.

## 1. Server

- Ubuntu 24.04 LTS, 2 vCPU, 4 GB RAM, 80 GB disk is enough for the pilot. Grow to 4 vCPU / 8 GB for full rollout.
- A domain name pointing to the server, e.g. `api.vitaltea.pk`.

## 2. Install software

```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install postgresql-16 nginx certbot python3-certbot-nginx git
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt -y install nodejs
```

## 3. Database

```bash
sudo -u postgres psql -c "CREATE USER vital WITH PASSWORD '<strong password>';"
sudo -u postgres createdb -O vital vital
```

## 4. API

```bash
sudo useradd -r -m -d /opt/vital-tea vital
sudo -u vital git clone <repository url> /opt/vital-tea/app
cd /opt/vital-tea/app/backend
sudo -u vital npm ci
sudo -u vital cp .env.example .env
sudo -u vital nano .env
```

Set in `.env`:

| Key | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | `postgres://vital:<password>@localhost:5432/vital` |
| `JWT_ACCESS_SECRET` | output of `openssl rand -hex 32` |
| `SEED_ADMIN_PASSWORD` | first admin password (must be changed at first login) |

The API refuses to start in production while `JWT_ACCESS_SECRET` still starts with `change-me`.

```bash
sudo -u vital npm run build
sudo -u vital npm run seed      # tables, roles, first admin; safe to run again
```

Run it as a service — create `/etc/systemd/system/vital-api.service`:

```ini
[Unit]
Description=Vital Tea API
After=network.target postgresql.service

[Service]
User=vital
WorkingDirectory=/opt/vital-tea/app/backend
EnvironmentFile=/opt/vital-tea/app/backend/.env
ExecStart=/usr/bin/node dist/main.js
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now vital-api
curl http://localhost:3000/api/v1/health     # {"status":"ok",...}
```

## 5. HTTPS (nginx)

`/etc/nginx/sites-available/vital-api`:

```nginx
server {
    server_name api.vitaltea.pk;
    client_max_body_size 12m;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/vital-api /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.vitaltea.pk      # free certificate, renews automatically
```

## 6. Backups (every night)

```bash
sudo mkdir -p /var/backups/vital-tea && sudo chown vital /var/backups/vital-tea
sudo -u vital crontab -e
# add:
30 2 * * * DATABASE_URL=postgres://vital:<password>@localhost:5432/vital /opt/vital-tea/app/scripts/backup.sh >> /opt/vital-tea/backup.log 2>&1
```

Copy `/var/backups/vital-tea` to a second location daily (cloud storage bucket or the office PC). Once a month, test a restore:

```bash
createdb vital_restore_test
pg_restore --no-owner --dbname=vital_restore_test /var/backups/vital-tea/<latest>.dump
```

## 7. Updating to a new version

```bash
cd /opt/vital-tea/app
sudo -u vital git pull
cd backend && sudo -u vital npm ci && sudo -u vital npm run build
sudo systemctl restart vital-api     # database changes (migrations) run automatically at start
```

Take a backup (`scripts/backup.sh`) before every update.

## 8. Office PCs

Download the **vital-tea-office-windows** artifact from the latest CI run on GitHub, unzip it to `C:\Program Files\Vital Tea Office`, and create a desktop shortcut to `vital_office.exe`. On first start, enter the server address (`https://api.vitaltea.pk`).

## 9. Forcing app updates

Settings → `app.min_version` → e.g. `{"android": "1.2.0", "windows": "1.0.0"}`. Older apps are told to update and cannot connect.

## Troubleshooting

| Problem | Check |
| --- | --- |
| API does not start | `journalctl -u vital-api -n 100` |
| "Cannot reach the server" in the app | `curl https://api.vitaltea.pk/api/v1/health` from the PC |
| User locked out | Users → user → Reset password (also unlocks) |
| Salesman got a new phone | Users → user → Reset phone |
