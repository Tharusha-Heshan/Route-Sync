import React from "react";
import { ArrowLeft, ArrowRight, Clock, TriangleAlert, Info } from "lucide-react";
import PassengerLocationField from "./PassengerLocationField";
import { formatMeters } from "@/features/passenger/lib/busProgress";
import DemoBusTag from "@/components/bus/DemoBusTag";
import { isDemoBus } from "@/lib/demoBus";

export default function LiveTrackingCard({
  selectedBus,
  liveSelectedBus,
  passengerLocation,
  passengerLocationLoading,
  passengerLocationError,
  passengerRouteWarning,
  passengerRouteDistance,
  progress,
  pinPickerMode,
  setPinPickerMode,
  handleUsePassengerCurrentLocation,
  handleClearPassengerLocation,
  setPassengerLocation,
  setPassengerLocationError,
  onBack,
}) {
  if (!selectedBus) return null;

  const isLive = Boolean(liveSelectedBus);
  const isScheduled = !isLive && Boolean(selectedBus.nextDepartureTime);
  const activeDirection = isLive
    ? selectedBus.travelDirection || "FORWARD"
    : selectedBus.nextTripDirection || selectedBus.travelDirection || "FORWARD";
  const isReverse = activeDirection === "REVERSE";

  const origin = selectedBus.originCity || selectedBus.originLocation?.cityName || "Origin";
  const destination =
    selectedBus.destinationCity || selectedBus.destinationLocation?.cityName || "Destination";
  const from = isReverse ? destination : origin;
  const to = isReverse ? origin : destination;

  const status = progress?.status || "no-location";
  const hasEta = ["approaching", "soon", "arriving"].includes(status);
  const distanceValue = hasEta ? formatMeters(progress.remainingMeters) : "—";
  const etaValue = status === "arriving" ? "Now" : hasEta ? `${progress.etaMinutes} min` : "—";

  const statsHint =
    status === "no-location"
      ? "Set your stop to see when this bus reaches you"
      : status === "not-live"
      ? "This bus is not sharing its location right now"
      : status === "no-route"
      ? "This bus has no saved route, so the arrival time is unavailable"
      : status === "approaching" || status === "soon"
      ? progress.source === "traffic"
        ? "Includes current traffic"
        : "Estimated from distance, traffic not included yet"
      : null;

  return (
    <div className="planner-view ui-enter">
      {onBack && (
        <button type="button" onClick={onBack} className="ui-btn ui-btn--ghost ui-btn--sm detail-back">
          <ArrowLeft size={16} />
          All buses
        </button>
      )}

      <header className="detail-header">
        <span className={`ui-plate ui-plate--lg ${isLive ? "ui-plate--live" : ""}`}>
          {selectedBus.routeNumber || "—"}
        </span>
        <div className="detail-heading">
          <h2 className="detail-title">
            <span>{from}</span>
            <ArrowRight size={16} />
            <span>{to}</span>
          </h2>
          <div className="detail-meta">
            <span className="ui-mono">{selectedBus.plateNumber || selectedBus.id}</span>
            {isDemoBus(selectedBus) && <DemoBusTag label="Demo bus" />}
            {isLive ? (
              <span className="ui-status">
                <span className="ui-dot ui-dot--live" />
                Live
              </span>
            ) : isScheduled ? (
              <span className="ui-status">
                <Clock size={14} />
                Departs <span className="ui-num">{selectedBus.nextDepartureTime}</span>
              </span>
            ) : (
              <span className="ui-status ui-muted">
                <span className="ui-dot ui-dot--off" />
                Offline
              </span>
            )}
          </div>
        </div>
      </header>

      {status === "passed" ? (
        <div className="ui-notice ui-notice--warning">
          <TriangleAlert size={16} />
          <div>
            <strong>This bus has already passed your stop</strong>
            {selectedBus.nextDepartureTime
              ? <span>Its next trip leaves at <span className="ui-num">{selectedBus.nextDepartureTime}</span></span>
              : <span>Check the other buses on this route</span>}
            {onBack && (
              <div className="detail-notice-action">
                <button type="button" onClick={onBack} className="ui-btn ui-btn--secondary ui-btn--sm">
                  See other buses
                </button>
              </div>
            )}
          </div>
        </div>
      ) : status === "no-stop-here" ? null : (
        <>
          <div className="ui-stats">
            <div className="ui-stat">
              <span className="ui-stat-label">Distance to your stop</span>
              <span className="ui-stat-value">{distanceValue}</span>
            </div>
            <div className="ui-stat">
              <span className="ui-stat-label">Arrives in</span>
              <span className="ui-stat-value">{etaValue}</span>
            </div>
          </div>
          {statsHint && <p className="ui-hint detail-stats-hint">{statsHint}</p>}
        </>
      )}

      {status === "soon" && (
        <div className="ui-notice ui-notice--warning" role="status">
          <Clock size={16} />
          <div>
            <strong>Reaches your stop in about {progress.etaMinutes} min</strong>
            <span>You may miss it if you are not there yet</span>
          </div>
        </div>
      )}

      {status === "arriving" && (
        <div className="ui-notice ui-notice--warning" role="status">
          <Clock size={16} />
          <div>
            <strong>This bus is at your stop now</strong>
          </div>
        </div>
      )}

      {status === "no-stop-here" && (
        <div className="ui-notice">
          <Info size={16} />
          <div>
            <strong>Doesn't stop near you</strong>
            <span>This bus runs non-stop on the expressway here</span>
          </div>
        </div>
      )}

      {status === "off-route" && (
        <div className="ui-notice">
          <Info size={16} />
          This bus is away from its route, so the arrival time is unclear
        </div>
      )}

      {passengerRouteWarning && (
        <div className="ui-notice ui-notice--warning">
          <TriangleAlert size={16} />
          <div>
            <strong>You are away from this route</strong>
            <span>{passengerRouteWarning}</span>
            {passengerRouteDistance !== null && (
              <span>
                {" "}
                About <span className="ui-num">{(passengerRouteDistance / 1000).toFixed(1)} km</span> from the nearest stop
              </span>
            )}
          </div>
        </div>
      )}

      <section className="detail-section">
        <PassengerLocationField
          passengerLocation={passengerLocation}
          passengerLocationLoading={passengerLocationLoading}
          passengerLocationError={passengerLocationError}
          handleUsePassengerCurrentLocation={handleUsePassengerCurrentLocation}
          handleClearPassengerLocation={handleClearPassengerLocation}
          setPassengerLocation={setPassengerLocation}
          setPassengerLocationError={setPassengerLocationError}
          pinPickerMode={pinPickerMode}
          setPinPickerMode={setPinPickerMode}
        />
      </section>
    </div>
  );
}
