// App shell. The pages inside <main> are drawn by public/app.js (hash routes: #/dashboard, #/campaign, …),
// which talks to the route handlers in app/api.
import Script from "next/script";
import Logo from "./Logo";

export const dynamic = "force-dynamic";

const svg = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" };

export default function Home() {
  return (
    <>
      <div className="app">
        <aside className="side">
          <div className="brand">
            <Logo />
            <div>
              <b>HASHFOR</b>
              <small>Email Sender</small>
            </div>
          </div>
          <nav className="nav" id="nav">
            <a href="#/dashboard" data-p="dashboard">
              <svg {...svg}><rect x="3" y="3" width="7" height="9" rx="2" /><rect x="14" y="3" width="7" height="5" rx="2" /><rect x="14" y="12" width="7" height="9" rx="2" /><rect x="3" y="16" width="7" height="5" rx="2" /></svg>
              Dashboard
            </a>
            <a href="#/campaign" data-p="campaign">
              <svg {...svg} strokeLinejoin="round"><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4 20-7z" /></svg>
              Campaign
            </a>
            <a href="#/leads" data-p="leads">
              <svg {...svg}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
              Leads<span className="count" id="nav-leads"></span>
            </a>
            <a href="#/emails" data-p="emails">
              <svg {...svg}><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 6-10 7L2 6" /></svg>
              Sent emails<span className="count" id="nav-sent"></span>
            </a>
            <a href="#/templates" data-p="templates">
              <svg {...svg}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
              Templates
            </a>
            <a href="#/settings" data-p="settings">
              <svg {...svg}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
              Settings
            </a>
          </nav>
          <div className="side-foot">
            <div className="live" id="live">
              <span className="dot" id="live-dot"></span>
              <span id="live-text">No campaign running</span>
            </div>
            <div className="tiny">Sending from</div>
            <div id="side-sender" style={{ fontWeight: 500, color: "var(--ink2)", wordBreak: "break-all" }}>–</div>
          </div>
        </aside>
        <main id="main"></main>
      </div>

      <div className="scrim" id="scrim"></div>
      <aside className="drawer" id="drawer"></aside>
      <div className="modal" id="modal"></div>
      <div className="toasts" id="toasts"></div>

      <Script src="/app.js" strategy="afterInteractive" />
    </>
  );
}
