import React, { useState } from "react";
import { Info, X } from "lucide-react";

const DISMISSED_KEY = "routesync.demoNoticeDismissed";

function wasDismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Tells visitors that the buses marked Demo are simulated, so nobody mistakes them for real registered
 * buses. Shown while demo buses are on the map, until dismissed (each bus keeps its own Demo label).
 */
export default function DemoBusesNotice({ visible }) {
  const [dismissed, setDismissed] = useState(wasDismissed);
  if (!visible || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // private mode: hide for this visit only
    }
  };

  return (
    <div className="ui-notice demo-notice" role="note">
      <Info size={16} />
      <div>
        <strong>Buses marked Demo are simulated</strong>
        They drive real roads to show how RouteSync works. They aren't real registered buses.
      </div>
      <button type="button" className="ui-icon-btn demo-notice-close" onClick={dismiss}
              aria-label="Dismiss demo bus notice">
        <X size={14} />
      </button>
    </div>
  );
}
