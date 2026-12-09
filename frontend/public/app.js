// Hashfor Email Sender: browser UI (hash-routed single page). Loaded by app/page.js.
/* ───────────────────────── helpers ───────────────────────── */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const icon = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
  x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
};
async function api(path, opts = {}) {
  const o = {...opts};
  if (o.json !== undefined) { o.body = JSON.stringify(o.json); o.headers = {"Content-Type": "application/json"}; delete o.json; }
  const res = await fetch(path, o);
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("json") ? await res.json() : await res.text();
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}
function toast(msg, err = false) {
  const t = document.createElement("div");
  t.className = "toast" + (err ? " err" : "");
  t.textContent = msg;
  $("#toasts").appendChild(t);
  setTimeout(() => t.remove(), err ? 7000 : 3800);
}
const band = s => s === "" || s == null ? "" : (+s < STATE.bands.low_below ? "low" : +s < STATE.bands.high_from ? "medium" : "high");
const fmtTime = iso => { if (!iso) return ""; const d = new Date(iso); return d.toLocaleDateString(undefined, {month: "short", day: "numeric"}) + ", " + d.toLocaleTimeString(undefined, {hour: "2-digit", minute: "2-digit"}); };
const STATUS_LABEL = {sent: "Sent", test_sent: "Test", previewed: "Preview", audit_failed: "Audit failed", send_failed: "Send failed"};
const STAGE_LABEL = {queued: "Waiting", auditing: "Auditing…", audited: "Scored", sending: "Sending…", sent: "Sent", previewed: "Preview saved", failed: "Failed"};
const TPL_LABEL = {low: "Low", medium: "Medium", high: "High"};
function closeOverlays() { $("#drawer").classList.remove("on"); $("#modal").classList.remove("on"); $("#scrim").classList.remove("on"); }
document.addEventListener("keydown", e => { if (e.key === "Escape") closeOverlays(); });
function confirmBox(title, html, okLabel, danger = false) {
  return new Promise(res => {
    const m = $("#modal");
    m.innerHTML = `<h3>${esc(title)}</h3><div class="muted" style="margin-bottom:20px">${html}</div>
      <div class="row" style="justify-content:flex-end"><button class="btn" id="m-no">Cancel</button>
      <button class="btn ${danger ? "danger" : "primary"}" id="m-ok">${esc(okLabel)}</button></div>`;
    m.classList.add("on"); $("#scrim").classList.add("on");
    const done = v => { closeOverlays(); res(v); };
    $("#m-ok").onclick = () => done(true); $("#m-no").onclick = () => done(false);
  });
}

