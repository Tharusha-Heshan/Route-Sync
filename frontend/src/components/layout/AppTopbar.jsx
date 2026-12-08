import React, { useEffect } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { BusFront, Map as MapIcon, LayoutDashboard } from "lucide-react";

// Most visitors are passengers, so the owner console is a quiet link, not a main tab.
// Each page links only to the other side of the app.
const SWITCH_LINKS = {
  passenger: { to: "/owner", label: "For bus owners", short: "Owners", icon: LayoutDashboard },
  owner: { to: "/", label: "Track buses", short: "Track", icon: MapIcon },
};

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
  const { pathname } = useLocation();
  const switchLink = SWITCH_LINKS[pathname.startsWith("/owner") ? "owner" : "passenger"];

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

      <div className="ui-topbar-spacer" />

      {children && <div className="topbar-actions">{children}</div>}

      <Link to={switchLink.to} className="topbar-switch-link" title={switchLink.label}>
        {React.createElement(switchLink.icon, { size: 15 })}
        <span className="topbar-switch-label">{switchLink.label}</span>
        <span className="topbar-switch-short">{switchLink.short}</span>
      </Link>

      {status && (
        <span className={`topbar-connection ${status.tone}`} title={`Live data: ${status.label}`} role="status">
          <span className={`ui-dot ${status.dot}`} />
          <span className="topbar-connection-label">{status.label}</span>
        </span>
      )}
    </header>
  );
}
