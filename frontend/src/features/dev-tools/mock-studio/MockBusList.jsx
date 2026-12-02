import React from "react";
import { Trash2, Eye, Edit3, ArrowLeftRight } from "lucide-react";
import { isBusMock } from "./useMockBusList";

/** "All buses" view: filter chips and one card per bus with live, edit, reverse and delete actions. */
export default function MockBusList({
  actionLoadingId,
  busFilter,
  confirmDeleteId,
  filteredBuses,
  handleDeleteMockBus,
  handleReverseBusRoute,
  handleStartEdit,
  handleToggleBusStatus,
  mockBuses,
  mockBusesLoading,
  previewBus,
  setBusFilter,
  setConfirmDeleteId,
  setPreviewBus,
}) {
  return (
    <div className="studio-view">
      <div className="ui-chips" role="group" aria-label="Filter buses">
        {[
          { value: "all", label: "All", count: mockBuses.length },
          { value: "mock", label: "Mock", count: mockBuses.filter(isBusMock).length },
          { value: "owner", label: "Owner registered", count: mockBuses.filter((b) => !isBusMock(b)).length },
        ].map((f) => (
          <button
            key={f.value}
            type="button"
            className="ui-chip"
            aria-pressed={busFilter === f.value}
            onClick={() => setBusFilter(f.value)}
          >
            {f.label}
            <span className="ui-num">{f.count}</span>
          </button>
        ))}
      </div>

      {mockBusesLoading && (
        <div className="ui-loading">
          <span className="ui-spinner" />
          Loading buses
        </div>
      )}

      {!mockBusesLoading && filteredBuses.length === 0 && (
        <div className="ui-empty">
          <strong>No buses here</strong>
          <span>Create a mock bus or reset to the default routes</span>
        </div>
      )}

      {!mockBusesLoading && filteredBuses.length > 0 && (
        <ul className="studio-bus-list">
          {filteredBuses.map((bus) => {
            const isPreviewed = previewBus?.id === bus.id;
            const isMock = isBusMock(bus);
            const isActive = bus.active !== false;
            const isReverse = bus.travelDirection === "REVERSE";
            const busy = actionLoadingId === bus.id;

            return (
              <li key={bus.id} className={`studio-bus ${isPreviewed ? "is-selected" : ""}`}>
                <div className="studio-bus-top">
                  <span className={`ui-plate ${isMock && isActive ? "ui-plate--live" : ""}`}>{bus.routeNumber}</span>
                  <div className="studio-bus-heading">
                    <span className="studio-bus-route">
                      {isReverse
                        ? `${bus.destinationCity || "End"} → ${bus.originCity || "Start"}`
                        : `${bus.originCity || "Start"} → ${bus.destinationCity || "End"}`}
                    </span>
                    <span className="studio-bus-meta">
                      <span className="ui-mono">{bus.plateNumber}</span>
                      <span>{bus.busType || "Standard"}</span>
                      <span>{isMock ? "Mock" : "Owner"}</span>
                    </span>
                  </div>

                  {isMock ? (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isActive}
                      onClick={() => handleToggleBusStatus(bus.id)}
                      disabled={busy}
                      className="studio-bus-toggle"
                      title={isActive ? "Park this bus" : "Start driving"}
                    >
                      <span className="ui-switch" aria-checked={isActive} />
                    </button>
                  ) : (
                    <span className="ui-tag" title="Managed from the owner console">
                      Owner managed
                    </span>
                  )}
                </div>

                <div className="studio-bus-actions">
                  <button
                    type="button"
                    onClick={() => setPreviewBus(isPreviewed ? null : bus)}
                    className={`ui-btn ui-btn--ghost ui-btn--sm ${isPreviewed ? "is-active" : ""}`}
                    aria-pressed={isPreviewed}
                  >
                    <Eye size={14} />
                    {isPreviewed ? "Hide" : "Show on map"}
                  </button>

                  {isMock && (
                    <>
                      <button type="button" onClick={() => handleStartEdit(bus)} className="ui-btn ui-btn--ghost ui-btn--sm">
                        <Edit3 size={14} />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReverseBusRoute(bus.id)}
                        disabled={busy}
                        className="ui-btn ui-btn--ghost ui-btn--sm"
                      >
                        <ArrowLeftRight size={14} />
                        {busy ? "Switching" : "Reverse"}
                      </button>
                    </>
                  )}

                  <span className="ui-topbar-spacer" />

                  {isMock &&
                    (confirmDeleteId === bus.id ? (
                      <span className="studio-confirm">
                        <button
                          type="button"
                          onClick={() => handleDeleteMockBus(bus.id)}
                          className="ui-btn ui-btn--danger ui-btn--sm"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="ui-btn ui-btn--ghost ui-btn--sm"
                        >
                          Keep
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(bus.id)}
                        className="ui-icon-btn"
                        aria-label={`Delete route ${bus.routeNumber}`}
                        title="Delete"
                      >
                        <Trash2 size={16} />
                      </button>
                    ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