/* ───────────────────────── state & routing ───────────────────────── */
const STATE = {bands: {low_below: 50, high_from: 70}, run: null, overview: null, page: null};
const PAGES = {dashboard: pageDashboard, campaign: pageCampaign, leads: pageLeads, emails: pageEmails, templates: pageTemplates, settings: pageSettings};
let leaveGuard = null;
async function route() {
  const p = (location.hash.replace(/^#\/?/, "").split("?")[0]) || "dashboard";
  const page = PAGES[p] ? p : "dashboard";
  if (leaveGuard && STATE.page !== page && !(await leaveGuard())) { history.replaceState(null, "", "#/" + STATE.page); return; }
  leaveGuard = null;
  STATE.page = page;
  $$("#nav a").forEach(a => a.classList.toggle("on", a.dataset.p === page));
  $("#main").innerHTML = "";
  closeOverlays();
  await PAGES[page]();
}
window.addEventListener("hashchange", route);

function header(title, sub, actions = "") {
  return `<div class="top"><div><h1>${esc(title)}</h1><p>${sub}</p></div><div class="row">${actions}</div></div>`;
}

/* ───────────────────────── live run polling ───────────────────────── */
let pollTimer = null, wasRunning = false;
async function poll() {
  try {
    const r = await api("/api/run");
    STATE.run = r;
    const running = !!r.running;
    $("#live-dot").classList.toggle("pulse", running);
    const done = (r.leads || []).filter(l => ["sent", "previewed", "failed"].includes(l.stage)).length;
    $("#live-text").textContent = running ? (r.stopping ? "Stopping…" : `Running · ${done}/${r.total || 0}`) : "No campaign running";
    if (STATE.page === "campaign") renderRunPanel();
    if (wasRunning && !running) { refreshCounts(); if (STATE.page === "dashboard") pageDashboard(); toast(r.error ? "Run stopped: " + r.error : "Campaign run finished.", !!r.error); }
    wasRunning = running;
  } catch (e) { /* server restarting */ }
  clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, STATE.run && STATE.run.running ? 1000 : 4000);
}
async function refreshCounts() {
  try {
    const o = await api("/api/overview");
    STATE.overview = o;
    $("#nav-sent").textContent = o.sent_total || "";
    $("#nav-leads").textContent = o.lead_files || "";
    $("#side-sender").textContent = o.sender && !o.sender.includes("yourdomain") ? o.sender : "Not set";
  } catch (e) {}
}

/* ───────────────────────── Dashboard ───────────────────────── */
async function pageDashboard() {
  const main = $("#main");
  main.innerHTML = header("Dashboard", "Your outreach at a glance.",
    `<a class="btn primary lg" href="#/campaign">${icon.play}Start a campaign</a>`) + `<div class="skeleton" style="height:220px;border-radius:18px"></div>`;
  let o, emails;
  try { [o, emails] = await Promise.all([api("/api/overview"), api("/api/emails")]); }
  catch (e) { main.innerHTML += `<div class="notice">${esc(e.message)}</div>`; return; }
  if (STATE.page !== "dashboard") return;
  STATE.overview = o;
  const pct = o.daily_limit ? Math.min(100, Math.round(o.sent_today / o.daily_limit * 100)) : 0;
  const C = 2 * Math.PI * 64;
  const totalT = Object.values(o.by_template).reduce((a, b) => a + b, 0) || 1;
  const todo = o.checks.filter(c => !c.ok);
  const recent = emails.filter(e => e.status !== "previewed").slice(0, 6);
  main.innerHTML = header("Dashboard", "Your outreach at a glance.",
    `<a class="btn primary lg" href="#/campaign">${icon.play}Start a campaign</a>`) + `
  <div class="hero">
    <div class="row" style="align-items:flex-start;gap:28px;flex-wrap:wrap">
      <div style="flex:1;min-width:260px">
        <div class="lbl">Overview</div>
        <h2>AI visibility outreach</h2>
        <div class="big">${o.sent_total}<small>emails sent</small></div>
        <div class="row" style="margin-top:16px;flex-wrap:wrap;gap:8px">
          <span class="pill"><span class="dot" style="background:${o.run && o.run.running ? "#aae6be" : "rgba(255,255,255,.6)"}"></span>${o.run && o.run.running ? "Campaign running" : "Ready to send"}</span>
          <span class="pill">Sending from ${esc(o.sender && !o.sender.includes("yourdomain") ? o.sender : "— not set")}</span>
        </div>
      </div>
      <div class="ring">
        <svg viewBox="0 0 150 150"><circle cx="75" cy="75" r="64" fill="rgba(255,255,255,.06)" stroke="rgba(255,255,255,.18)" stroke-width="13"/>
        <circle cx="75" cy="75" r="64" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round" stroke-dasharray="${C * pct / 100} ${C}"/></svg>
        <div class="c"><b>${o.sent_today}</b><span>of ${o.daily_limit} today</span></div>
      </div>
    </div>
    <div class="hero-tiles">
      <div class="hero-tile"><span>Average score</span><b>${o.avg_score ?? "–"}</b>${o.avg_score != null ? '<span style="display:inline;margin-left:4px">/100</span>' : ""}</div>
      <div class="hero-tile"><span>Test emails</span><b>${o.tests}</b></div>
      <div class="hero-tile"><span>Previews</span><b>${o.previewed}</b></div>
      <div class="hero-tile"><span>Failed</span><b>${o.failed}</b></div>
    </div>
  </div>
  <div class="grid g3" style="margin-top:18px">
    <div class="card">
      <div class="card-h"><h3>${todo.length ? "Finish setting up" : "Setup complete"}</h3><span class="chip ${todo.length ? "medium" : "high"}">${o.checks.length - todo.length}/${o.checks.length}</span></div>
      <div class="card-b">${o.checks.map(c => `<div class="check"><span class="ic ${c.ok ? "ok" : "no"}">${c.ok ? icon.check : icon.warn}</span>
        <span style="flex:1">${esc(c.label)}</span>${c.ok ? "" : `<a class="btn sm" href="#/${{mailbox: "settings", sender: "settings", leads: "leads", templates: "templates"}[c.key]}">Fix</a>`}</div>`).join("")}</div>
    </div>
    <div class="card">
      <div class="card-h"><h3>Template mix</h3><span class="muted small">emails sent</span></div>
      <div class="card-b">${["low", "medium", "high"].map(t => `
        <div style="margin-bottom:16px"><div class="row" style="margin-bottom:6px"><span class="chip ${t}">${TPL_LABEL[t]}</span>
        <span class="muted small">${t === "low" ? "score below " + STATE.bands.low_below : t === "medium" ? STATE.bands.low_below + "–" + (STATE.bands.high_from - 1) : STATE.bands.high_from + "+"}</span><span class="spacer"></span><b>${o.by_template[t]}</b></div>
        <div class="bar"><i style="width:${o.by_template[t] / totalT * 100}%;background:var(--${t === "medium" ? "med" : t})"></i></div></div>`).join("")}
      </div>
    </div>
    <div class="card">
      <div class="card-h"><h3>Recent emails</h3><a class="small" href="#/emails">View all</a></div>
      ${recent.length ? `<table class="tbl">${recent.map(e => `<tr class="click" data-id="${e.id}"><td><div class="t-main">${esc(e.business_name || e.domain)}</div><div class="t-sub">${fmtTime(e.time)}</div></td>
        <td style="text-align:right">${e.score ? `<span class="score ${band(e.score)}">${e.score}</span>` : `<span class="chip ${e.status}">${STATUS_LABEL[e.status] || e.status}</span>`}</td></tr>`).join("")}</table>`
        : `<div class="empty">${icon.mail}<div>No emails sent yet.</div></div>`}
    </div>
  </div>`;
  $$("tr[data-id]", main).forEach(tr => tr.onclick = () => openEmail(+tr.dataset.id, emails.find(x => x.id === +tr.dataset.id)));
}

/* ───────────────────────── Campaign ───────────────────────── */
const RUNFORM = {file: "", mode: "preview", test_to: "", limit: "", refresh: false};
async function pageCampaign() {
  const main = $("#main");
  let files = [];
  try { files = await api("/api/leads"); } catch (e) {}
  if (STATE.page !== "campaign") return;
  files = files.filter(f => !f.error);
  if (!RUNFORM.file || !files.find(f => f.name === RUNFORM.file)) RUNFORM.file = files[0]?.name || "";
  if (!RUNFORM.test_to) { try { const s = await api("/api/settings"); RUNFORM.test_to = s.smtp.user || ""; } catch (e) {} }
  const modes = [
    ["preview", "Preview only", "Audits the websites and saves the emails. Nothing is sent."],
    ["test", "Send tests to me", "Sends every email to your own address, so you see exactly what leads get."],
    ["send", "Send to leads", "Emails each lead from your mailbox. Already-contacted leads are skipped."],
  ];
  main.innerHTML = header("Campaign", "Pick your leads, choose how to run, and watch each website get audited and emailed.") + `
  <div class="grid g-run">
    <div class="card" style="align-self:start">
      <div class="card-h"><h3>New run</h3></div>
      <div class="card-b">
        ${files.length ? `
        <label class="f"><span>Lead file</span>
          <select class="in" id="r-file">${files.map(f => `<option value="${esc(f.name)}" ${f.name === RUNFORM.file ? "selected" : ""}>${esc(f.name)} · ${f.usable} leads</option>`).join("")}</select>
          <small><a href="#/leads">Upload or view leads</a></small></label>
        <span style="display:block;font-size:12.5px;font-weight:500;color:var(--ink2);margin-bottom:6px">How to run</span>
        <div class="seg" id="r-mode">${modes.map(([k, t, d]) => `<button type="button" data-m="${k}" class="${RUNFORM.mode === k ? "on" : ""}"><i></i><div><b>${t}</b><span>${d}</span></div></button>`).join("")}</div>
        <label class="f ${RUNFORM.mode === "test" ? "" : "hide"}" id="r-test-wrap" style="margin-top:14px"><span>Send test emails to</span>
          <input class="in" id="r-test" type="email" placeholder="you@company.com" value="${esc(RUNFORM.test_to)}"></label>
        <div class="grid g2" style="margin-top:14px;gap:12px">
          <label class="f" style="margin:0"><span>Only the first</span><input class="in" id="r-limit" type="number" min="0" placeholder="All leads" value="${esc(RUNFORM.limit)}"></label>
          <div class="f" style="margin:0"><span style="display:block;font-size:12.5px;font-weight:500;color:var(--ink2);margin-bottom:6px">Fresh audits</span>
            <div class="row" style="height:42px"><label class="sw"><input type="checkbox" id="r-refresh" ${RUNFORM.refresh ? "checked" : ""}><span></span></label><span class="small muted">Ignore 30-day cache</span></div></div>
        </div>
        <button class="btn primary lg" id="r-start" style="width:100%;margin-top:20px">${icon.play}<span id="r-start-t">Start</span></button>
        <p class="tiny muted" style="margin:10px 0 0;text-align:center">Sending waits 1–3 min between emails and stops at your daily limit.</p>`
        : `<div class="empty">${icon.file}<div>Upload a lead CSV first.</div><a class="btn primary" style="margin-top:12px" href="#/leads">Upload leads</a></div>`}
      </div>
    </div>
    <div class="card" id="run-panel"></div>
  </div>`;
  if (files.length) {
    const startLabel = () => {
      const f = files.find(x => x.name === RUNFORM.file); const n = Math.min(f?.usable || 0, +RUNFORM.limit || Infinity);
      $("#r-start-t").textContent = RUNFORM.mode === "preview" ? `Preview ${n} email${n === 1 ? "" : "s"}` : RUNFORM.mode === "test" ? `Send ${n} test email${n === 1 ? "" : "s"} to me` : `Send to ${n} lead${n === 1 ? "" : "s"}`;
    };
    $("#r-file").onchange = e => { RUNFORM.file = e.target.value; startLabel(); };
    $$("#r-mode button").forEach(b => b.onclick = () => {
      RUNFORM.mode = b.dataset.m; $$("#r-mode button").forEach(x => x.classList.toggle("on", x === b));
      $("#r-test-wrap").classList.toggle("hide", RUNFORM.mode !== "test"); startLabel();
    });
    $("#r-test").oninput = e => RUNFORM.test_to = e.target.value;
    $("#r-limit").oninput = e => { RUNFORM.limit = e.target.value; startLabel(); };
    $("#r-refresh").onchange = e => RUNFORM.refresh = e.target.checked;
    $("#r-start").onclick = startRun;
    startLabel();
  }
  renderRunPanel();
}
async function startRun() {
  if (STATE.run && STATE.run.running) return toast("A run is already in progress.", true);
  const f = RUNFORM;
  if (f.mode === "send") {
    const ok = await confirmBox("Send real emails?", `This emails the leads in <b>${esc(f.file)}</b>${f.limit ? ` (first ${esc(f.limit)})` : ""} from <b>${esc(STATE.overview?.sender || "your mailbox")}</b>. Leads you've already emailed are skipped.`, "Yes, send emails");
    if (!ok) return;
  }
  const btn = $("#r-start"); btn.disabled = true;
  try {
    STATE.run = await api("/api/run", {method: "POST", json: {file: f.file, mode: f.mode, test_to: f.test_to, limit: +f.limit || 0, refresh: f.refresh}});
    wasRunning = true; renderRunPanel(); poll();
    toast(f.mode === "preview" ? "Preview started." : "Campaign started.");
  } catch (e) { toast(e.message, true); }
  finally { btn.disabled = false; }
}
let countdownTimer = null;
function renderRunPanel() {
  const el = $("#run-panel"); if (!el) return;
  const r = STATE.run;
  if (!r || !r.mode) {
    el.innerHTML = `<div class="card-h"><h3>Live progress</h3><span class="chip queued">Idle</span></div>
      <div class="empty">${icon.play.replace('fill="currentColor"', 'fill="#cad2c5"')}<div style="margin-top:6px">Start a run and each website will show up here as it's audited and emailed.</div></div>`;
    return;
  }
  const leads = r.leads || [];
  const done = leads.filter(l => ["sent", "previewed", "failed"].includes(l.stage)).length;
  const sent = leads.filter(l => l.stage === "sent").length, prev = leads.filter(l => l.stage === "previewed").length, fail = leads.filter(l => l.stage === "failed").length;
  const pct = r.total ? Math.round(done / r.total * 100) : (r.running ? 0 : 100);
  const status = r.running ? (r.stopping ? ["medium", "Stopping…"] : ["auditing", "Running"]) : r.error ? ["failed", "Stopped"] : ["high", "Finished"];
  const modeName = {preview: "Preview", test: "Test emails to " + (r.test_to || "you"), send: "Sending to leads"}[r.mode];
  const cur = r.current != null ? leads[r.current] : null;
  const keepScroll = $("#run-log")?.scrollTop, atBottom = $("#run-log") ? $("#run-log").scrollHeight - $("#run-log").scrollTop - $("#run-log").clientHeight < 30 : true;
  el.innerHTML = `
    <div class="card-h"><div><h3>Live progress</h3><div class="tiny muted">${esc(modeName)} · ${esc(r.file || "")}</div></div>
      <div class="row"><span class="chip ${status[0]}"><span class="d"></span>${status[1]}</span>
      ${r.running ? `<button class="btn sm danger" id="r-stop" ${r.stopping ? "disabled" : ""}>${icon.stop}Stop</button>` : ""}</div></div>
    <div class="card-b">
      <div class="row" style="margin-bottom:8px"><b style="font-family:var(--head);font-size:22px">${done}<span class="muted" style="font-size:14px;font-weight:500"> / ${r.total || 0} done</span></b><span class="spacer"></span>
        <span class="chip sent">${sent} sent</span><span class="chip previewed">${prev} preview</span>${fail ? `<span class="chip failed">${fail} failed</span>` : ""}</div>
      <div class="bar thick"><i style="width:${pct}%"></i></div>
      ${r.running && cur ? `<div class="notice info" style="margin-top:14px">${r.waiting_until ? `<span class="spin dark"></span><div>Waiting before the next email · <b id="r-count">–</b></div>` : `<span class="spin dark"></span><div><b>${esc(STAGE_LABEL[cur.stage] || cur.stage)}</b> ${esc(cur.domain)} <span class="muted">(${esc(cur.email)})</span>${cur.stage === "auditing" ? '<div class="tiny muted">Audits take 30 seconds to a few minutes per website.</div>' : ""}</div>`}</div>` : ""}
      ${r.error ? `<div class="notice" style="margin-top:14px">${icon.warn}<div>${esc(r.error)}</div></div>` : ""}
    </div>
    ${leads.length ? `<div class="scroll" style="max-height:340px;border-top:1px solid var(--line2)"><table class="tbl"><thead><tr><th>#</th><th>Website</th><th>Score</th><th>Template</th><th>Status</th></tr></thead><tbody>
      ${leads.map((l, i) => `<tr><td class="muted">${i + 1}</td><td><div class="t-main">${esc(l.business || l.domain)}</div><div class="t-sub">${esc(l.email)}</div></td>
      <td>${l.score != null ? `<span class="score ${band(l.score)}">${l.score}</span>` : '<span class="muted">–</span>'}</td>
      <td>${l.template ? `<span class="chip ${l.template}">${TPL_LABEL[l.template]}</span>` : '<span class="muted">–</span>'}</td>
      <td><span class="chip ${l.stage}" title="${esc(l.note || "")}">${["auditing", "sending"].includes(l.stage) ? '<span class="spin dark" style="width:11px;height:11px;border-width:2px"></span>' : '<span class="d"></span>'}${esc(STAGE_LABEL[l.stage] || l.stage)}</span></td></tr>`).join("")}
    </tbody></table></div>` : ""}
    <div class="logbox" id="run-log">${(r.log || []).map(l => `<div class="l-${l.level}"><time>${new Date(l.time * 1000).toLocaleTimeString()}</time>${esc(l.text)}</div>`).join("") || '<span class="l-muted">Activity will appear here…</span>'}</div>`;
  const lg = $("#run-log"); if (lg) lg.scrollTop = atBottom ? lg.scrollHeight : keepScroll;
  const stop = $("#r-stop");
  if (stop) stop.onclick = async () => { if (await confirmBox("Stop this run?", "The website being processed right now finishes first. Leads not reached yet can be run later.", "Stop run", true)) { await api("/api/run/stop", {method: "POST"}); poll(); } };
  clearInterval(countdownTimer);
  if (r.waiting_until) {
    const tick = () => { const s = Math.max(0, Math.round(r.waiting_until - Date.now() / 1000)); const c = $("#r-count"); if (c) c.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
    tick(); countdownTimer = setInterval(tick, 1000);
  }
}

/* ───────────────────────── Leads ───────────────────────── */
let LEADS_SEL = null;
async function pageLeads() {
  const main = $("#main");
  main.innerHTML = header("Leads", "Upload CSV exports (Google Maps scrapers, CRMs…). Email and website columns are detected automatically.") + `
  <div class="drop" id="drop"><input type="file" id="file" accept=".csv,text/csv" hidden>${icon.upload}<b>Drop a CSV here or click to upload</b>
    <div class="muted small">Needs an email column and a website column. Rows without email or with only a Facebook/Instagram page are skipped.</div></div>
  <div class="grid g-leads" style="margin-top:18px" id="leads-grid">
    <div class="card" style="align-self:start"><div class="card-h"><h3>Lead files</h3></div><div id="files"><div class="card-b"><div class="skeleton"></div></div></div></div>
    <div class="card" id="lead-detail"><div class="empty">${icon.file}<div>Select a file to see its leads.</div></div></div>
  </div>`;
  const drop = $("#drop"), input = $("#file");
  drop.onclick = () => input.click();
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]); };
  input.onchange = () => input.files[0] && upload(input.files[0]);
  await loadFiles();
}
async function upload(file) {
  const fd = new FormData(); fd.append("file", file);
  $("#drop b").textContent = "Uploading…";
  try {
    const r = await fetch("/api/leads", {method: "POST", body: fd}); const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    toast(`${d.name}: ${d.usable} usable leads${d.skipped ? `, ${d.skipped} skipped` : ""}.`);
    LEADS_SEL = d.name; await loadFiles(); refreshCounts();
  } catch (e) { toast(e.message, true); }
  finally { const b = $("#drop b"); if (b) b.textContent = "Drop a CSV here or click to upload"; $("#file").value = ""; }
}
async function loadFiles() {
  const files = await api("/api/leads");
  if (STATE.page !== "leads") return;
  if (!files.length) { $("#files").innerHTML = `<div class="empty">No files yet.</div>`; return; }
  if (!LEADS_SEL || !files.find(f => f.name === LEADS_SEL)) LEADS_SEL = files[0].name;
  $("#files").innerHTML = `<table class="tbl">${files.map(f => `<tr class="click" data-f="${esc(f.name)}" style="${f.name === LEADS_SEL ? "background:var(--mist2)" : ""}">
    <td><div class="t-main" style="word-break:break-all">${esc(f.name)}</div><div class="t-sub">${f.error ? '<span style="color:var(--err)">Missing email/website column</span>' : `${f.usable} usable · ${f.skipped} skipped`}</div></td></tr>`).join("")}</table>`;
  $$("#files tr").forEach(tr => tr.onclick = () => { LEADS_SEL = tr.dataset.f; loadFiles(); });
  showFile(LEADS_SEL);
}
async function showFile(name) {
  const el = $("#lead-detail");
  el.innerHTML = `<div class="card-b"><div class="skeleton" style="width:40%"></div></div>`;
  let d;
  try { d = await api("/api/leads/" + encodeURIComponent(name)); } catch (e) { el.innerHTML = `<div class="card-b"><div class="notice">${icon.warn}<div>${esc(e.message)}</div></div></div>`; return; }
  const contacted = d.leads.filter(l => l.contacted).length;
  el.innerHTML = `
    <div class="card-h"><div><h3 style="word-break:break-all">${esc(d.name)}</h3><div class="tiny muted">${d.usable} usable · ${contacted} already contacted · ${d.skipped} skipped</div></div>
      <div class="row"><button class="btn sm primary" id="lf-use">${icon.play}Use in campaign</button><button class="btn sm danger" id="lf-del">Delete</button></div></div>
    ${Object.keys(d.reasons).length ? `<div class="card-b" style="padding-bottom:0"><div class="row" style="flex-wrap:wrap;gap:6px">${Object.entries(d.reasons).map(([r, n]) => `<span class="chip previewed">${n} × ${esc(r)}</span>`).join("")}</div></div>` : ""}
    <div class="card-b" style="padding-bottom:10px"><input class="in" id="lf-q" placeholder="Search business, email or website…"></div>
    <div class="scroll"><table class="tbl"><thead><tr><th>Business</th><th>Email</th><th>Website</th><th></th></tr></thead><tbody id="lf-rows"></tbody></table></div>`;
  const rows = q => d.leads.filter(l => !q || (l.business + l.email + l.domain + l.category).toLowerCase().includes(q.toLowerCase())).map(l => `
    <tr><td><div class="t-main">${esc(l.business || "–")}</div><div class="t-sub">${esc(l.category)}</div></td><td>${esc(l.email)}</td>
    <td><a href="${esc(l.website)}" target="_blank" rel="noopener">${esc(l.domain)}</a></td><td>${l.contacted ? '<span class="chip sent">Contacted</span>' : ""}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">No matches.</td></tr>`;
  $("#lf-rows").innerHTML = rows("");
  $("#lf-q").oninput = e => $("#lf-rows").innerHTML = rows(e.target.value);
  $("#lf-use").onclick = () => { RUNFORM.file = d.name; location.hash = "#/campaign"; };
  $("#lf-del").onclick = async () => {
    if (!await confirmBox("Delete this file?", `<b>${esc(d.name)}</b> will be removed from the leads folder. Your sent-email history is kept.`, "Delete", true)) return;
    try { await api("/api/leads/" + encodeURIComponent(d.name), {method: "DELETE"}); LEADS_SEL = null; toast("File deleted."); loadFiles(); refreshCounts(); } catch (e) { toast(e.message, true); }
  };
}

/* ───────────────────────── Sent emails ───────────────────────── */
const EMAILF = {status: "all", q: ""};
async function pageEmails() {
  const main = $("#main");
  main.innerHTML = header("Sent emails", "Every email sent, tested or previewed. Click one to see exactly what the lead received.") + `<div class="card"><div class="card-b"><div class="skeleton"></div></div></div>`;
  let all;
  try { all = await api("/api/emails"); } catch (e) { toast(e.message, true); return; }
  if (STATE.page !== "emails") return;
  const groups = {all: () => true, sent: e => e.status === "sent", test_sent: e => e.status === "test_sent", previewed: e => e.status === "previewed", failed: e => e.status.endsWith("failed")};
  const labels = {all: "All", sent: "Sent", test_sent: "Tests", previewed: "Previews", failed: "Failed"};
  main.innerHTML = header("Sent emails", "Every email sent, tested or previewed. Click one to see exactly what the lead received.") + `
    <div class="card">
      <div class="card-h" style="flex-wrap:wrap">
        <div class="tabs" id="em-tabs">${Object.keys(groups).map(k => `<button class="tab ${EMAILF.status === k ? "on" : ""}" data-k="${k}">${labels[k]} <span class="n">${all.filter(groups[k]).length}</span></button>`).join("")}</div>
        <input class="in" id="em-q" placeholder="Search…" style="max-width:260px" value="${esc(EMAILF.q)}">
      </div>
      <div class="scroll" style="max-height:calc(100vh - 230px)"><table class="tbl"><thead><tr><th>When</th><th>Business</th><th>Email</th><th>Score</th><th>Template</th><th>Status</th></tr></thead><tbody id="em-rows"></tbody></table></div>
    </div>`;
  const draw = () => {
    const q = EMAILF.q.toLowerCase();
    const list = all.filter(groups[EMAILF.status]).filter(e => !q || (e.business_name + e.email + e.domain + e.note).toLowerCase().includes(q));
    $("#em-rows").innerHTML = list.map(e => `<tr class="click" data-id="${e.id}">
      <td class="muted small" style="white-space:nowrap">${fmtTime(e.time)}</td>
      <td><div class="t-main">${esc(e.business_name || e.domain)}</div><div class="t-sub">${esc(e.domain)}</div></td>
      <td>${esc(e.email)}${e.status === "test_sent" ? `<div class="t-sub">${esc(e.note)}</div>` : ""}</td>
      <td>${e.score ? `<span class="score ${band(e.score)}">${e.score}</span>` : '<span class="muted">–</span>'}</td>
      <td>${e.template ? `<span class="chip ${e.template}">${TPL_LABEL[e.template] || e.template}</span>` : '<span class="muted">–</span>'}</td>
      <td><span class="chip ${e.status}"><span class="d"></span>${STATUS_LABEL[e.status] || esc(e.status)}</span></td></tr>`).join("")
      || `<tr><td colspan="6"><div class="empty">${icon.mail}<div>No emails here yet.</div></div></td></tr>`;
    $$("#em-rows tr[data-id]").forEach(tr => tr.onclick = () => openEmail(+tr.dataset.id, all.find(x => x.id === +tr.dataset.id)));
  };
  $$("#em-tabs .tab").forEach(b => b.onclick = () => { EMAILF.status = b.dataset.k; $$("#em-tabs .tab").forEach(x => x.classList.toggle("on", x === b)); draw(); });
  $("#em-q").oninput = e => { EMAILF.q = e.target.value; draw(); };
  draw();
}
async function openEmail(id, e) {
  const d = $("#drawer");
  d.innerHTML = `<div class="drawer-h"><div style="flex:1;min-width:0"><div class="row" style="gap:8px;margin-bottom:4px"><span class="chip ${e.status}"><span class="d"></span>${STATUS_LABEL[e.status] || esc(e.status)}</span>${e.template ? `<span class="chip ${e.template}">${TPL_LABEL[e.template]} template</span>` : ""}</div>
    <h3 style="font-size:18px">${esc(e.business_name || e.domain)}</h3><div class="muted small">${fmtTime(e.time)}</div></div><button class="x" onclick="closeOverlays()">${icon.x}</button></div>
    <div class="drawer-b"><dl class="meta"><dt>To</dt><dd>${esc(e.status === "test_sent" ? e.note.replace("test copy to ", "") + " (test)" : e.email)}</dd><dt>Lead</dt><dd>${esc(e.email)}</dd>
      <dt>Website</dt><dd><a href="${esc(e.website)}" target="_blank" rel="noopener">${esc(e.domain)}</a></dd>
      <dt>Score</dt><dd>${e.score ? `<span class="score ${band(e.score)}">${e.score}</span> / 100` : "–"}</dd>
      ${e.note && e.status !== "test_sent" ? `<dt>Note</dt><dd style="color:var(--err)">${esc(e.note)}</dd>` : ""}</dl>
      <div id="mail-view"><div class="skeleton" style="height:420px;border-radius:12px"></div></div></div>`;
  d.classList.add("on"); $("#scrim").classList.add("on");
  const mv = $("#mail-view");
  if (!e.has_copy) { mv.innerHTML = `<div class="notice info">${icon.info}<div>No saved copy for this one. Copies are kept for emails created with this app (older test runs weren't saved).</div></div>`; return; }
  try {
    const html = await api(`/api/emails/${id}/html`);
    mv.innerHTML = `<iframe class="mail" id="mail-frame" sandbox="allow-popups allow-same-origin"></iframe>`;
    const fr = $("#mail-frame"); fr.srcdoc = html;
    fr.onload = () => { fr.style.height = (fr.contentDocument.documentElement.scrollHeight + 10) + "px"; };
  } catch (err) { mv.innerHTML = `<div class="notice">${icon.warn}<div>${esc(err.message)}</div></div>`; }
}

/* ───────────────────────── Templates ───────────────────────── */
let TPL = null, TPL_SEL = "low", TPL_ORIG = null;
const PLACEHOLDERS = ["greeting", "business_name", "first_name", "domain", "website", "city", "category", "score", "findability", "readability", "selectability", "issue_count", "sender_name", "company_name", "score_image", "cta_button"];
async function pageTemplates() {
  const main = $("#main");
  main.innerHTML = header("Templates", "One email per score range. The picture and button are added where you place <span class='kbd'>{{ score_image }}</span> and <span class='kbd'>{{ cta_button }}</span>.") + `<div class="skeleton" style="height:400px"></div>`;
  try { TPL = await api("/api/templates"); } catch (e) { toast(e.message, true); return; }
  if (STATE.page !== "templates") return;
  TPL_ORIG = JSON.parse(JSON.stringify(TPL));
  const dirty = () => ["low", "medium", "high"].some(k => TPL[k].subject !== TPL_ORIG[k].subject || TPL[k].body !== TPL_ORIG[k].body);
  leaveGuard = async () => !dirty() || await confirmBox("Leave without saving?", "You have unsaved template changes.", "Discard changes", true);
  main.innerHTML = header("Templates", "One email per score range. The picture and button are added where you place <span class='kbd'>{{ score_image }}</span> and <span class='kbd'>{{ cta_button }}</span>.",
    `<button class="btn" id="t-revert">Revert</button><button class="btn primary" id="t-save">Save template</button>`) + `
    <div class="tabs" id="t-tabs" style="margin-bottom:16px"></div>
    <div class="grid g-tpl">
      <div class="card"><div class="card-b">
        <label class="f"><span>Subject line</span><input class="in" id="t-subject"></label>
        <label class="f" style="margin-bottom:10px"><span>Email body (HTML)</span><textarea class="in code" id="t-body" spellcheck="false"></textarea></label>
        <div class="tiny muted" style="margin-bottom:6px">Click to insert at the cursor:</div>
        <div class="ph">${PLACEHOLDERS.map(p => `<button type="button" data-p="${p}">{{ ${p} }}</button>`).join("")}</div>
      </div></div>
      <div class="card"><div class="card-h"><h3>Live preview</h3><span class="muted small" id="t-pv-sub"></span></div>
        <div class="card-b" style="padding:0"><div style="padding:12px 18px;border-bottom:1px solid var(--line2)"><span class="muted small">Subject:</span> <b id="t-pv-subject"></b></div>
        <iframe class="mail" id="t-frame" style="border-radius:0 0 14px 14px;min-height:600px" sandbox="allow-same-origin"></iframe></div></div>
    </div>`;
  const tabs = () => $("#t-tabs").innerHTML = ["low", "medium", "high"].map(k => `<button class="tab ${k === TPL_SEL ? "on" : ""}" data-k="${k}"><span class="chip ${k}" style="padding:1px 8px">${TPL_LABEL[k]}</span>score ${esc(TPL[k].range)}${TPL[k].subject !== TPL_ORIG[k].subject || TPL[k].body !== TPL_ORIG[k].body ? " ●" : ""}</button>`).join("");
  const load = () => { $("#t-subject").value = TPL[TPL_SEL].subject; $("#t-body").value = TPL[TPL_SEL].body; tabs(); bindTabs(); preview(); };
  const bindTabs = () => $$("#t-tabs .tab").forEach(b => b.onclick = () => { TPL_SEL = b.dataset.k; load(); });
  let pvTimer = null, pvSeq = 0;
  const preview = () => {
    clearTimeout(pvTimer);
    pvTimer = setTimeout(async () => {
      const seq = ++pvSeq;
      try {
        const r = await api(`/api/templates/${TPL_SEL}/preview`, {method: "POST", json: {subject: TPL[TPL_SEL].subject, body: TPL[TPL_SEL].body}});
        if (seq !== pvSeq) return;
        $("#t-pv-subject").textContent = r.subject; $("#t-pv-sub").textContent = `Sample lead · score ${r.score}`;
        const previewHtml = r.html.replace(
          '<td class="px" style="padding:26px 36px 4px 36px;">',
          '<td class="px" align="center" style="padding:26px 36px 4px 36px;text-align:center;">'
        );
        const fr = $("#t-frame"); fr.srcdoc = previewHtml; fr.onload = () => fr.style.height = (fr.contentDocument.documentElement.scrollHeight + 10) + "px";
      } catch (e) { if (seq === pvSeq) { $("#t-pv-subject").textContent = "⚠ " + e.message; } }
    }, 350);
  };
  const changed = () => { TPL[TPL_SEL].subject = $("#t-subject").value; TPL[TPL_SEL].body = $("#t-body").value; tabs(); bindTabs(); preview(); };
  $("#t-subject").oninput = changed; $("#t-body").oninput = changed;
  let lastFocus = $("#t-body");
  $("#t-subject").onfocus = e => lastFocus = e.target; $("#t-body").onfocus = e => lastFocus = e.target;
  $$(".ph button").forEach(b => b.onclick = () => {
    const el = lastFocus, ins = `{{ ${b.dataset.p} }}`, s = el.selectionStart ?? el.value.length;
    el.value = el.value.slice(0, s) + ins + el.value.slice(el.selectionEnd ?? s); el.focus(); el.selectionStart = el.selectionEnd = s + ins.length; changed();
  });
  $("#t-save").onclick = async () => {
    try { await api(`/api/templates/${TPL_SEL}`, {method: "PUT", json: TPL[TPL_SEL]}); TPL_ORIG[TPL_SEL] = {...TPL[TPL_SEL]}; tabs(); bindTabs(); toast(`${TPL_LABEL[TPL_SEL]} template saved.`); }
    catch (e) { toast(e.message, true); }
  };
  $("#t-revert").onclick = () => { TPL[TPL_SEL] = {...TPL_ORIG[TPL_SEL]}; load(); };
  load();
}

/* ───────────────────────── Settings ───────────────────────── */
async function pageSettings() {
  const main = $("#main");
  let s;
  try { s = await api("/api/settings"); } catch (e) { toast(e.message, true); return; }
  if (STATE.page !== "settings") return;
  const c = s.config;
  const presets = {"Gmail / Google Workspace": ["smtp.gmail.com", 587], "Outlook / Microsoft 365": ["smtp.office365.com", 587], "Zoho": ["smtp.zoho.com", 587], "cPanel / other (SSL)": ["mail.yourdomain.com", 465]};
  main.innerHTML = header("Settings", "Your mailbox, sender details and sending rules. Saved in the app’s private database.") + `
    ${s.problems.length ? `<div class="notice" style="margin-bottom:16px">${icon.warn}<div>${s.problems.map(esc).join("<br>")}</div></div>` : ""}
    <div class="grid g2">
      <div class="card"><div class="card-h"><h3>Mailbox</h3><span class="chip ${s.smtp.password_set ? "high" : "medium"}">${s.smtp.password_set ? "Password saved" : "Not connected"}</span></div><div class="card-b">
        <div class="presets">${Object.entries(presets).map(([n, [h, p]]) => `<button class="btn sm" type="button" data-h="${h}" data-p="${p}">${n}</button>`).join("")}</div>
        <div class="grid" style="grid-template-columns:1fr 110px;gap:12px">
          <label class="f"><span>SMTP server</span><input class="in" id="s-host" value="${esc(s.smtp.host)}" placeholder="smtp.gmail.com"></label>
          <label class="f"><span>Port</span><input class="in" id="s-port" value="${esc(s.smtp.port)}" placeholder="587"></label>
        </div>
        <label class="f"><span>Mailbox email (login)</span><input class="in" id="s-user" type="email" value="${esc(s.smtp.user)}" placeholder="you@hashfor.com"></label>
        <label class="f"><span>App password</span><input class="in" id="s-pass" type="password" autocomplete="new-password" placeholder="${s.smtp.password_set ? "•••••••••••••••• saved (type to replace)" : "16-letter app password"}">
          <small>Gmail/Workspace: Google Account → Security → 2-Step Verification → App passwords. Your normal password won't work.</small></label>
        <button class="btn" id="s-test" type="button">Test connection</button> <span id="s-test-r" class="small"></span>
      </div></div>
      <div class="card"><div class="card-h"><h3>Sender</h3></div><div class="card-b">
        <label class="f"><span>From name</span><input class="in" id="s-name" value="${esc(c.sender.name)}" placeholder="Raamiz from Hashfor"></label>
        <label class="f"><span>From email</span><input class="in" id="s-email" type="email" value="${esc(c.sender.email.includes("yourdomain") ? "" : c.sender.email)}" placeholder="Same as mailbox email">
          <small><a href="#" id="s-same">Use mailbox email</a> · must be the mailbox you log in with (or an alias of it).</small>
          <small id="s-from-warn" style="display:none;color:#a15c07;font-weight:600;margin-top:4px"></small></label>
        <label class="f"><span>Reply-to (optional)</span><input class="in" id="s-reply" type="email" value="${esc(c.sender.reply_to || "")}" placeholder="Replies go to the From email"></label>
      </div></div>
      <div class="card"><div class="card-h"><h3>Company</h3></div><div class="card-b">
        <label class="f"><span>Company name</span><input class="in" id="s-cname" value="${esc(c.company.name)}"></label>
        <label class="f"><span>Website</span><input class="in" id="s-cweb" value="${esc(c.company.website)}"></label>
        <label class="f"><span>Postal address (optional)</span><input class="in" id="s-caddr" value="${esc(c.company.address || "")}" placeholder="Shown in the footer only if filled in">
          <small>US anti-spam law (CAN-SPAM) asks for one in marketing emails; a P.O. box or virtual address is enough.</small></label>
      </div></div>
      <div class="card"><div class="card-h"><h3>Score → template</h3></div><div class="card-b">
        <div class="band-bar" id="s-band"></div>
        <div class="grid g2" style="gap:12px">
          <label class="f"><span>Low template below</span><input class="in" id="s-low" type="number" min="1" max="99" value="${c.score_bands.low_below}"></label>
          <label class="f"><span>High template from</span><input class="in" id="s-high" type="number" min="2" max="100" value="${c.score_bands.high_from}"></label>
        </div>
      </div></div>
      <div class="card"><div class="card-h"><h3>Sending rules</h3></div><div class="card-b">
        <div class="grid g3" style="gap:12px">
          <label class="f"><span>Daily limit</span><input class="in" id="s-limit" type="number" min="1" value="${c.sending.daily_limit}"></label>
          <label class="f"><span>Min wait (sec)</span><input class="in" id="s-dmin" type="number" min="0" value="${c.sending.delay_seconds_min}"></label>
          <label class="f"><span>Max wait (sec)</span><input class="in" id="s-dmax" type="number" min="0" value="${c.sending.delay_seconds_max}"></label>
        </div>
        <div class="toggle"><div><b>Skip leads already emailed</b><div class="tiny muted">Never email the same address or website twice.</div></div><label class="sw"><input type="checkbox" id="s-skip" ${c.sending.skip_already_contacted ? "checked" : ""}><span></span></label></div>
        <div class="toggle"><div><b>Score picture in email</b><div class="tiny muted">The branded score card under the message.</div></div><label class="sw"><input type="checkbox" id="s-img" ${c.sending.score_image !== false ? "checked" : ""}><span></span></label></div>
        <div class="toggle"><div><b>Attach PDF report</b><div class="tiny muted">Full issue list as a PDF attachment.</div></div><label class="sw"><input type="checkbox" id="s-pdf" ${c.sending.attach_pdf_report ? "checked" : ""}><span></span></label></div>
      </div></div>
      <div class="card"><div class="card-h"><h3>Audit</h3></div><div class="card-b">
        <div class="grid g3" style="gap:12px">
          <label class="f"><span>Pages per site</span><input class="in" id="s-pages" type="number" min="1" max="50" value="${c.audit.max_pages}"></label>
          <label class="f"><span>Timeout (min)</span><input class="in" id="s-timeout" type="number" min="1" value="${c.audit.timeout_minutes}"></label>
          <label class="f"><span>Retries</span><input class="in" id="s-retries" type="number" min="0" max="5" value="${c.audit.retries}"></label>
        </div>
        <div class="tiny muted">hashfor.com audits 20 pages. Fewer pages = faster runs.</div>
      </div></div>
      <div class="card" style="grid-column:1/-1"><div class="card-h"><h3>Do not contact</h3><span class="muted small">emails, domains or websites, one per line</span></div><div class="card-b">
        <textarea class="in" id="s-dnc" rows="5" placeholder="owner@business.com&#10;business.com">${esc(s.dnc)}</textarea>
        <div class="tiny muted" style="margin-top:6px">Add anyone who replies “stop”. These are skipped in every run.</div>
      </div></div>
    </div>
    <div class="sticky-save"><button class="btn primary lg" id="s-save">Save settings</button></div>`;
  const drawBand = () => {
    const lo = +$("#s-low").value || 0, hi = +$("#s-high").value || 0;
    $("#s-band").innerHTML = `<div class="b-low" style="width:${lo}%">Low · 0–${lo - 1}</div><div class="b-med" style="width:${Math.max(0, hi - lo)}%">Medium · ${lo}–${hi - 1}</div><div class="b-high" style="width:${100 - hi}%">High · ${hi}+</div>`;
  };
  $("#s-low").oninput = drawBand; $("#s-high").oninput = drawBand; drawBand();
  $$(".presets button").forEach(b => b.onclick = () => { $("#s-host").value = b.dataset.h; $("#s-port").value = b.dataset.p; });
  const fromWarn = () => {
    const u = $("#s-user").value.trim().toLowerCase(), f = $("#s-email").value.trim().toLowerCase(), w = $("#s-from-warn");
    const differ = u && f && u !== f;
    w.style.display = differ ? "block" : "none";
    w.textContent = differ ? `⚠ From differs from the login mailbox (${u}). Unless ${f} is added as a "Send mail as" alias in that mailbox, Gmail/Outlook will send from ${u} instead.` : "";
  };
  $("#s-same").onclick = e => { e.preventDefault(); $("#s-email").value = $("#s-user").value; fromWarn(); };
  $("#s-user").addEventListener("input", fromWarn); $("#s-email").addEventListener("input", fromWarn); fromWarn();
  $("#s-test").onclick = async () => {
    const r = $("#s-test-r"); r.innerHTML = '<span class="spin dark" style="display:inline-block;vertical-align:middle"></span> Connecting…'; r.style.color = "";
    try { const d = await api("/api/settings/test-mailbox", {method: "POST", json: {host: $("#s-host").value, port: $("#s-port").value, user: $("#s-user").value, password: $("#s-pass").value}}); r.textContent = "✓ " + d.message; r.style.color = "var(--high)"; }
    catch (e) { r.textContent = e.message; r.style.color = "var(--err)"; }
  };
  $("#s-save").onclick = async () => {
    const v = id => $(id).value.trim();
    const body = {
      sender: {name: v("#s-name"), email: v("#s-email") || v("#s-user"), reply_to: v("#s-reply")},
      company: {name: v("#s-cname"), website: v("#s-cweb"), address: v("#s-caddr")},
      score_bands: {low_below: v("#s-low"), high_from: v("#s-high")},
      sending: {daily_limit: v("#s-limit"), delay_seconds_min: v("#s-dmin"), delay_seconds_max: v("#s-dmax"),
        skip_already_contacted: $("#s-skip").checked, score_image: $("#s-img").checked, attach_pdf_report: $("#s-pdf").checked},
      audit: {max_pages: v("#s-pages"), timeout_minutes: v("#s-timeout"), retries: v("#s-retries")},
      smtp: {host: v("#s-host"), port: v("#s-port"), user: v("#s-user"), password: $("#s-pass").value},
      dnc: $("#s-dnc").value,
    };
    try { await api("/api/settings", {method: "POST", json: body}); toast("Settings saved."); await loadBands(); refreshCounts(); pageSettings(); }
    catch (e) { toast(e.message, true); }
  };
}

/* ───────────────────────── boot ───────────────────────── */
async function loadBands() { try { const s = await api("/api/settings"); STATE.bands = s.config.score_bands; } catch (e) {} }
$("#scrim").onclick = closeOverlays;
$("#live").onclick = () => { location.hash = "#/campaign"; };
(async () => { await loadBands(); await refreshCounts(); route(); poll(); })();
