#!/usr/bin/env node
// Hashfor Email Sender: web app (Express).
//
//   npm start                       → http://127.0.0.1:8787 (this computer only)
//   APP_PASSWORD=… HOST=0.0.0.0     → reachable from the internet, behind a login (for deployment)
//
// Env: PORT (default 8787), HOST, APP_PASSWORD, STORAGE_DIR (persistent disk), SMTP_*, HF_TOKEN.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { exec } from "node:child_process";
import express from "express";
import multer from "multer";
import YAML from "yaml";
import {
  LOGIN_HELP, Stopper, buildContext, configProblems, contacted, effectiveEnv, host, loadConfig, readEnvFile,
  readLog, runCampaign, sentToday,
} from "./src/engine.js";
import { LeadFileError, readLeads } from "./src/leads.js";
import { createTransport, isAuthError, renderText, safe, smtpSettings, splitTemplate } from "./src/mailer.js";
import { buildScorecard } from "./src/scorecard.js";
import { CONFIG, DO_NOT_CONTACT, EMAILS, ENV_FILE, IMAGES, LEADS, STORAGE, TEMPLATE_DIR, UI_DIR, ensureStorage } from "./src/paths.js";

ensureStorage();
effectiveEnv();

const TEMPLATES = ["low", "medium", "high"];
const PORT = parseInt(process.env.PORT || "8787", 10);
const APP_PASSWORD = process.env.APP_PASSWORD || "";
const HOST = process.env.HOST || (APP_PASSWORD ? "0.0.0.0" : "127.0.0.1");
const LOCAL_HOSTS = ["127.0.0.1", "localhost", "::1"];

if (!LOCAL_HOSTS.includes(HOST) && !APP_PASSWORD) {
  console.error(
    "\nRefusing to start on a public address without a password.\n" +
      "Set APP_PASSWORD (anyone who opens the app could otherwise send email from your mailbox).\n",
  );
  process.exit(1);
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", true);
app.use(express.json({ limit: "5mb" }));

// ── login (only when APP_PASSWORD is set) ──────────────────────────────────────
const sameSecret = (a, b) => {
  const x = crypto.createHash("sha256").update(String(a)).digest();
  const y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
if (APP_PASSWORD) {
  app.use((req, res, next) => {
    const [scheme, encoded] = String(req.headers.authorization || "").split(" ");
    if (scheme === "Basic" && encoded) {
      const pass = Buffer.from(encoded, "base64").toString().split(":").slice(1).join(":");
      if (sameSecret(pass, APP_PASSWORD)) return next();
    }
    res.set("WWW-Authenticate", 'Basic realm="Hashfor Email Sender", charset="UTF-8"');
    res.status(401).send("Login required");
  });
}

// ── helpers ────────────────────────────────────────────────────────────────────
class HttpError extends Error {
  constructor(code, msg) {
    super(msg);
    this.code = code;
  }
}
const err = (res, msg, code = 400) => res.status(code).json({ error: msg });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Updates keys in .env, keeping every other line (comments, HF_TOKEN, …) as it is. */
function writeEnv(updates) {
  const lines = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, "utf8").replace(/\n$/, "").split("\n") : [];
  const done = new Set();
  lines.forEach((line, i) => {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=/);
    if (m && m[1] in updates) {
      lines[i] = `${m[1]}=${updates[m[1]]}`;
      done.add(m[1]);
    }
  });
  for (const [k, v] of Object.entries(updates)) if (!done.has(k)) lines.push(`${k}=${v}`);
  fs.writeFileSync(ENV_FILE, lines.join("\n") + "\n", { mode: 0o600 });
  fs.chmodSync(ENV_FILE, 0o600);
  Object.assign(process.env, updates);
}

/** Mailbox settings: values saved in the app win over the host's environment variables. */
const smtpEnv = () => ({ ...process.env, ...readEnvFile() });

function safeCsvName(name) {
  const base = path.basename(String(name || "")).replace(/[^A-Za-z0-9._ -]/g, "_").trim() || "leads.csv";
  return base.toLowerCase().endsWith(".csv") ? base : base + ".csv";
}

