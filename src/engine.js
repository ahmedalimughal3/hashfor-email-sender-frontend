// Campaign engine shared by cli.js (command line) and server.js (web app).
//
// leads CSV → Hashfor audit → pick template by score → score-card image → email → log
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { parse } from "csv-parse/sync";
import { AuditError, auditWebsite } from "./audit.js";
import { readLeads } from "./leads.js";
import { Mailer, buildMessage, esc, isAuthError, render, safe } from "./mailer.js";
import { buildScorecard } from "./scorecard.js";
import { CONFIG, DO_NOT_CONTACT, EMAILS, ENV_FILE, IMAGES, LOG, rel } from "./paths.js";

export const LOG_FIELDS = ["time", "email", "website", "business_name", "score", "template", "status", "note", "email_file"];

export const LOGIN_HELP =
  "Email login failed. Check the mailbox address and password in Settings. Gmail and Google Workspace " +
  "need a 16-letter App Password (Google Account → Security → 2-Step Verification → App passwords), " +
  "not your normal password.";

// ── .env & config ──────────────────────────────────────────────────────────────
export function readEnvFile() {
  const out = {};
  if (!fs.existsSync(ENV_FILE)) return out;
  for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

/** Settings saved in the app (.env) win over the host's environment variables, like before. */
export function effectiveEnv() {
  const file = readEnvFile();
  for (const [k, v] of Object.entries(file)) if (v !== "") process.env[k] = v;
  return process.env;
}

export function loadConfig() {
  effectiveEnv();
  return YAML.parse(fs.readFileSync(CONFIG, "utf8"));
}

export function configProblems(cfg) {
  const probs = [];
  const email = String(cfg.sender?.email || "");
  if (email.includes("yourdomain.com") || !email.trim()) probs.push("Sender email is not set (Settings → Sender).");
  if (String(cfg.company?.address || "").includes("Your street")) probs.push("Company address still has the placeholder text.");
  return probs;
}

export function pickTemplate(score, bands) {
  if (score < bands.low_below) return "low";
  if (score < bands.high_from) return "medium";
  return "high";
}

export function host(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// ── log ────────────────────────────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, "0");
const localIso = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const csvCell = (v) => {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvLine = (row) => LOG_FIELDS.map((k) => csvCell(row[k])).join(",") + "\r\n";

export function readLog() {
  if (!fs.existsSync(LOG)) return [];
  const rows = parse(fs.readFileSync(LOG, "utf8"), { columns: true, skip_empty_lines: true, relax_column_count: true });
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k).map(([k, v]) => [k, v ?? ""])));
}

/** Older logs have fewer columns; rewrite them with the current header. */
function migrateLogHeader() {
  if (!fs.existsSync(LOG)) return;
  const first = fs.readFileSync(LOG, "utf8").split(/\r?\n/)[0];
  if (first === LOG_FIELDS.join(",")) return;
  const rows = readLog();
  fs.writeFileSync(LOG, LOG_FIELDS.join(",") + "\r\n" + rows.map(csvLine).join(""));
}

export function writeLog(row) {
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  migrateLogHeader();
  const full = { time: localIso(), ...row };
  if (!fs.existsSync(LOG)) fs.writeFileSync(LOG, LOG_FIELDS.join(",") + "\r\n");
  fs.appendFileSync(LOG, csvLine(full)); // sync write → no interleaving between concurrent writers
  return full;
}

export function blockedSet() {
  if (!fs.existsSync(DO_NOT_CONTACT)) return new Set();
  return new Set(
    fs.readFileSync(DO_NOT_CONTACT, "utf8").split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith("#")),
  );
}

export function contacted() {
  const sent = readLog().filter((r) => r.status === "sent");
  return { emails: new Set(sent.map((r) => r.email.toLowerCase())), hosts: new Set(sent.map((r) => host(r.website))) };
}

