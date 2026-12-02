import React, { useState } from "react";
import { Wrench } from "lucide-react";

/** Developer menu on the map: coverage hexagons and the road snapping inspector. */
export default function DevToolsDock({ selectedRoute, h3Layers, showH3Hexagons, setShowH3Hexagons, devMode, setDevMode }) {
  const [devMenuOpen, setDevMenuOpen] = useState(false);

  return (
      <div className="dev-dock">
        {devMenuOpen && (
          <div className="dev-menu ui-floating" role="dialog" aria-label="Developer tools">
            <div className="ui-eyebrow">Developer</div>

            {selectedRoute && h3Layers && (
              <button
                type="button"
                className="dev-menu-row"
                role="switch"
                aria-checked={showH3Hexagons}
                onClick={() => setShowH3Hexagons((prev) => !prev)}
              >
                <span>
                  Coverage hexagons
                  <span className="ui-hint">Walking reach around the route</span>
                </span>
                <span className="ui-switch" aria-checked={showH3Hexagons} />
              </button>
            )}

            <button
              type="button"
              className="dev-menu-row"
              role="switch"
              aria-checked={devMode}
              onClick={() => setDevMode((prev) => !prev)}
            >
              <span>
                Road snapping inspector
                <span className="ui-hint">Where trips join the road</span>
              </span>
              <span className="ui-switch" aria-checked={devMode} />
            </button>

            {selectedRoute && h3Layers && showH3Hexagons && (
              <ul className="dev-legend">
                <li>
                  <span className="dev-swatch dist0" />
                  On the route
                  <span className="ui-mono ui-muted">{h3Layers.dist0?.length || 0}</span>
                </li>
                <li>
                  <span className="dev-swatch dist1" />
                  Within 300 m
                  <span className="ui-mono ui-muted">{h3Layers.dist1?.length || 0}</span>
                </li>
                <li>
                  <span className="dev-swatch dist2" />
                  Within 600 m
                  <span className="ui-mono ui-muted">{h3Layers.dist2?.length || 0}</span>
                </li>
              </ul>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setDevMenuOpen((prev) => !prev)}
          className={`ui-btn ui-btn--secondary ui-btn--sm dev-dock-btn ${devMenuOpen ? "is-open" : ""}`}
          aria-expanded={devMenuOpen}
        >
          <Wrench size={14} />
          Developer
        </button>
      </div>
  );
}