function leadFile(name) {
  const p = path.resolve(LEADS, safeCsvName(name));
  if (path.dirname(p) !== path.resolve(LEADS) || !fs.existsSync(p)) throw new HttpError(404, "Lead file not found");
  return p;
}

const mailboxReady = (env) => Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD);

// ── pages ──────────────────────────────────────────────────────────────────────
app.get("/", (req, res) => res.sendFile(path.join(UI_DIR, "index.html")));
app.get("/healthz", (req, res) => res.json({ ok: true }));

// ── overview ───────────────────────────────────────────────────────────────────
app.get("/api/overview", (req, res) => {
  const cfg = loadConfig();
  const env = smtpEnv();
  const log = readLog();
  const sent = log.filter((r) => r.status === "sent");
  const scores = sent.filter((r) => /^\d+$/.test(r.score)).map((r) => +r.score);
  const files = fs.readdirSync(LEADS).filter((f) => f.toLowerCase().endsWith(".csv"));
  res.json({
    sent_total: sent.length,
    sent_today: sentToday(),
    daily_limit: cfg.sending.daily_limit,
    avg_score: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    by_template: Object.fromEntries(TEMPLATES.map((t) => [t, sent.filter((r) => r.template === t).length])),
    previewed: log.filter((r) => r.status === "previewed").length,
    tests: log.filter((r) => r.status === "test_sent").length,
    failed: log.filter((r) => r.status === "audit_failed" || r.status === "send_failed").length,
    lead_files: files.length,
    checks: [
      { key: "mailbox", label: "Mailbox connected", ok: mailboxReady(env) },
      { key: "sender", label: "Sender details filled in", ok: !configProblems(cfg).length },
      { key: "leads", label: "Leads uploaded", ok: files.length > 0 },
      { key: "templates", label: "Email templates ready", ok: TEMPLATES.every((t) => fs.existsSync(path.join(TEMPLATE_DIR, `${t}.html`))) },
    ],
    sender: cfg.sender.email,
    run: runSnapshot(true),
  });
});

// ── settings ───────────────────────────────────────────────────────────────────
function settingsPayload() {
  const cfg = loadConfig();
  const env = smtpEnv();
  const dnc = fs.existsSync(DO_NOT_CONTACT) ? fs.readFileSync(DO_NOT_CONTACT, "utf8") : "";
  return {
    config: cfg,
    smtp: { host: env.SMTP_HOST || "", port: env.SMTP_PORT || "587", user: env.SMTP_USER || "", password_set: Boolean(env.SMTP_PASSWORD) },
    dnc: dnc.split(/\r?\n/).filter((l) => !l.startsWith("#")).join("\n").trim(),
    problems: configProblems(cfg),
  };
}

app.get("/api/settings", (req, res) => res.json(settingsPayload()));

app.post("/api/settings", (req, res) => {
  const data = req.body || {};
  const cfg = loadConfig();
  for (const section of ["sender", "company", "score_bands", "audit", "sending"]) {
    if (data[section] && typeof data[section] === "object") cfg[section] = { ...(cfg[section] || {}), ...data[section] };
  }
  const toInt = (v) => {
    const n = Number(v);
    if (!Number.isInteger(n)) throw new Error("nan");
    return n;
  };
  const b = cfg.score_bands;
  try {
    b.low_below = toInt(b.low_below);
    b.high_from = toInt(b.high_from);
    for (const k of ["daily_limit", "delay_seconds_min", "delay_seconds_max"]) cfg.sending[k] = toInt(cfg.sending[k]);
    for (const k of ["max_pages", "timeout_minutes", "retries"]) cfg.audit[k] = toInt(cfg.audit[k]);
  } catch {
    return err(res, "Numbers only in the limits and score fields.");
  }
  if (!(b.low_below > 0 && b.low_below < b.high_from && b.high_from <= 100)) return err(res, "Score cutoffs must satisfy 0 < low < high ≤ 100.");
  if (cfg.sending.delay_seconds_min > cfg.sending.delay_seconds_max) return err(res, "Minimum wait can't be longer than maximum wait.");
  fs.writeFileSync(CONFIG, "# Hashfor Email Sender settings (also editable in the web app → Settings)\n" + YAML.stringify(cfg));

  const smtp = data.smtp || {};
  const upd = {};
  for (const [k, key] of [["host", "SMTP_HOST"], ["port", "SMTP_PORT"], ["user", "SMTP_USER"]]) {
    if (k in smtp) upd[key] = String(smtp[k]).trim();
  }
  if (smtp.password) upd.SMTP_PASSWORD = String(smtp.password).replace(/\s+/g, "");
  if (Object.keys(upd).length) writeEnv(upd);

  if ("dnc" in data) {
    fs.mkdirSync(path.dirname(DO_NOT_CONTACT), { recursive: true });
    const lines = String(data.dnc).split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean);
    fs.writeFileSync(DO_NOT_CONTACT, "# One per line: email addresses, domains or websites that must never be emailed.\n" + lines.join("\n") + "\n");
  }
  res.json(settingsPayload());
});

