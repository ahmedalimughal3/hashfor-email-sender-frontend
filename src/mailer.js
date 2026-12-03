// Renders the email templates (Jinja-style, via nunjucks) and sends them over SMTP (nodemailer).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import nunjucks from "nunjucks";
import nodemailer from "nodemailer";
import { TEMPLATE_DIR } from "./paths.js";

const htmlEnv = new nunjucks.Environment(null, { autoescape: true, throwOnUndefined: true });
const textEnv = new nunjucks.Environment(null, { autoescape: false, throwOnUndefined: true });

/** Marks HTML as safe so templates insert it as-is (like Jinja's Markup). */
export const safe = (s) => nunjucks.runtime.markSafe(s);

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** 'Subject: …' line, '---' line, HTML body → [subjectTemplate, bodyTemplate]. */
export function splitTemplate(text) {
  text = String(text).replace(/\r\n/g, "\n");
  const i = text.indexOf("\n---\n");
  const head = i >= 0 ? text.slice(0, i) : "";
  if (i < 0 || !head.toLowerCase().startsWith("subject:")) {
    throw new Error("A template must start with 'Subject: ...' then a line with '---'");
  }
  return [head.slice(head.indexOf(":") + 1).trim(), text.slice(i + 5)];
}

/** Renders template text → [subject, fullHtml]. The body is placed inside templates/_layout.html. */
export function renderText(text, ctx) {
  const [head, body] = splitTemplate(text);
  const subject = textEnv.renderString(head, ctx).split(/\s+/).filter(Boolean).join(" ");
  let content = htmlEnv.renderString(body, ctx).trim();
  const layout = path.join(TEMPLATE_DIR, "_layout.html");
  if (fs.existsSync(layout)) {
    content = htmlEnv.renderString(fs.readFileSync(layout, "utf8"), { ...ctx, content: safe(content), subject });
  }
  return [subject, content];
}

/** Renders templates/<name>.html → [subject, fullHtml]. */
export function render(name, ctx) {
  const file = path.join(TEMPLATE_DIR, `${name}.html`);
  try {
    return renderText(fs.readFileSync(file, "utf8"), ctx);
  } catch (e) {
    throw new Error(`templates/${name}.html: ${e.message}`);
  }
}

const unescapeHtml = (s) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rarr: "→", middot: "·", mdash: "—", ndash: "–" };
    if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return named[e.toLowerCase()] ?? m;
  });

/** Plain-text version of the email (sent alongside the HTML). */
export function htmlToText(body) {
  let t = body.replace(/<head[\s\S]*?<\/head>|<!--[\s\S]*?-->/gi, "");
  t = t.replace(/<a [^>]*href="mailto:[^"]*"[^>]*>([\s\S]*?)<\/a>/g, "$1");
  t = t.replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, "$2 ($1)");
  t = t.replace(/<li[^>]*>/g, "- ").replace(/<br\s*\/?>\s*/g, "\n").replace(/<\/(p|ul|li|tr|div)>/g, "\n");
  t = unescapeHtml(t.replace(/<[^>]+>/g, "")).replace(/[ \t]+/g, " ");
  return t.split("\n").map((l) => l.trim()).join("\n").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
}

export const IMAGE_CID = "scorecard";

/** Builds the nodemailer message object. The score image is embedded inline as cid:scorecard. */
export function buildMessage(sender, to, subject, html, imagePath = null) {
  const unsub = sender.reply_to || sender.email;
  return {
    from: { name: sender.name, address: sender.email },
    to,
    subject,
    ...(sender.reply_to ? { replyTo: sender.reply_to } : {}),
    headers: { "List-Unsubscribe": `<mailto:${unsub}?subject=unsubscribe>` },
    messageId: `<${crypto.randomUUID()}@${sender.email.split("@").pop()}>`,
    text: htmlToText(html),
    html,
    attachments: imagePath
      ? [{ filename: path.basename(imagePath), path: imagePath, cid: IMAGE_CID, contentDisposition: "inline" }]
      : [],
  };
}

/** SMTP settings from the environment (.env or the host's environment variables). */
export function smtpSettings(env = process.env) {
  return {
    host: env.SMTP_HOST || "",
    port: parseInt(env.SMTP_PORT || "587", 10) || 587,
    user: env.SMTP_USER || "",
    password: (env.SMTP_PASSWORD || "").replace(/\s+/g, ""),
  };
}

export function createTransport({ host, port, user, password }, { pool = false, timeout = 60000 } = {}) {
  return nodemailer.createTransport({
    host, port,
    secure: port === 465, // SSL on 465, STARTTLS on 587/25
    requireTLS: port !== 465,
    auth: { user, pass: password },
    pool, maxConnections: 1,
    connectionTimeout: timeout, greetingTimeout: timeout, socketTimeout: timeout,
  });
}

/** True for "wrong username/password"-type failures. */
export const isAuthError = (e) => e?.code === "EAUTH" || /auth|535|534|username and password/i.test(e?.message || "");

export class Mailer {
  constructor(env = process.env) {
    this.cfg = smtpSettings(env);
    const missing = Object.entries({ SMTP_HOST: this.cfg.host, SMTP_USER: this.cfg.user, SMTP_PASSWORD: this.cfg.password })
      .filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) throw new Error(`Missing mailbox settings: ${missing.join(", ")} (Settings → Mailbox)`);
    this.transport = createTransport(this.cfg, { pool: true });
  }

  /** Logs in once up front so a wrong password stops the run before any audit is wasted. */
  connect() {
    return this.transport.verify();
  }

  async send(msg) {
    try {
      return await this.transport.sendMail(msg);
    } catch (e) {
      if (isAuthError(e)) throw e;
      return this.transport.sendMail(msg); // retry once (servers drop idle connections)
    }
  }

  close() {
    this.transport.close();
  }
}
