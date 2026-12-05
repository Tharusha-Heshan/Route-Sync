import React, { useEffect } from "react";
import { NavLink } from "react-router-dom";
import { BusFront, Map as MapIcon, LayoutDashboard } from "lucide-react";

const PRIMARY_LINKS = [
  { to: "/", label: "Track buses", short: "Track", icon: MapIcon, end: true },
  { to: "/owner", label: "Owner console", short: "Owner", icon: LayoutDashboard },
];

const STATUS_COPY = {
  CONNECTED: { label: "Live", dot: "ui-dot--live", tone: "is-live" },
  CONNECTING: { label: "Connecting", dot: "ui-dot--wait", tone: "is-wait" },
  DISCONNECTED: { label: "Offline", dot: "ui-dot--off", tone: "is-off" },
};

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
