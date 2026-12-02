import React from "react";
import { Check, Dices, ExternalLink, X, Edit3, ArrowUpDown, TriangleAlert } from "lucide-react";
import NominatimPlacePicker from "@/components/places/NominatimPlacePicker";
import { COLORS } from "@/lib/theme";

// Line colors for telling mock routes apart on the map. Toned to sit with the palette.
const COLOR_PRESETS = [
  COLORS.accent,
  COLORS.ink,
  "#1F8A5B",
  "#3E6FB0",
  "#B5487A",
  "#7A5BB0",
  "#2E9AA6",
  "#C8372D",
];

/** Create / edit view: bus details, start, stops and end (search or pin), route preview stats. */
export default function MockBusForm({
  busType,
  destinationCity,
  destinationLocation,
  editActiveStatus,
  editTravelDirection,
  editingBusId,
  fromName,
  h3Layers,
  handleAddTextWaypoint,
  handleCancelEdit,
  handleCreateMockBus,
  handleRandomPlate,
  handleRemoveWaypoint,
  handleSwapOriginDestination,
  navigate,
  newWaypointLocation,
  originCity,
  originLocation,
  plateNumber,
  renderPin,
  routeColor,
  routeNumber,
  routeStats,
  setBusType,
  setDestinationCity,
  setDestinationLocation,
  setEditActiveStatus,
  setEditTravelDirection,
  setNewWaypointLocation,
  setOriginCity,
  setOriginLocation,
  setPinPickerMode,
  setPlateNumber,
  setRouteColor,
  setRouteNumber,
  setSubmitSuccess,
  submitError,
  submitSuccess,
  submitting,
  toName,
  waypoints,
}) {
  return (
    <div className="studio-view">
      {submitSuccess && (
        <div className="ui-notice ui-notice--success studio-success">
          <Check size={16} />
          <div>
            <strong>{submitSuccess.wasEditing ? "Bus updated" : "Bus created"}</strong>
            Route {submitSuccess.routeNumber}, {submitSuccess.originCity} to {submitSuccess.destinationCity},{" "}
            {submitSuccess.active ? "is driving now" : "is saved and parked"}
            <div className="studio-success-actions">
              <button type="button" onClick={() => navigate("/")} className="ui-btn ui-btn--secondary ui-btn--sm">
                Try it in the planner
                <ExternalLink size={14} />
              </button>
              <button type="button" onClick={() => setSubmitSuccess(null)} className="ui-btn ui-btn--ghost ui-btn--sm">
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {submitError && (
        <div className="ui-notice ui-notice--error">
          <TriangleAlert size={16} />
          {submitError}
        </div>
      )}

      {editingBusId && (
        <div className="ui-notice studio-editing">
          <Edit3 size={16} />
          <div>
            <strong>
              Editing route {routeNumber || "draft"}
            </strong>
            <span className="ui-mono ui-muted">{editingBusId}</span>
          </div>
          <button type="button" onClick={handleCancelEdit} className="ui-btn ui-btn--ghost ui-btn--sm">
            Cancel
          </button>
        </div>
      )}

      <form onSubmit={handleCreateMockBus} className="studio-form">
        <section className="studio-section">
          <h3 className="ui-section-title">Bus</h3>
          <div className="studio-grid">
            <div className="ui-field">
              <label className="ui-label" htmlFor="mock-route">
                Route number
              </label>
              <input
                id="mock-route"
                type="text"
                value={routeNumber}
                onChange={(e) => setRouteNumber(e.target.value)}
                placeholder="120"
                className="ui-input ui-mono"
                required
              />
            </div>
            <div className="ui-field">
              <div className="studio-label-row">
                <label className="ui-label" htmlFor="mock-plate">
                  Plate number
                </label>
                <button type="button" onClick={handleRandomPlate} className="studio-link-btn">
                  <Dices size={14} />
                  Random
                </button>
              </div>
              <input
                id="mock-plate"
                type="text"
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                placeholder="NC-4521"
                className="ui-input ui-mono"
              />
            </div>
          </div>

          <div className="studio-grid">
            <div className="ui-field">
              <label className="ui-label" htmlFor="mock-type">
                Bus type
              </label>
              <select id="mock-type" value={busType} onChange={(e) => setBusType(e.target.value)} className="ui-input">
                <option value="AC Luxury">AC luxury</option>
                <option value="Semi-Luxury">Semi-luxury</option>
                <option value="Normal">Normal</option>
              </select>
            </div>
            <div className="ui-field">
              <span className="ui-label">Line color</span>
              <div className="studio-swatches" role="radiogroup" aria-label="Line color">
                {COLOR_PRESETS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    role="radio"
                    aria-checked={routeColor === color}
                    aria-label={color}
                    onClick={() => setRouteColor(color)}
                    className="studio-swatch"
                    style={{ background: color }}
                  />
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={editActiveStatus}
            onClick={() => setEditActiveStatus((prev) => !prev)}
            className="studio-switch-row"
          >
            <span>
              Drive on the map
              <span className="ui-hint">
                {editActiveStatus ? "The bus moves along its route" : "The bus is saved but parked"}
              </span>
            </span>
            <span className="ui-switch" aria-checked={editActiveStatus} />
          </button>

          <div className="ui-field">
            <span className="ui-label">Direction</span>
            <div className="ui-segmented ui-segmented--sm studio-direction">
              <button
                type="button"
                aria-selected={editTravelDirection === "FORWARD"}
                onClick={() => setEditTravelDirection("FORWARD")}
              >
                {fromName} → {toName}
              </button>
              <button
                type="button"
                aria-selected={editTravelDirection === "REVERSE"}
                onClick={() => setEditTravelDirection("REVERSE")}
              >
                {toName} → {fromName}
              </button>
            </div>
          </div>
        </section>

        <section className="studio-section">
          <div className="studio-section-head">
            <h3 className="ui-section-title">Route</h3>
            <button
              type="button"
              onClick={handleSwapOriginDestination}
              disabled={!originLocation && !destinationLocation}
              className="ui-btn ui-btn--ghost ui-btn--sm"
              title="Swap start and end"
            >
              <ArrowUpDown size={14} />
              Swap
            </button>
          </div>

          <ol className="reg-route">
            <li className="reg-route-stop is-end">
              <div className="reg-endpoint">
                <div className="studio-label-row">
                  <span className="ui-label">Start</span>
                  {renderPin("origin", "Pin on map")}
                </div>
                <NominatimPlacePicker
                  value={originLocation}
                  placeholder="Search the starting bus stand"
                  ariaLabel="Start"
                  onSelect={(loc) => {
                    setOriginLocation(loc);
                    if (loc.cityName) setOriginCity(loc.cityName);
                    setPinPickerMode(null);
                  }}
                />
                <input
                  type="text"
                  value={originCity}
                  onChange={(e) => setOriginCity(e.target.value)}
                  placeholder="City name, e.g. Horana"
                  aria-label="Start city name"
                  className="ui-input"
                />
              </div>
            </li>

            {waypoints.map((wp, idx) => (
              <li key={idx} className="reg-route-stop">
                <div className="reg-stop-row">
                  <span className="ui-mono ui-muted studio-stop-index">{idx + 1}</span>
                  <div className="reg-stop-text">
                    <span>{wp.location?.cityName || wp.location?.placeName || `Stop ${idx + 1}`}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveWaypoint(idx)}
                    className="ui-icon-btn"
                    aria-label={`Remove stop ${idx + 1}`}
                  >
                    <X size={16} />
                  </button>
                </div>
              </li>
            ))}

            <li className="reg-route-stop is-add">
              <div className="reg-add-row">
                <NominatimPlacePicker
                  value={newWaypointLocation}
                  placeholder="Add a town or junction on the way"
                  ariaLabel="Add a stop"
                  onSelect={setNewWaypointLocation}
                />
                <button
                  type="button"
                  onClick={handleAddTextWaypoint}
                  disabled={!newWaypointLocation}
                  className="ui-btn ui-btn--secondary"
                >
                  Add
                </button>
              </div>
              {renderPin("waypoint", "Pin a stop")}
            </li>

            <li className="reg-route-stop is-end">
              <div className="reg-endpoint">
                <div className="studio-label-row">
                  <span className="ui-label">End</span>
                  {renderPin("destination", "Pin on map")}
                </div>
                <NominatimPlacePicker
                  value={destinationLocation}
                  placeholder="Search the last bus stand"
                  ariaLabel="End"
                  onSelect={(loc) => {
                    setDestinationLocation(loc);
                    if (loc.cityName) setDestinationCity(loc.cityName);
                    setPinPickerMode(null);
                  }}
                />
                <input
                  type="text"
                  value={destinationCity}
                  onChange={(e) => setDestinationCity(e.target.value)}
                  placeholder="City name, e.g. Pettah"
                  aria-label="End city name"
                  className="ui-input"
                />
              </div>
            </li>
          </ol>
        </section>

        {originLocation && destinationLocation && (
          <section className="studio-section">
            <div className="studio-section-head">
              <h3 className="ui-section-title">Road path</h3>
              {routeStats.loading && (
                <span className="ui-status">
                  <span className="ui-spinner" />
                  Drawing
                </span>
              )}
            </div>
            <div className="ui-stats">
              <div className="ui-stat">
                <span className="ui-stat-label">Distance</span>
                <span className="ui-stat-value">
                  {routeStats.distanceMeters != null ? (
                    <>
                      {(routeStats.distanceMeters / 1000).toFixed(1)}
                      <small>km</small>
                    </>
                  ) : (
                    "—"
                  )}
                </span>
              </div>
              <div className="ui-stat">
                <span className="ui-stat-label">Drive time</span>
                <span className="ui-stat-value">
                  {routeStats.durationMillis != null ? (
                    <>
                      {Math.round(routeStats.durationMillis / 60000)}
                      <small>min</small>
                    </>
                  ) : (
                    "—"
                  )}
                </span>
              </div>
              <div className="ui-stat">
                <span className="ui-stat-label">H3 cells</span>
                <span className="ui-stat-value">{h3Layers?.dist0?.length || "—"}</span>
              </div>
              <div className="ui-stat">
                <span className="ui-stat-label">Path points</span>
                <span className="ui-stat-value">{routeStats.totalPoints || "—"}</span>
              </div>
            </div>
            {routeStats.error && (
              <div className="ui-notice ui-notice--error">
                <TriangleAlert size={16} />
                {routeStats.error}
              </div>
            )}
          </section>
        )}

        <div className="studio-submit">
          <button
            type="submit"
            disabled={submitting || !originLocation || !destinationLocation || !routeNumber.trim()}
            className="ui-btn ui-btn--primary ui-btn--lg"
          >
            {submitting ? (
              <>
                <span className="ui-spinner" />
                {editingBusId ? "Saving" : "Creating"}
              </>
            ) : editingBusId ? (
              "Save changes"
            ) : (
              "Create bus"
            )}
          </button>
          {editingBusId && (
            <button type="button" onClick={handleCancelEdit} className="ui-btn ui-btn--secondary ui-btn--lg">
              Cancel
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
