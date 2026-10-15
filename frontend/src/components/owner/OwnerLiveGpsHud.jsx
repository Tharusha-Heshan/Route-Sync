import React, { useState } from "react";
import {
  Bus,
  Radio,
  EyeOff,
  Trash2,
  RefreshCw,
  X,
  ShieldAlert,
  ArrowLeftRight,
  Clock,
  Calendar,
  Check,
} from "lucide-react";

function Row({ label, value, valueColor }) {
  return (
    <div className="owner-bus-detail-row">
      <span className="owner-bus-detail-label">{label}</span>
      <span
        className="owner-bus-detail-val"
        style={{ color: valueColor || "#f8fafc" }}
      >
        {value}
      </span>
    </div>
  );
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
}) {
  const [showDirectionModal, setShowDirectionModal] = useState(false);
  const [customTime, setCustomTime] = useState("");
  const [selectedNextDir, setSelectedNextDir] = useState(
    registeredBus?.nextTripDirection ||
      (registeredBus?.travelDirection === "REVERSE" ? "FORWARD" : "REVERSE")
  );

  const isReverse = registeredBus?.travelDirection === "REVERSE";

  const currentOrigin = isReverse
    ? registeredBus?.destinationCity || "-"
    : registeredBus?.originCity || "-";

  const currentDestination = isReverse
    ? registeredBus?.originCity || "-"
    : registeredBus?.destinationCity || "-";

  const targetOrigin = isReverse
    ? registeredBus?.originCity || "-"
    : registeredBus?.destinationCity || "-";

  const targetDestination = isReverse
    ? registeredBus?.destinationCity || "-"
    : registeredBus?.originCity || "-";

  const targetDirection = isReverse ? "FORWARD" : "REVERSE";

  const onConfirmSwitchDirection = async () => {
    setShowDirectionModal(false);
    if (handleSwitchDirection) {
      await handleSwitchDirection(targetDirection);
    }
  };

  const onSaveSchedule = () => {
    if (!customTime) return;
    if (handleSaveNextTrip) {
      handleSaveNextTrip(customTime, selectedNextDir);
    }
  };

  const onClearSchedule = () => {
    setCustomTime("");
    if (handleSaveNextTrip) {
      handleSaveNextTrip("", selectedNextDir);
    }
  };

  return (
    <>
      <div className="owner-card-panel">
        <div className="owner-bus-card-header">
          <div
            className={`owner-bus-icon-container ${isSharing ? "live" : "idle"}`}
          >
            <Bus size={22} color={isSharing ? "#10b981" : "#f59e0b"} />
          </div>

          <div>
            <div className="owner-bus-card-title">Your Registered Bus</div>
            <div className="owner-bus-card-id">ID: {registeredBus.busId}</div>
          </div>

          <span className={`owner-bus-status-tag ${isSharing ? "live" : "idle"}`}>
            {isSharing ? "● LIVE" : "◌ IDLE"}
          </span>
        </div>

        <div className="owner-bus-details-table">
          <Row label="Plate Number" value={registeredBus.plateNumber} />
          <Row
            label="Route Number"
            value={registeredBus.routeNumber || "—"}
            valueColor="#f59e0b"
          />
          <Row
            label="Current Direction"
            value={`${currentOrigin} → ${currentDestination}`}
            valueColor="#38bdf8"
          />
          {currentPos && (
            <Row
              label="Current Position"
              value={`${currentPos.lat.toFixed(5)}, ${currentPos.lng.toFixed(5)}`}
              valueColor="#34d399"
            />
          )}
        </div>

        {gpsError && (
          <div className="owner-gps-error">
            <X size={14} />
            {gpsError}
          </div>
        )}

        {/* DIRECTION SWITCH CARD */}
        <div className="owner-direction-card">
          <div className="owner-direction-header">
            <span className="owner-direction-title">Active Travel Leg</span>
            <span
              style={{
                fontSize: "0.7rem",
                color: isReverse ? "#a855f7" : "#38bdf8",
                fontWeight: 600,
                textTransform: "uppercase",
              }}
            >
              {isReverse ? "Return Trip" : "Outbound Trip"}
            </span>
          </div>

          <div className="owner-direction-display">
            <span>{currentOrigin}</span>
            <span style={{ color: "#64748b" }}>→</span>
            <span>{currentDestination}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowDirectionModal(true)}
            disabled={isUpdatingDirection}
            className="owner-switch-dir-btn"
          >
            {isUpdatingDirection ? (
              <>
                <RefreshCw
                  size={14}
                  style={{ animation: "spin 1s linear infinite" }}
                />
                Switching direction...
              </>
            ) : (
              <>
                <ArrowLeftRight size={14} />
                Switch Direction to {targetOrigin} → {targetDestination}
              </>
            )}
          </button>
        </div>

        {/* TOGGLE LOCATION SHARING BUTTON */}
        <button
          onClick={handleToggleActive}
          disabled={isToggling}
          className={`owner-toggle-sharing-btn ${isSharing ? "stop" : "start"}`}
          style={{
            opacity: isToggling ? 0.7 : 1,
            cursor: isToggling ? "not-allowed" : "pointer",
            marginTop: "1rem",
          }}
        >
          {isToggling ? (
            <>
              <RefreshCw
                size={16}
                style={{ animation: "spin 1s linear infinite" }}
              />
              Updating status...
            </>
          ) : isSharing ? (
            <>
              <EyeOff size={16} />
              Stop Location Sharing
            </>
          ) : (
            <>
              <Radio size={16} />
              Resume Location Sharing
            </>
          )}
        </button>

        {/* NEXT TRIP SCHEDULER (WHEN NOT SHARING / IDLE) */}
        {!isSharing && (
          <div className="owner-next-trip-card">
            <div className="owner-next-trip-title">
              <Clock size={15} />
              <span>Schedule Next Trip Departure</span>
            </div>

            {registeredBus.nextDepartureTime && (
              <div className="owner-next-trip-badge">
                <Calendar size={13} />
                <span>
                  Scheduled: {registeredBus.nextDepartureTime} (
                  {registeredBus.nextTripDirection === "REVERSE"
                    ? `${registeredBus.destinationCity} → ${registeredBus.originCity}`
                    : `${registeredBus.originCity} → ${registeredBus.destinationCity}`}
                  )
                </span>
              </div>
            )}

            <div className="owner-next-trip-inputs">
              <div
                style={{
                  display: "flex",
                  gap: 6,
                  alignItems: "center",
                  marginTop: 2,
                }}
              >
                <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                  Next direction:
                </label>
                <select
                  value={selectedNextDir}
                  onChange={(e) => setSelectedNextDir(e.target.value)}
                  style={{
                    flex: 1,
                    padding: "4px 8px",
                    borderRadius: 6,
                    background: "#0b1120",
                    color: "#fff",
                    border: "1px solid rgba(255,255,255,0.12)",
                    fontSize: "0.78rem",
                  }}
                >
                  <option value="FORWARD">
                    {registeredBus.originCity} → {registeredBus.destinationCity}
                  </option>
                  <option value="REVERSE">
                    {registeredBus.destinationCity} → {registeredBus.originCity}
                  </option>
                </select>
              </div>

              <div className="owner-time-input-row" style={{ marginTop: 4 }}>
                <input
                  type="time"
                  value={customTime}
                  onChange={(e) => setCustomTime(e.target.value)}
                  className="owner-time-picker"
                />
                <button
                  type="button"
                  onClick={onSaveSchedule}
                  disabled={!customTime}
                  className="owner-save-next-trip-btn"
                >
                  <Check size={13} style={{ display: "inline", marginRight: 3 }} />
                  Set Schedule
                </button>

                {registeredBus.nextDepartureTime && (
                  <button
                    type="button"
                    onClick={onClearSchedule}
                    style={{
                      padding: "0.45rem 0.75rem",
                      border: "1px solid rgba(239, 68, 68, 0.3)",
                      borderRadius: "6px",
                      background: "rgba(239, 68, 68, 0.1)",
                      color: "#f87171",
                      fontSize: "0.78rem",
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <X size={12} />
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <div style={{ textAlign: "center", marginTop: "1rem" }}>
          <button
            onClick={() => setShowDeleteModal(true)}
            className="owner-delete-trigger-btn"
          >
            <Trash2 size={12} />
            Deregister & Delete Bus
          </button>
        </div>
      </div>

      {/* DIRECTION SWITCH CONFIRMATION MODAL */}
      {showDirectionModal && (
        <div className="modal-overlay">
          <div
            className="modal-content-card"
            style={{ borderColor: "rgba(56, 189, 248, 0.3)" }}
          >
            <div
              className="modal-header-danger"
              style={{ color: "#38bdf8", gap: 8 }}
            >
              <ArrowLeftRight size={22} />
              <h4 className="modal-title" style={{ color: "#38bdf8" }}>
                Confirm Direction Switch
              </h4>
            </div>

            <p className="modal-body-text">
              Are you sure you want to switch your active travel direction to:
            </p>

            <div
              style={{
                background: "rgba(56, 189, 248, 0.08)",
                border: "1px solid rgba(56, 189, 248, 0.25)",
                padding: "0.85rem",
                borderRadius: 8,
                textAlign: "center",
                marginBottom: "1rem",
              }}
            >
              <div
                style={{
                  fontSize: "1.05rem",
                  fontWeight: 700,
                  color: "#fff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 10,
                }}
              >
                <span>{targetOrigin}</span>
                <span style={{ color: "#38bdf8" }}>→</span>
                <span>{targetDestination}</span>
              </div>
              <div
                style={{
                  fontSize: "0.75rem",
                  color: "#94a3b8",
                  marginTop: 4,
                }}
              >
                Route waypoints & passenger search matching will reverse
                accordingly.
              </div>
            </div>

            <div className="modal-actions-row">
              <button
                type="button"
                onClick={() => setShowDirectionModal(false)}
                className="modal-cancel-btn"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={onConfirmSwitchDirection}
                className="modal-confirm-delete-btn"
                style={{
                  background: "linear-gradient(135deg, #0284c7, #0369a1)",
                }}
              >
                Yes, Switch Direction
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {showDeleteModal && (
        <div className="modal-overlay">
          <div className="modal-content-card">
            <div className="modal-header-danger">
              <ShieldAlert size={22} />
              <h4 className="modal-title">Confirm Permanent Deletion</h4>
            </div>

            <p className="modal-body-text">
              This will permanently remove your bus from the system and stop all
              live tracking. This action cannot be undone.
            </p>

            <div className="modal-actions-row">
              <button
                onClick={() => setShowDeleteModal(false)}
                disabled={isDeleting}
                className="modal-cancel-btn"
              >
                Cancel
              </button>

              <button
                onClick={handleDeleteBus}
                disabled={isDeleting}
                className="modal-confirm-delete-btn"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw
                      size={14}
                      style={{ animation: "spin 1s linear infinite" }}
                    />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 size={14} />
                    Yes, Delete
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