app.post("/api/settings/test-mailbox", wrap(async (req, res) => {
  const env = smtpEnv();
  const data = req.body || {};
  const s = smtpSettings({
    SMTP_HOST: data.host || env.SMTP_HOST,
    SMTP_PORT: String(data.port || env.SMTP_PORT || 587),
    SMTP_USER: data.user || env.SMTP_USER,
    SMTP_PASSWORD: String(data.password || "").replace(/\s+/g, "") || env.SMTP_PASSWORD,
  });
  if (!(s.host && s.user && s.password)) return err(res, "Fill in server, email and password first.");
  const t = createTransport(s, { timeout: 20000 });
  try {
    await t.verify();
  } catch (e) {
    return err(res, isAuthError(e) ? LOGIN_HELP : `Couldn't reach ${s.host}:${s.port} (${e.message})`);
  } finally {
    t.close();
  }
  res.json({ ok: true, message: `Connected and logged in as ${s.user}.` });
}));

// ── leads ──────────────────────────────────────────────────────────────────────
function summarizeFile(p) {
  const name = path.basename(p);
  try {
    const { leads, problems } = readLeads(p);
    const st = fs.statSync(p);
    return { name, usable: leads.length, skipped: problems.length, modified: Math.floor(st.mtimeMs / 1000), size: st.size };
  } catch (e) {
    return { name, error: e instanceof LeadFileError ? `${name}: ${e.message}` : e.message, usable: 0, skipped: 0 };
  }
}

