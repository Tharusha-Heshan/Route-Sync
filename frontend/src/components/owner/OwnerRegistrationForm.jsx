import React from "react";
import { Bus, Radio, RefreshCw, GripVertical, X } from "lucide-react";
import NominatimPlacePicker from "../common/NominatimPlacePicker";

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
}) {
  return (
    <form onSubmit={handleRegister} className="owner-card-panel">
      <div className="register-form-header">
        <div className="register-form-icon-box">
          <Bus size={20} color="#3b82f6" />
        </div>

        <div>
          <div className="register-form-title">Register Your Bus</div>
          <div className="register-form-subtitle">
            Start broadcasting your custom route to passengers
          </div>
        </div>
      </div>

      {error && (
        <div className="owner-gps-error">
          <X size={14} />
          {error}
        </div>
      )}

      {/* BASIC BUS INFORMATION */}
      <div className="register-grid-2col">
        <div className="register-col-item">
          <label className="city-autocomplete-label">Plate Number</label>
          <input
            type="text"
            value={plateNumber}
            onChange={(e) => setPlateNumber(e.target.value)}
            required
            placeholder="e.g. NB-1234"
            className="register-input-field"
          />
        </div>

        <div className="register-col-item">
          <label className="city-autocomplete-label">Route Number</label>
          <input
            type="text"
            value={routeNumber}
            onChange={(e) => setRouteNumber(e.target.value)}
            required
            placeholder="e.g. 138"
            className="register-input-field"
          />
        </div>
      </div>

      {/* ORIGIN */}
      <div className="location-section">
        <label className="city-autocomplete-label">Starting Location</label>
        <div className="location-input-row">
          <div className="exact-location-column">
            <span className="location-field-label">Exact Location</span>
            <NominatimPlacePicker
              value={originLocation}
              placeholder="Search bus stand / location..."
              onSelect={(location) => {
                setOriginLocation(location);
                if (location.cityName) {
                  setOriginCity(location.cityName);
                }
              }}
            />
          </div>

          <div className="city-name-column">
            <span className="location-field-label">City Name</span>
            <input
              type="text"
              value={originCity}
              onChange={(e) => setOriginCity(e.target.value)}
              required
              placeholder="e.g. Colombo"
              className="register-input-field"
            />
          </div>
        </div>
      </div>

      {/* WAYPOINTS */}
      <div className="middle-cities-section">
        <label className="city-autocomplete-label">Route Waypoints</label>
        <div className="middle-route-input">
          <NominatimPlacePicker
            value={newMiddleLocation}
            placeholder="Search a location to guide the route..."
            onSelect={setNewMiddleLocation}
          />
          <button
            type="button"
            onClick={handleAddMiddleCity}
            disabled={!newMiddleLocation}
            className="middle-city-add-btn"
          >
            Add Waypoint
          </button>
        </div>

        {middleStops.length > 0 ? (
          <div className="middle-cities-list">
            {middleStops.map((stop, index) => (
              <div
                key={index}
                draggable
                onDragStart={(e) => handleDragStart(e, index)}
                onDragEnter={(e) => handleDragEnter(e, index)}
                onDragEnd={handleDrop}
                onDragOver={(e) => e.preventDefault()}
                className="middle-city-item"
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    minWidth: 0,
                  }}
                >
                  <GripVertical size={14} color="#64748b" />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "0.85rem",
                        color: "#cbd5e1",
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {stop.location?.placeName ||
                        stop.location?.cityName ||
                        `Waypoint ${index + 1}`}
                    </div>
                    <div
                      style={{
                        fontSize: "0.7rem",
                        color: "#64748b",
                        marginTop: 2,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Route waypoint {index + 1}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => removeMiddleCity(index)}
                  className="middle-city-remove-btn"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="middle-cities-empty">No route waypoints added.</div>
        )}
      </div>

      {/* DESTINATION */}
      <div className="location-section">
        <label className="city-autocomplete-label">Destination</label>
        <div className="location-input-row">
          <div className="exact-location-column">
            <span className="location-field-label">Exact Location</span>
            <NominatimPlacePicker
              value={destinationLocation}
              placeholder="Search bus stand / location..."
              onSelect={(location) => {
                setDestinationLocation(location);
                if (location.cityName) {
                  setDestinationCity(location.cityName);
                }
              }}
            />
          </div>

          <div className="city-name-column">
            <span className="location-field-label">City Name</span>
            <input
              type="text"
              value={destinationCity}
              onChange={(e) => setDestinationCity(e.target.value)}
              required
              placeholder="e.g. Kandy"
              className="register-input-field"
            />
          </div>
        </div>
      </div>

      {/* REGISTER BUTTON */}
      <button
        type="submit"
        disabled={
          registering ||
          !plateNumber ||
          !routeNumber ||
          !originCity ||
          !destinationCity ||
          !originLocation ||
          !destinationLocation
        }
        className="register-submit-btn"
      >
        {registering ? (
          <>
            <RefreshCw
              size={16}
              style={{ animation: "spin 1s linear infinite" }}
            />
            Registering...
          </>
        ) : (
          <>
            <Radio size={16} />
            Register Bus & Start Route
          </>
        )}
      </button>
    </form>
  );
}
