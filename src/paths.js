// Where everything lives.
//
// Code, the web UI and the default templates/config ship with the app (APP_DIR).
// Everything the app writes (settings, .env, logs, leads, audits, saved emails, edited templates) lives in
// STORAGE_DIR, which defaults to the app folder. On a host with a persistent disk (Render, Railway, a VPS
// volume…) set STORAGE_DIR to the disk's mount path so nothing is lost when the app redeploys.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const STORAGE = path.resolve(process.env.STORAGE_DIR || APP_DIR);

export const CONFIG = path.join(STORAGE, "config.yaml");
export const ENV_FILE = path.join(STORAGE, ".env");
export const DATA = path.join(STORAGE, "data");
export const LOG = path.join(DATA, "sent_log.csv");
export const DO_NOT_CONTACT = path.join(DATA, "do_not_contact.txt");
export const AUDIT_CACHE = path.join(DATA, "audits");
export const LEADS = path.join(STORAGE, "leads");
export const OUT = path.join(STORAGE, "output");
export const EMAILS = path.join(OUT, "emails");
export const IMAGES = path.join(OUT, "images");
export const TEMPLATE_DIR = path.join(STORAGE, "templates");
export const UI_DIR = path.join(APP_DIR, "ui");
export const ASSETS = path.join(APP_DIR, "assets");

/** First start with a separate STORAGE_DIR: copy the default config and templates there. */
export function ensureStorage() {
  for (const d of [DATA, LEADS, EMAILS, IMAGES, AUDIT_CACHE, TEMPLATE_DIR]) fs.mkdirSync(d, { recursive: true });
  if (STORAGE === APP_DIR) return;
  const cfgDefault = path.join(APP_DIR, "config.yaml");
  if (!fs.existsSync(CONFIG) && fs.existsSync(cfgDefault)) fs.copyFileSync(cfgDefault, CONFIG);
  const tplDefault = path.join(APP_DIR, "templates");
  for (const f of fs.existsSync(tplDefault) ? fs.readdirSync(tplDefault) : []) {
    const dest = path.join(TEMPLATE_DIR, f);
    if (!fs.existsSync(dest)) fs.copyFileSync(path.join(tplDefault, f), dest);
  }
}

/** Project-relative path stored in the log (same format as before: output/emails/…). */
export const rel = (p) => path.relative(STORAGE, p).split(path.sep).join("/");
