import React, { useState } from "react";
import { ArrowRight, ArrowLeftRight, Radio, Square, Trash2, X, TriangleAlert, Clock, Pencil, Info } from "lucide-react";

function Modal({ title, children, actions, tone }) {
  return (
    <div className="ui-modal-overlay" role="presentation">
      <div className="ui-modal ui-enter" role="dialog" aria-modal="true" aria-label={title}>
        <h3 className={`ui-modal-title ${tone === "danger" ? "is-danger" : ""}`}>{title}</h3>
        <div className="ui-modal-body">{children}</div>
        <div className="ui-modal-actions">{actions}</div>
      </div>
    </div>
  );
}

function formatDistance(meters) {
  const m = Number(meters) || 0;
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

function formatCountdown(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s} s`;
  const m = Math.ceil(s / 60);
  return `about ${m} min`;
}

export default function OwnerLiveGpsHud({
  registeredBus,
  isSharing,
  currentPos,
  gpsError,
  isToggling,
  handleToggleActive,
  showDeleteModal,
  setShowDeleteModal,
  isDeleting,
  handleDeleteBus,
  handleSwitchDirection,
  handleSaveNextTrip,
  isUpdatingDirection,
  onEditRoute,
  routeWarning,
  autoStopNotice,
  onDismissAutoStop,
}) {
  const [showDirectionModal, setShowDirectionModal] = useState(false);
  const [customTime, setCustomTime] = useState("");
  const [selectedNextDir, setSelectedNextDir] = useState(
    registeredBus?.nextTripDirection ||
      (registeredBus?.travelDirection === "REVERSE" ? "FORWARD" : "REVERSE")
  );

  const isReverse = registeredBus?.travelDirection === "REVERSE";
  const origin = registeredBus?.originCity || "—";
  const destination = registeredBus?.destinationCity || "—";

  const middleCount = Array.isArray(registeredBus?.waypoints) ? registeredBus.waypoints.length : 0;
  const stopCount = registeredBus?.originLocation && registeredBus?.destinationLocation ? middleCount + 2 : 0;

  const currentFrom = isReverse ? destination : origin;
  const currentTo = isReverse ? origin : destination;
  const targetFrom = currentTo;
  const targetTo = currentFrom;
  const targetDirection = isReverse ? "FORWARD" : "REVERSE";

  const onConfirmSwitchDirection = async () => {
    setShowDirectionModal(false);
    if (handleSwitchDirection) await handleSwitchDirection(targetDirection);
  };

  const onSaveSchedule = () => {
    if (!customTime) return;
    if (handleSaveNextTrip) handleSaveNextTrip(customTime, selectedNextDir);
  };

  const onClearSchedule = () => {
    setCustomTime("");
    if (handleSaveNextTrip) handleSaveNextTrip("", selectedNextDir);
  };

  return (
    <>
      <section className="owner-bus ui-card">
        <header className="owner-bus-head">
          <span className={`ui-plate ui-plate--lg ${isSharing ? "ui-plate--live" : ""}`}>
            {registeredBus.routeNumber || "—"}
          </span>
          <div className="owner-bus-heading">
            <h2 className="owner-bus-title">
              <span>{currentFrom}</span>
              <ArrowRight size={16} />
              <span>{currentTo}</span>
            </h2>
            <span className="ui-mono ui-muted owner-bus-plate">{registeredBus.plateNumber}</span>
          </div>
        </header>

        <div className={`owner-sharing ${isSharing ? "is-live" : ""}`}>
          <span className="ui-status">
            <span className={`ui-dot ${isSharing ? "ui-dot--live" : "ui-dot--off"}`} />
            {isSharing ? "Passengers can see your bus" : "Your bus is hidden from passengers"}
          </span>
          <button
            type="button"
            onClick={handleToggleActive}
            disabled={isToggling}
            className={`ui-btn ui-btn--lg ui-btn--block ${isSharing ? "ui-btn--secondary" : "ui-btn--primary"}`}
          >
            {isToggling ? (
              <>
                <span className="ui-spinner" />
                Updating
              </>
            ) : isSharing ? (
              <>
                <Square size={16} />
                Stop sharing location
              </>
            ) : (
              <>
                <Radio size={16} />
                Start sharing location
              </>
            )}
          </button>
        </div>

        {isSharing && routeWarning && (
          <div className="ui-notice ui-notice--warning" role="status">
            <TriangleAlert size={16} />
            <span>
              <strong>You are off your route</strong> ({formatDistance(routeWarning.meters)} away). Sharing stops in{" "}
              {formatCountdown(routeWarning.seconds)} unless you return to it.
            </span>
          </div>
        )}

        {!isSharing && autoStopNotice && (
          <div className="ui-notice ui-notice--warning" role="status">
            <Info size={16} />
            <span>
              <strong>Sharing stopped automatically</strong> at {autoStopNotice.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.
              Your bus left its route{autoStopNotice.meters ? ` (${formatDistance(autoStopNotice.meters)} away)` : ""}, so passengers no longer see it. Start sharing again when your next trip begins.
            </span>
            <button type="button" className="ui-icon-btn" onClick={onDismissAutoStop} aria-label="Dismiss">
              <X size={14} />
            </button>
          </div>
        )}

        {gpsError && (
          <div className="ui-notice ui-notice--error">
            <TriangleAlert size={16} />
            {gpsError}
          </div>
        )}

        <div className="ui-kv">
          <div className="ui-kv-row">
            <span>Speed</span>
            <span>{currentPos ? `${currentPos.speed || 0} km/h` : "—"}</span>
          </div>
          <div className="ui-kv-row">
            <span>Position</span>
            <span className="ui-mono owner-coords">
              {currentPos ? `${currentPos.lat.toFixed(5)}, ${currentPos.lng.toFixed(5)}` : "Not sharing"}
            </span>
          </div>
          <div className="ui-kv-row">
            <span>Bus ID</span>
            <span className="ui-mono owner-coords">{registeredBus.busId}</span>
          </div>
        </div>
      </section>

      <section className="owner-section">
        <div className="owner-section-head">
          <h3 className="ui-section-title">Route</h3>
          {stopCount > 0 && <span className="ui-tag">{stopCount} stops</span>}
        </div>
        <p className="ui-section-hint">
          {origin} → {destination}
          {middleCount > 0 ? ` via ${middleCount} stop${middleCount === 1 ? "" : "s"}` : ""}. Change the plate, route number or stops if they are wrong or your route changed.
        </p>
        <button type="button" onClick={onEditRoute} className="ui-btn ui-btn--secondary ui-btn--block">
          <Pencil size={16} />
          Edit bus and route
        </button>
      </section>

      <section className="owner-section">
        <div className="owner-section-head">
          <h3 className="ui-section-title">Direction</h3>
          <span className="ui-tag">{isReverse ? "Return trip" : "Outbound trip"}</span>
        </div>
        <p className="ui-section-hint">
          Passengers searching from {currentFrom} to {currentTo} will find you. Switch when you turn around at the end of the route.
        </p>
        <button
          type="button"
          onClick={() => setShowDirectionModal(true)}
          disabled={isUpdatingDirection}
          className="ui-btn ui-btn--secondary ui-btn--block"
        >
          {isUpdatingDirection ? (
            <>
              <span className="ui-spinner" />
              Switching
            </>
          ) : (
            <>
              <ArrowLeftRight size={16} />
              Switch to {targetFrom} → {targetTo}
            </>
          )}
        </button>
      </section>

      {!isSharing && (
        <section className="owner-section">
          <div className="owner-section-head">
            <h3 className="ui-section-title">Next trip</h3>
            {registeredBus.nextDepartureTime && (
              <span className="ui-tag ui-tag--accent">
                <Clock size={12} />
                <span className="ui-num">{registeredBus.nextDepartureTime}</span>
              </span>
            )}
          </div>
          <p className="ui-section-hint">
            {registeredBus.nextDepartureTime
              ? `Passengers see you leaving at ${registeredBus.nextDepartureTime}, ${
                  registeredBus.nextTripDirection === "REVERSE"
                    ? `${destination} to ${origin}`
                    : `${origin} to ${destination}`
                }`
              : "While you are not sharing, tell passengers when you leave next"}
          </p>

          <div className="ui-field">
            <label className="ui-label" htmlFor="next-dir">
              Direction
            </label>
            <select
              id="next-dir"
              value={selectedNextDir}
              onChange={(e) => setSelectedNextDir(e.target.value)}
              className="ui-input"
            >
              <option value="FORWARD">
                {origin} → {destination}
              </option>
              <option value="REVERSE">
                {destination} → {origin}
              </option>
            </select>
          </div>

          <div className="ui-field">
            <label className="ui-label" htmlFor="next-time">
              Departure time
            </label>
            <div className="owner-time-row">
              <input
                id="next-time"
                type="time"
                value={customTime}
                onChange={(e) => setCustomTime(e.target.value)}
                className="ui-input"
              />
              <button type="button" onClick={onSaveSchedule} disabled={!customTime} className="ui-btn ui-btn--primary">
                Save
              </button>
              {registeredBus.nextDepartureTime && (
                <button type="button" onClick={onClearSchedule} className="ui-btn ui-btn--ghost">
                  <X size={16} />
                  Clear
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="owner-section owner-danger">
        <button type="button" onClick={() => setShowDeleteModal(true)} className="ui-btn ui-btn--ghost ui-btn--sm owner-delete">
          <Trash2 size={14} />
          Remove this bus
        </button>
      </section>

      {showDirectionModal && (
        <Modal
          title="Switch direction"
          actions={
            <>
              <button type="button" onClick={() => setShowDirectionModal(false)} className="ui-btn ui-btn--secondary">
                Cancel
              </button>
              <button type="button" onClick={onConfirmSwitchDirection} className="ui-btn ui-btn--primary">
                Switch direction
              </button>
            </>
          }
        >
          <div className="owner-modal-route">
            <span>{targetFrom}</span>
            <ArrowRight size={16} />
            <span>{targetTo}</span>
          </div>
          <p>Your stops run in reverse order and passengers searching this way will find your bus.</p>
        </Modal>
      )}

      {showDeleteModal && (
        <Modal
          title="Remove this bus?"
          tone="danger"
          actions={
            <>
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                disabled={isDeleting}
                className="ui-btn ui-btn--secondary"
              >
                Cancel
              </button>
              <button type="button" onClick={handleDeleteBus} disabled={isDeleting} className="ui-btn ui-btn--danger-solid">
                {isDeleting ? (
                  <>
                    <span className="ui-spinner" />
                    Removing
                  </>
                ) : (
                  "Remove bus"
                )}
              </button>
            </>
          }
        >
          <p>
            Bus <span className="ui-mono">{registeredBus.plateNumber}</span> and its route are deleted and live tracking stops. This cannot be undone.
          </p>
        </Modal>
      )}
    </>
  );
}