app.get("/api/leads", (req, res) => {
  const files = fs.readdirSync(LEADS).filter((f) => f.toLowerCase().endsWith(".csv")).map((f) => path.join(LEADS, f));
  files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  res.json(files.map(summarizeFile));
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
app.post("/api/leads", upload.single("file"), (req, res) => {
  const f = req.file;
  if (!f || !f.originalname) return err(res, "Choose a CSV file.");
  const dest = path.join(LEADS, safeCsvName(f.originalname));
  fs.writeFileSync(dest, f.buffer);
  const info = summarizeFile(dest);
  if (info.error) {
    fs.rmSync(dest, { force: true });
    return err(res, info.error);
  }
  res.json(info);
});

app.get("/api/leads/:name", (req, res) => {
  const p = leadFile(req.params.name);
  let parsed;
  try {
    parsed = readLeads(p);
  } catch (e) {
    return err(res, e.message);
  }
  const { leads, problems } = parsed;
  const done = contacted();
  const reasons = {};
  for (const pr of problems) {
    const r = pr.split(": ").slice(1).join(": ") || pr;
    reasons[r] = (reasons[r] || 0) + 1;
  }
  res.json({
    name: path.basename(p), usable: leads.length, skipped: problems.length, reasons,
    leads: leads.map((l) => ({
      business: l.business_name, email: l.email, website: l.website, domain: host(l.website),
      category: l.category, city: l.city,
      contacted: done.emails.has(l.email) || done.hosts.has(host(l.website)),
    })),
  });
});

app.delete("/api/leads/:name", (req, res) => {
  fs.rmSync(leadFile(req.params.name));
  res.json({ ok: true });
});

// ── templates ──────────────────────────────────────────────────────────────────
function sampleAudit(name) {
  const [score, f, r, s] = { low: [34, 52, 28, 22], medium: [62, 74, 58, 55], high: [81, 88, 79, 77] }[name];
  return {
    website: "https://www.brightsmiledental.com", score, findability: f, readability: r, selectability: s,
    seo_score: f, pages_analyzed: 12, issues: Array.from({ length: 9 }, (_, i) => ({ title: `Issue ${i}`, fix: "", severity: "medium" })),
    strengths: [], business_name: "", from_cache: true,
  };
}
const sampleContext = (cfg, name) =>
  buildContext(cfg, "Bright Smile Dental", "brightsmiledental.com", "https://www.brightsmiledental.com",
    { city: "Miami", category: "Dentist" }, sampleAudit(name));

app.get("/api/templates", (req, res) => {
  const b = loadConfig().score_bands;
  const ranges = { low: `below ${b.low_below}`, medium: `${b.low_below}–${b.high_from - 1}`, high: `${b.high_from} and above` };
  const out = {};
  for (const t of TEMPLATES) {
    const [subject, body] = splitTemplate(fs.readFileSync(path.join(TEMPLATE_DIR, `${t}.html`), "utf8"));
    out[t] = { subject, body: body.replace(/^\n+|\n+$/g, ""), range: ranges[t] };
  }
  res.json(out);
});

app.put("/api/templates/:name", (req, res) => {
  const name = req.params.name;
  if (!TEMPLATES.includes(name)) throw new HttpError(404, "Unknown template");
  const data = req.body || {};
  const text = `Subject: ${String(data.subject || "").trim()}\n---\n${String(data.body || "").trim()}\n`;
  try {
    renderText(text, sampleContext(loadConfig(), name));
  } catch (e) {
    return err(res, `Template has an error, not saved: ${e.message}`);
  }
  fs.writeFileSync(path.join(TEMPLATE_DIR, `${name}.html`), text);
  res.json({ ok: true });
});

app.post("/api/templates/:name/preview", wrap(async (req, res) => {
  const name = req.params.name;
  if (!TEMPLATES.includes(name)) throw new HttpError(404, "Unknown template");
  const data = req.body || {};
  const cfg = loadConfig();
  const audit = sampleAudit(name);
  const ctx = sampleContext(cfg, name);
  try {
    const img = await buildScorecard(path.join(IMAGES, `_sample_${name}.png`), "Bright Smile Dental", "brightsmiledental.com",
      audit.score, { findability: audit.findability, readability: audit.readability, selectability: audit.selectability },
      audit.issues.length, cfg.company.name);
    const uri = "data:image/png;base64," + fs.readFileSync(img).toString("base64");
    ctx.score_image = safe(`<img src="${uri}" width="528" style="display:block;width:100%;max-width:528px;height:auto;border:0;" alt="score card">`);
  } catch (e) {
    ctx.score_image = safe(`<p style="color:#a15c07">Score picture unavailable: ${e.message}</p>`);
  }
  try {
    const [subject, html] = renderText(`Subject: ${data.subject || ""}\n---\n${data.body || ""}`, ctx);
    res.json({ subject, html, score: audit.score });
  } catch (e) {
    err(res, e.message);
  }
}));

// ── sent emails ────────────────────────────────────────────────────────────────
app.get("/api/emails", (req, res) => {
  const out = readLog().map((r, i) => ({
    id: i,
    ...Object.fromEntries(["time", "email", "website", "business_name", "score", "template", "status", "note"].map((k) => [k, r[k] || ""])),
    domain: host(r.website || ""),
    has_copy: Boolean(r.email_file),
  }));
  res.json(out.reverse());
});

app.get("/api/emails/:i/html", (req, res) => {
  const i = Number(req.params.i);
  const rows = readLog();
  if (!Number.isInteger(i) || i < 0 || i >= rows.length || !rows[i].email_file) throw new HttpError(404, "No saved copy of this email.");
  const p = path.resolve(STORAGE, rows[i].email_file);
  if (path.dirname(p) !== path.resolve(EMAILS) || !fs.existsSync(p)) throw new HttpError(404, "Saved copy is missing.");
  res.type("html").send(fs.readFileSync(p, "utf8"));
});

// ── campaign runs ──────────────────────────────────────────────────────────────
let RUN = { running: false };
let STOP = new Stopper();
const now = () => Date.now() / 1000;
const STAGE_LABEL = { auditing: "Auditing", audited: "Scored", sending: "Sending", sent: "Sent", previewed: "Preview saved", failed: "Failed" };

function runSnapshot(brief = false) {
  const snap = { ...RUN };
  if (brief) {
    delete snap.leads;
    delete snap.log;
  } else {
    snap.leads = (RUN.leads || []).map((l) => ({ ...l }));
    snap.log = (RUN.log || []).slice(-200);
  }
  return snap;
}

function onEvent(e) {
  const t = e.type;
  if (t === "log") RUN.log.push({ time: now(), level: e.level, text: e.text });
  else if (t === "start") {
    RUN.total = e.total;
    RUN.leads = e.leads.map((l) => ({ ...l, stage: "queued" }));
  } else if (t === "lead") {
    const idx = e.index - 1;
    if (RUN.leads[idx]) {
      const { type, index, ...rest } = e;
      Object.assign(RUN.leads[idx], rest);
    }
    RUN.current = idx;
    RUN.waiting_until = null;
    const detail =
      (e.score != null && e.stage === "audited" ? ` · ${e.score}/100 → ${e.template}` : "") +
      (e.note && e.stage === "failed" ? ` · ${e.note}` : "");
    RUN.log.push({ time: now(), level: e.stage === "failed" ? "error" : "info", text: `${STAGE_LABEL[e.stage] || e.stage}: ${e.domain}${detail}` });
  } else if (t === "waiting") RUN.waiting_until = e.until;
  else if (t === "done") RUN.stats = e.stats;
}

app.get("/api/run", (req, res) => res.json(runSnapshot()));

app.post("/api/run", (req, res) => {
  if (RUN.running) return err(res, "A run is already in progress.");
  const data = req.body || {};
  if (!data.file) return err(res, "Choose a lead file.");
  const file = leadFile(data.file);
  const mode = data.mode || "preview";
  if (!["preview", "test", "send"].includes(mode)) return err(res, "Unknown mode.");
  const opts = { mode, testTo: String(data.test_to || "").trim(), limit: parseInt(data.limit, 10) || 0, refresh: Boolean(data.refresh) };
  if (mode === "test" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(opts.testTo)) return err(res, "Enter a valid email address to receive the test emails.");
  if (mode !== "preview") {
    const probs = configProblems(loadConfig());
    if (!mailboxReady(smtpEnv())) probs.push("Connect your mailbox first (Settings → Mailbox).");
    if (probs.length) return err(res, probs.join(" "));
  }
  STOP = new Stopper();
  RUN = {
    running: true, mode, file: path.basename(file), started_at: now(), total: 0, leads: [], log: [], current: null,
    waiting_until: null, stats: null, error: null, test_to: opts.testTo, stopping: false,
  };
  const stopper = STOP;
  runCampaign([file], opts, onEvent, stopper)
    .catch((e) => {
      RUN.error = e.message;
      RUN.log.push({ time: now(), level: "error", text: e.message });
    })
    .finally(() => {
      RUN.running = false;
      RUN.finished_at = now();
      RUN.waiting_until = null;
    });
  res.json(runSnapshot());
});

app.post("/api/run/stop", (req, res) => {
  STOP.stop();
  if (RUN.running) {
    RUN.stopping = true;
    RUN.log.push({ time: now(), level: "warn", text: "Stopping after the current website…" });
  }
  res.json(runSnapshot());
});

// ── errors ─────────────────────────────────────────────────────────────────────
app.use("/api", (req, res) => err(res, "Not found", 404));
// eslint-disable-next-line no-unused-vars
app.use((e, req, res, next) => {
  const code = e instanceof HttpError ? e.code : e.status || 500;
  if (code >= 500) console.error(e);
  if (req.path.startsWith("/api/")) return err(res, e.message || "Server error", code);
  res.status(code).send(e.message || "Server error");
});

app.listen(PORT, HOST, () => {
  const url = `http://${LOCAL_HOSTS.includes(HOST) ? "127.0.0.1" : HOST}:${PORT}`;
  console.log(`\n  Hashfor Email Sender is running → ${url}`);
  console.log(APP_PASSWORD ? "  Login required (APP_PASSWORD is set)." : "  Only reachable from this computer.");
  console.log("  (Press Ctrl+C to stop)\n");
  if (process.argv.includes("--open") && process.platform === "darwin") exec(`open ${url}`);
});
