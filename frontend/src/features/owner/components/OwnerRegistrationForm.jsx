import React from "react";
import { GripVertical, X, Plus, TriangleAlert, Info, MapPin } from "lucide-react";
import NominatimPlacePicker from "@/components/places/NominatimPlacePicker";

/** Toggles "click the map to place this point". */
function PinButton({ target, activePinTarget, onRequestPin, label = "Pin on map", compact = false }) {
  if (!onRequestPin) return null;
  const active = activePinTarget === target;
  return (
    <button
      type="button"
      onClick={() => onRequestPin(active ? null : target)}
      className={`ui-btn ui-btn--ghost ui-btn--sm reg-pin-btn ${active ? "is-active" : ""} ${compact ? "is-compact" : ""}`}
      aria-pressed={active}
      title={active ? "Cancel" : `${label}: click the map to place it`}
      aria-label={compact ? (active ? "Cancel pinning" : label) : undefined}
    >
      <MapPin size={14} />
      {!compact && (active ? "Click the map" : label)}
    </button>
  );
}

function EndpointField({ id, label, location, onLocation, city, onCity, cityPlaceholder, pinTarget, activePinTarget, onRequestPin }) {
  return (
    <div className="reg-endpoint">
      <div className="ui-field">
        <div className="reg-field-head">
          <label className="ui-label" htmlFor={id}>
            {label}
          </label>
          <PinButton target={pinTarget} activePinTarget={activePinTarget} onRequestPin={onRequestPin} />
        </div>
        <NominatimPlacePicker
          value={location}
          placeholder="Search the bus stand or stop"
          ariaLabel={`${label} location`}
          onSelect={(loc) => {
            onLocation(loc);
            if (loc.cityName) onCity(loc.cityName);
          }}
        />
      </div>
      <div className="ui-field">
        <label className="ui-label" htmlFor={`${id}-city`}>
          City shown to passengers
        </label>
        <input
          id={`${id}-city`}
          type="text"
          value={city}
          onChange={(e) => onCity(e.target.value)}
          required
          placeholder={cityPlaceholder}
          className="ui-input"
        />
      </div>
    </div>
  );
}

