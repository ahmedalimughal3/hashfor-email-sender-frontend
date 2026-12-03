# Hashfor Email Sender (Node.js)

Leads CSV → Hashfor audit of each website → score → matching email template + branded score picture → sent from your mailbox.

| Score | Template |
|---|---|
| below 50 | `templates/low.html` |
| 50–69 | `templates/medium.html` |
| 70 and above | `templates/high.html` |

Same app as the Python version: same web UI, templates, `config.yaml`, log format and audit cache.

## Run it on your computer

Needs Node.js 20 or newer.

```bash
npm install
npm start
```

Open **http://127.0.0.1:8787**. Without `APP_PASSWORD` it only listens on this computer.

Command line (same engine):

```bash
node cli.js leads/my_leads.csv                      # preview: audits + saves emails, sends nothing
node cli.js leads/my_leads.csv --test-to me@x.com   # sends every email to you
node cli.js leads/my_leads.csv --send               # really sends to the leads
# options: --limit 10   --refresh (ignore the 30-day audit cache)
```

## Deploy it

It is a long-running server: a campaign runs for minutes to hours in the background and the app keeps files
(log, leads, saved emails, settings). So use a host that runs a normal Node server with a persistent disk:
**Render** (web service + disk), **Railway** (service + volume), **Fly.io** (app + volume) or any **VPS**.
Serverless hosts such as Vercel or Netlify functions **won't work**: they stop the process after each request and have no disk.

### Environment variables

| Variable | Needed | What it does |
|---|---|---|
| `APP_PASSWORD` | **yes** | Password for the app's login. The browser shows a login box (any username). The app refuses to start on a public address without it, because anyone who opens it could otherwise send email from your mailbox. |
| `STORAGE_DIR` | yes | Mount path of the persistent disk/volume, e.g. `/data`. Settings, `.env`, leads, logs, audits, saved emails and edited templates live here. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | optional | Mailbox. You can also enter it in the app (Settings → Mailbox); values saved there win. |
| `HF_TOKEN` | optional | Hugging Face read token if audits start failing with quota errors. |
| `PORT`, `HOST` | set by host | Port to listen on (default 8787). `HOST` defaults to `0.0.0.0` when `APP_PASSWORD` is set. |

### With Docker (Render, Railway, Fly.io, VPS)

The included `Dockerfile` stores everything in `/data`. Mount a volume there:

```bash
docker build -t hashfor-sender .
docker run -d -p 8787:8787 -v hashfor-data:/data -e APP_PASSWORD='choose-a-long-password' hashfor-sender
```

On the first start the default `config.yaml` and templates are copied into the volume. Then open the app, go to Settings,
enter your mailbox, and upload leads.

### Without Docker (Render "Node" service, VPS with pm2)

- Build command: `npm ci`
- Start command: `npm start`
- Add a disk, set `STORAGE_DIR` to its mount path and set `APP_PASSWORD`.

The app serves plain HTTP. Hosting platforms add HTTPS in front of it automatically. On your own VPS, put it behind Caddy or nginx with HTTPS:
the login and your mailbox password must not travel unencrypted.

## Files

| What | Where |
|---|---|
| Web server and API | `server.js` |
| Campaign engine (leads → audit → email → log) | `src/engine.js` |
| Hashfor audit and score maths | `src/audit.js` |
| Lead CSV reading (column detection) | `src/leads.js` |
| Score picture | `src/scorecard.js` (drop brand TTFs into `assets/fonts/` or a logo into `assets/logo.png` to use local files instead of downloading them) |
| Templates and SMTP | `src/mailer.js`, `templates/*.html` (Jinja-style syntax, rendered with nunjucks) |
| Web UI | `ui/index.html` |

Differences from the Python version: no PDF attachment option (it was off), and the score picture is drawn with
satori + resvg instead of Pillow (same design).
