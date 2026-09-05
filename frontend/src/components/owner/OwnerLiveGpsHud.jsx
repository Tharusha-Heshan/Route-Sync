import React from "react";
import { Bus, Radio, EyeOff, Trash2, RefreshCw, X, ShieldAlert } from "lucide-react";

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
}) {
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
            label="Route"
            value={`${registeredBus.originCity || "-"} → ${
              registeredBus.destinationCity || "-"
            }`}
            valueColor="#3b82f6"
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

        <button
          onClick={handleToggleActive}
          disabled={isToggling}
          className={`owner-toggle-sharing-btn ${isSharing ? "stop" : "start"}`}
          style={{
            opacity: isToggling ? 0.7 : 1,
            cursor: isToggling ? "not-allowed" : "pointer",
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

        <div style={{ textAlign: "center" }}>
          <button
            onClick={() => setShowDeleteModal(true)}
            className="owner-delete-trigger-btn"
          >
            <Trash2 size={12} />
            Deregister & Delete Bus
          </button>
        </div>
      </div>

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