export function sentToday() {
  const today = localIso().slice(0, 10);
  return readLog().filter((r) => r.status === "sent" && r.time.startsWith(today)).length;
}

// ── building one email ─────────────────────────────────────────────────────────
export function buildContext(cfg, business, domain, website, lead, audit) {
  const companySite = cfg.company.website;
  const first = lead.contact_name ? lead.contact_name.trim().split(/\s+/)[0] : "";
  const replyTo = cfg.sender.reply_to || cfg.sender.email;
  const replyLink =
    "mailto:" + replyTo +
    "?subject=" + encodeURIComponent(`YES - free fix plan for ${domain}`) +
    "&body=" + encodeURIComponent("YES, please send the free fix plan.");
  return {
    greeting: first ? `Hi ${first}` : `Hi ${business} team`,
    business_name: business, contact_name: lead.contact_name || "", first_name: first,
    website, domain, city: lead.city || "", category: (lead.category || "").toLowerCase(),
    score: audit.score, findability: audit.findability, readability: audit.readability,
    selectability: audit.selectability, seo_score: audit.seo_score,
    top_issues: audit.issues, issue_count: audit.issues.length, pages_analyzed: audit.pages_analyzed,
    sender_name: cfg.sender.name, company_name: cfg.company.name,
    company_website: companySite,
    company_website_display: companySite.split("//").pop().replace(/\/+$/, ""),
    company_address: String(cfg.company.address || "").trim(),
    reply_link: replyLink,
    cta_button: safe(
      '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0 0;">' +
        '<tr><td style="border-radius:999px;background:#2f3e46;">' +
        `<a href="${esc(replyLink)}" style="display:inline-block;padding:13px 28px;border-radius:999px;` +
        "font-family:Poppins,'Avenir Next','Helvetica Neue',Arial,sans-serif;font-size:15px;" +
        'font-weight:600;color:#ffffff;text-decoration:none;">Get my free fix plan &rarr;</a>' +
        "</td></tr></table>",
    ),
    score_image: "",
  };
}

/** Simple score table, used only if the picture can't be drawn. */
function scoreTable(audit) {
  const row = (label, v) =>
    `<tr><td style="padding:6px 0;color:#2f3e46;">${label}</td><td align="right" style="padding:6px 0;color:#354f52;"><b>${v}/100</b></td></tr>`;
  return safe(
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" ' +
      'style="border:1px solid #e5e7eb;border-radius:12px;padding:14px 18px;font-size:14px;">' +
      row("Overall AI visibility", audit.score) + row("Findability (SEO)", audit.findability) +
      row("Readability (AEO)", audit.readability) + row("Selectability (GEO)", audit.selectability) + "</table>",
  );
}

/** Returns { msg, subject, template, viewable } — viewable has the image inlined for the app's preview. */
export async function buildEmail(cfg, to, business, domain, website, lead, audit, { onWarn } = {}) {
  const s = cfg.sending;
  const template = pickTemplate(audit.score, cfg.score_bands);
  const ctx = buildContext(cfg, business, domain, website, lead, audit);
  let image = null;
  if (s.score_image !== false) {
    try {
      image = await buildScorecard(
        path.join(IMAGES, `${domain}.png`), business, domain, audit.score,
        { findability: audit.findability, readability: audit.readability, selectability: audit.selectability },
        audit.issues.length, cfg.company.name,
      );
      ctx.score_image = safe(
        `<a href="${esc(ctx.reply_link)}" style="text-decoration:none;">` +
          '<img src="cid:scorecard" width="528" style="display:block;width:100%;max-width:528px;' +
          `height:auto;border:0;" alt="${esc(business)}: AI visibility score ${audit.score}/100"></a>`,
      );
    } catch (e) {
      onWarn?.(`Score picture failed (${e.message}); using a score table instead.`);
      ctx.score_image = scoreTable(audit);
    }
  }
  const [subject, body] = render(template, ctx);
  const msg = buildMessage(cfg.sender, to, subject, body, image);
  const viewable = image
    ? body.replace("cid:scorecard", "data:image/png;base64," + fs.readFileSync(image).toString("base64"))
    : body;
  return { msg, subject, template, viewable };
}

