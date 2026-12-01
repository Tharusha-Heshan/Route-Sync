import React from "react";
import { NavLink } from "react-router-dom";
import { BusFront } from "lucide-react";

const PRIMARY_LINKS = [
  { to: "/", label: "Track buses", end: true },
  { to: "/owner", label: "Owner console" },
];

const DEV_LINKS = [
  { to: "/mock-buses", label: "Mock buses" },
  { to: "/graph", label: "Route graph" },
];

const STATUS_COPY = {
  CONNECTED: { label: "Live", dot: "ui-dot--live" },
  CONNECTING: { label: "Connecting", dot: "ui-dot--wait" },
  DISCONNECTED: { label: "Offline", dot: "ui-dot--off" },
};

// NavLink sets aria-current="page" on the active link, which the CSS keys off.
function Link({ to, label, end }) {
  return (
    <NavLink to={to} end={end} className="ui-nav-link">
      {label}
    </NavLink>
  );
}

/**
 * Shared top bar. `title` names the current context, `children` go on the right.
 */
export default function AppTopbar({ title, connection, children }) {
  const status = connection ? STATUS_COPY[connection] || STATUS_COPY.DISCONNECTED : null;

  return (
    <header className="ui-topbar">
      <NavLink to="/" className="ui-brand" aria-label="BusTrack home">
        <span className="ui-brand-mark">
          <BusFront size={16} />
        </span>
        <span className="ui-brand-word">BusTrack</span>
      </NavLink>

      {title && <div className="ui-topbar-title">{title}</div>}

      <nav className="ui-nav topbar-nav" aria-label="Main">
        {PRIMARY_LINKS.map((l) => (
          <Link key={l.to} {...l} />
        ))}
        <span className="topbar-nav-sep" aria-hidden="true" />
        {DEV_LINKS.map((l) => (
          <Link key={l.to} {...l} />
        ))}
      </nav>

      <div className="ui-topbar-spacer" />

      {children}

      {status && (
        <span className="ui-status topbar-connection" title="Live data connection">
          <span className={`ui-dot ${status.dot}`} />
          {status.label}
        </span>
      )}
    </header>
  );
}
