import React, { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { BusFront, Map as MapIcon, LayoutDashboard, Wrench, ChevronDown, Check } from "lucide-react";

const PRIMARY_LINKS = [
  { to: "/", label: "Track buses", short: "Track", icon: MapIcon, end: true },
  { to: "/owner", label: "Owner console", short: "Owner", icon: LayoutDashboard },
];

const DEV_LINKS = [
  { to: "/mock-buses", label: "Mock buses", hint: "Simulated buses for testing" },
  { to: "/graph", label: "Route graph", hint: "Transfer graph between routes" },
];

const STATUS_COPY = {
  CONNECTED: { label: "Live", dot: "ui-dot--live", tone: "is-live" },
  CONNECTING: { label: "Connecting", dot: "ui-dot--wait", tone: "is-wait" },
  DISCONNECTED: { label: "Offline", dot: "ui-dot--off", tone: "is-off" },
};

/** Dropdown with the developer pages; its trigger names the dev page you are on. */
function DevMenu() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const current = DEV_LINKS.find((l) => pathname.startsWith(l.to));

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="topbar-dev" ref={rootRef}>
      <button
        type="button"
        className={`topbar-dev-trigger ${current ? "is-current" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title="Developer tools"
      >
        <Wrench size={15} />
        <span className="topbar-dev-label">{current ? current.label : "Dev tools"}</span>
        <ChevronDown size={14} className="topbar-dev-chevron" />
      </button>

      {open && (
        <div className="topbar-dev-menu" role="menu">
          {DEV_LINKS.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              role="menuitem"
              className="topbar-dev-item"
              onClick={() => setOpen(false)}
            >
              <span className="topbar-dev-item-text">
                <span>{l.label}</span>
                <span className="ui-muted">{l.hint}</span>
              </span>
              {current?.to === l.to && <Check size={16} />}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Shared top bar. `title` names the page (used for the browser tab), `children` are page actions
 * shown on the right, `connection` shows the live data status.
 */
export default function AppTopbar({ title, connection, children }) {
  const status = connection ? STATUS_COPY[connection] || STATUS_COPY.DISCONNECTED : null;

  useEffect(() => {
    document.title = title ? `${title} · RouteSync` : "RouteSync";
  }, [title]);

  return (
    <header className="ui-topbar">
      <NavLink to="/" className="ui-brand" aria-label="RouteSync home">
        <span className="ui-brand-mark">
          <BusFront size={16} />
        </span>
        <span className="ui-brand-word">RouteSync</span>
      </NavLink>

      {/* NavLink sets aria-current="page" on the active link, which the CSS keys off. */}
      <nav className="topbar-nav" aria-label="Main">
        {PRIMARY_LINKS.map((link) => (
          <NavLink key={link.to} to={link.to} end={link.end} className="topbar-nav-link" title={link.label}>
            {React.createElement(link.icon, { size: 15 })}
            <span className="topbar-nav-label">{link.label}</span>
            <span className="topbar-nav-short">{link.short}</span>
          </NavLink>
        ))}
      </nav>

      <DevMenu />

      <div className="ui-topbar-spacer" />

      {children && <div className="topbar-actions">{children}</div>}

      {status && (
        <span className={`topbar-connection ${status.tone}`} title={`Live data: ${status.label}`} role="status">
          <span className={`ui-dot ${status.dot}`} />
          <span className="topbar-connection-label">{status.label}</span>
        </span>
      )}
    </header>
  );
}