/** Saves the email as a standalone HTML file; returns its storage-relative path. */
export function saveCopy(domain, to, subject, viewable, status) {
  fs.mkdirSync(EMAILS, { recursive: true });
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const file = path.join(EMAILS, `${stamp}_${domain.toLowerCase().replace(/[^a-z0-9.-]/g, "_")}.html`);
  fs.writeFileSync(file, `<!-- to: ${esc(to)} | subject: ${esc(subject)} | status: ${status} -->\n` + viewable);
  return rel(file);
}

// ── a whole run ────────────────────────────────────────────────────────────────
/** Stop signal: stop() ends the run after the current lead (or right away during a wait). */
export class Stopper {
  stopped = false;
  #wake = null;
  stop() {
    this.stopped = true;
    this.#wake?.();
  }
  /** Waits ms; resolves true if stopped meanwhile. */
  wait(ms) {
    if (this.stopped) return Promise.resolve(true);
    return new Promise((resolve) => {
      const t = setTimeout(() => ((this.#wake = null), resolve(false)), ms);
      this.#wake = () => (clearTimeout(t), (this.#wake = null), resolve(true));
    });
  }
}

const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

/**
 * Runs a campaign. opts = { mode: "preview"|"test"|"send", testTo, limit, refresh }.
 * `emit` receives progress events; `stop` (a Stopper) ends it early. Throws Error for setup problems.
 */
export async function runCampaign(csvPaths, opts, emit = () => {}, stop = new Stopper()) {
  const cfg = loadConfig();
  const mode = opts.mode || "preview";
  const sending = mode === "send" || mode === "test";
  const stats = { sent: 0, previewed: 0, failed: 0, skipped: 0, total: 0 };
  const say = (text, level = "info") => emit({ type: "log", level, text });

  if (mode === "test" && !opts.testTo) throw new Error("Enter the address the test emails should go to.");
  if (sending) {
    const probs = configProblems(cfg);
    if (probs.length) throw new Error(probs.join(" "));
  }

  let leads = [];
  for (const p of csvPaths) {
    if (!fs.existsSync(p)) throw new Error(`File not found: ${p}`);
    const { leads: found, problems } = readLeads(p);
    say(`${path.basename(p)}: ${found.length} usable leads` + (problems.length ? `, ${problems.length} rows skipped` : ""));
    const reasons = {};
    for (const pr of problems) {
      const r = pr.split(": ").slice(1).join(": ") || pr;
      reasons[r] = (reasons[r] || 0) + 1;
    }
    for (const [reason, n] of Object.entries(reasons)) say(`${n} × ${reason}`, "muted");
    leads = leads.concat(found);
  }

  const done = contacted();
  const blocked = blockedSet();
  let queue = [];
  for (const lead of leads) {
    if (blocked.has(lead.email) || blocked.has(host(lead.website)) || blocked.has(lead.email.split("@").pop())) {
      say(`Skipped ${lead.email}: on do-not-contact list`, "muted");
      stats.skipped++;
      continue;
    }
    if (mode === "send" && cfg.sending.skip_already_contacted &&
        (done.emails.has(lead.email) || done.hosts.has(host(lead.website)))) {
      say(`Skipped ${lead.email}: already contacted`, "muted");
      stats.skipped++;
      continue;
    }
    queue.push(lead);
  }
  if (opts.limit) queue = queue.slice(0, opts.limit);
  if (mode === "send") {
    const room = Math.max(0, cfg.sending.daily_limit - sentToday());
    if (queue.length > room) {
      say(`Daily limit reached soon: sending ${room} now. Run again tomorrow for the rest.`, "warn");
      queue = queue.slice(0, room);
    }
  }

  stats.total = queue.length;
  emit({
    type: "start", mode, total: queue.length,
    leads: queue.map((l) => ({ email: l.email, domain: host(l.website), business: l.business_name })),
  });
  if (!queue.length) {
    say("Nothing to process.", "warn");
    emit({ type: "done", stats });
    return stats;
  }

  let mailer = null;
  if (sending) {
    mailer = new Mailer(process.env);
    try {
      await mailer.connect();
    } catch (e) {
      mailer.close();
      throw new Error(isAuthError(e) ? LOGIN_HELP : `Couldn't connect to the mailbox: ${e.message}`);
    }
  }

  const a = cfg.audit, s = cfg.sending;
  try {
    for (let n = 1; n <= queue.length; n++) {
      const lead = queue[n - 1];
      if (stop.stopped) {
        say("Stopped. Leads not reached yet can be processed in a later run.", "warn");
        break;
      }
      const domain = host(lead.website);
      const base = { type: "lead", index: n, email: lead.email, domain };
      emit({ ...base, stage: "auditing" });
      const t0 = Date.now();
      let audit;
      try {
        audit = await auditWebsite(lead.website, {
          maxPages: a.max_pages, timeoutMinutes: a.timeout_minutes, retries: a.retries, useCache: !opts.refresh,
        });
      } catch (e) {
        if (!(e instanceof AuditError)) e = new AuditError(e.message);
        writeLog({ email: lead.email, website: lead.website, business_name: lead.business_name, status: "audit_failed", note: e.message.slice(0, 300) });
        emit({ ...base, stage: "failed", note: `Audit failed: ${e.message}` });
        stats.failed++;
        continue;
      }
      const took = audit.from_cache ? "cached" : `${Math.round((Date.now() - t0) / 1000)}s`;
      const business = lead.business_name || audit.business_name ||
        domain.split(".")[0].replace(/^./, (c) => c.toUpperCase());
      const to = mode === "test" ? opts.testTo : lead.email;
      const { msg, subject, template, viewable } = await buildEmail(
        cfg, to, business, domain, lead.website,
        { contact_name: lead.contact_name, city: lead.city, category: lead.category }, audit,
        { onWarn: (t) => say(t, "warn") },
      );
      emit({ ...base, stage: "audited", score: audit.score, template, note: `audit ${took}` });
      const row = { email: lead.email, website: lead.website, business_name: business, score: audit.score, template };

      if (!sending) {
        const copy = saveCopy(domain, lead.email, subject, viewable, "previewed");
        writeLog({ ...row, status: "previewed", email_file: copy });
        stats.previewed++;
        emit({ ...base, stage: "previewed", score: audit.score, template, subject });
        continue;
      }

      emit({ ...base, stage: "sending", score: audit.score, template });
      try {
        await mailer.send(msg);
      } catch (e) {
        writeLog({ ...row, status: "send_failed", note: e.message.slice(0, 300) });
        stats.failed++;
        emit({ ...base, stage: "failed", score: audit.score, template, note: `Send failed: ${e.message}` });
        continue;
      }
      const status = mode === "send" ? "sent" : "test_sent";
      const copy = saveCopy(domain, to, subject, viewable, status);
      writeLog({ ...row, status, note: mode === "send" ? "" : `test copy to ${to}`, email_file: copy });
      stats.sent++;
      emit({ ...base, stage: "sent", score: audit.score, template, subject, to });

      if (n < queue.length && !stop.stopped) {
        const wait = randInt(s.delay_seconds_min, s.delay_seconds_max);
        emit({ type: "waiting", seconds: wait, until: Date.now() / 1000 + wait });
        if (await stop.wait(wait * 1000)) {
          say("Stopped during the wait between emails.", "warn");
          break;
        }
      }
    }
  } finally {
    mailer?.close();
  }

  emit({ type: "done", stats });
  return stats;
}