export default function OwnerRegistrationForm({
  plateNumber,
  setPlateNumber,
  routeNumber,
  setRouteNumber,
  originCity,
  setOriginCity,
  originLocation,
  setOriginLocation,
  destinationCity,
  setDestinationCity,
  destinationLocation,
  setDestinationLocation,
  middleStops,
  newMiddleLocation,
  setNewMiddleLocation,
  handleAddMiddleCity,
  removeMiddleCity,
  handleDragStart,
  handleDragEnter,
  handleDrop,
  handleRegister,
  registering,
  error,
  mode = "register",
  onCancel,
  routeChanged = false,
  isSharing = false,
  activePinTarget = null,
  onRequestPin,
}) {
  const pinProps = { activePinTarget, onRequestPin };
  const isEdit = mode === "edit";
  const canSubmit =
    !registering &&
    plateNumber &&
    routeNumber &&
    originCity &&
    destinationCity &&
    originLocation &&
    destinationLocation;

  return (
    <form onSubmit={handleRegister} className="reg-form">
      <header className="reg-head">
        <h2 className="owner-panel-title">{isEdit ? "Edit your bus and route" : "Register your bus"}</h2>
        <p className="ui-section-hint">
          {isEdit
            ? "Change the details or the stops, then save. The map shows your changes as you go."
            : "Add your route once. After that you share your location with one tap."}
        </p>
      </header>

      {error && (
        <div className="ui-notice ui-notice--error">
          <TriangleAlert size={16} />
          {error}
        </div>
      )}

      <section className="owner-section">
        <h3 className="ui-section-title">Bus</h3>
        <div className="reg-grid">
          <div className="ui-field">
            <label className="ui-label" htmlFor="reg-plate">
              Plate number
            </label>
            <input
              id="reg-plate"
              type="text"
              value={plateNumber}
              onChange={(e) => setPlateNumber(e.target.value)}
              required
              placeholder="NB-1234"
              className="ui-input ui-mono"
            />
          </div>
          <div className="ui-field">
            <label className="ui-label" htmlFor="reg-route">
              Route number
            </label>
            <input
              id="reg-route"
              type="text"
              value={routeNumber}
              onChange={(e) => setRouteNumber(e.target.value)}
              required
              placeholder="138"
              className="ui-input ui-mono"
            />
          </div>
        </div>
      </section>

      <section className="owner-section">
        <h3 className="ui-section-title">Route</h3>
        <p className="ui-section-hint">
          {isEdit ? "Listed in outbound order. " : ""}Search a place or pin it on the map. Stops in between guide the
          road path; drag to reorder them. You can also drag the start and end pins on the map.
        </p>

        <ol className="reg-route">
          <li className="reg-route-stop is-end">
            <EndpointField
              id="reg-origin"
              label="Start"
              location={originLocation}
              onLocation={setOriginLocation}
              city={originCity}
              onCity={setOriginCity}
              cityPlaceholder="Colombo"
              pinTarget="origin"
              {...pinProps}
            />
          </li>

          {middleStops.map((stop, index) => (
            <li
              key={index}
              className="reg-route-stop"
              draggable
              onDragStart={(e) => handleDragStart(e, index)}
              onDragEnter={(e) => handleDragEnter(e, index)}
              onDragEnd={handleDrop}
              onDragOver={(e) => e.preventDefault()}
            >
              <div className="reg-stop-row">
                <GripVertical size={16} className="reg-stop-grip" />
                <div className="reg-stop-text">
                  <span>{stop.location?.placeName || stop.location?.cityName || `Stop ${index + 1}`}</span>
                  <span className="ui-muted">Stop {index + 1}</span>
                </div>
                <PinButton
                  target={`stop:${index}`}
                  label={`Move stop ${index + 1} on the map`}
                  compact
                  {...pinProps}
                />
                <button
                  type="button"
                  onClick={() => removeMiddleCity(index)}
                  className="ui-icon-btn"
                  aria-label={`Remove stop ${index + 1}`}
                >
                  <X size={16} />
                </button>
              </div>
            </li>
          ))}

          <li className="reg-route-stop is-add">
            <div className="reg-add-row">
              <NominatimPlacePicker
                value={newMiddleLocation}
                placeholder="Add a stop along the way"
                ariaLabel="Add a stop"
                onSelect={setNewMiddleLocation}
              />
              <button
                type="button"
                onClick={handleAddMiddleCity}
                disabled={!newMiddleLocation}
                className="ui-btn ui-btn--secondary"
              >
                <Plus size={16} />
                Add
              </button>
            </div>
            {onRequestPin && (
              <div className="reg-add-pin">
                <PinButton target="new-stop" label="Or pin a stop on the map" {...pinProps} />
              </div>
            )}
          </li>

          <li className="reg-route-stop is-end">
            <EndpointField
              id="reg-destination"
              label="End"
              location={destinationLocation}
              onLocation={setDestinationLocation}
              city={destinationCity}
              onCity={setDestinationCity}
              cityPlaceholder="Kandy"
              pinTarget="destination"
              {...pinProps}
            />
          </li>
        </ol>
      </section>

      <div className="reg-submit">
        {isEdit && routeChanged && (
          <div className="ui-notice">
            <Info size={16} />
            {isSharing
              ? "The road path is redrawn when you save. Passengers see the new route right away."
              : "The road path is redrawn when you save."}
          </div>
        )}
        <button type="submit" disabled={!canSubmit} className="ui-btn ui-btn--primary ui-btn--lg ui-btn--block">
          {registering ? (
            <>
              <span className="ui-spinner" />
              {isEdit ? "Saving" : "Registering"}
            </>
          ) : isEdit ? (
            "Save changes"
          ) : (
            "Register bus"
          )}
        </button>
        {isEdit && (
          <button
            type="button"
            onClick={onCancel}
            disabled={registering}
            className="ui-btn ui-btn--ghost ui-btn--block"
          >
            Cancel
          </button>
        )}
        {!canSubmit && !registering && (
          <p className="ui-hint">Fill in the plate, route number, start and end to continue</p>
        )}
      </div>
    </form>
  );
}
