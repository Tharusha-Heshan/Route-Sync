import React from "react";

/** Dev overlay for a single-bus option: where the trip joins and leaves the bus route. */
export default function RoadSnappingInspector({ route }) {
  return (
    <section className="dev-inspector ui-floating ui-enter" aria-label="Road snapping inspector">
      <header className="dev-inspector-head">
        <span className="ui-section-title">Road snapping</span>
        <span className="ui-tag">
          {(route.travelDirection || "FORWARD") === "REVERSE" ? "Reverse" : "Forward"}
        </span>
      </header>

      <div className="dev-inspector-route">
        <span className="ui-plate ui-plate--sm">{route.routeNumber}</span>
        <span>
          {route.originCity} to {route.destinationCity}
        </span>
      </div>

      <div className="ui-kv">
        <div className="ui-kv-row">
          <span>Ride distance</span>
          <span>{route.rideDistanceKm > 0 ? `${route.rideDistanceKm} km` : "—"}</span>
        </div>
        <div className="ui-kv-row">
          <span>Vertices travelled</span>
          <span>
            {Math.abs(route.alightPolylineIndex - route.boardPolylineIndex)}
          </span>
        </div>
        <div className="ui-kv-row">
          <span>GPS</span>
          <span className="ui-status">
            <span className={`ui-dot ${route.hasLiveBus ? "ui-dot--live" : "ui-dot--off"}`} />
            {route.hasLiveBus ? "Live" : "Static route"}
          </span>
        </div>
      </div>

      {[
        {
          title: "Boarding",
          index: route.boardPolylineIndex,
          lat: route.boardStopLat,
          lng: route.boardStopLng,
          walkLabel: "Walk to road",
          walk: route.pickupWalkMeters,
          hex: route.pickupHex,
          level: route.pickupDistanceLevel,
        },
        {
          title: "Drop-off",
          index: route.alightPolylineIndex,
          lat: route.alightStopLat,
          lng: route.alightStopLng,
          walkLabel: "Walk to destination",
          walk: route.dropoffWalkMeters,
          hex: route.dropoffHex,
          level: route.dropoffDistanceLevel,
        },
      ].map((p) => (
        <div key={p.title} className="dev-inspector-group">
          <div className="ui-eyebrow">{p.title}</div>
          <div className="ui-kv">
            <div className="ui-kv-row">
              <span>Snapped vertex</span>
              <span className="ui-mono">
                #{p.index} of {route.totalPolylinePoints}
              </span>
            </div>
            <div className="ui-kv-row">
              <span>Road point</span>
              <span className="ui-mono">
                {p.lat?.toFixed(5)}, {p.lng?.toFixed(5)}
              </span>
            </div>
            <div className="ui-kv-row">
              <span>{p.walkLabel}</span>
              <span>{p.walk} m</span>
            </div>
            <div className="ui-kv-row">
              <span>H3 cell</span>
              <span className="ui-mono">
                {p.hex} · L{p.level}
              </span>
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}
