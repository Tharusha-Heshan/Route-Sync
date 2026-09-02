import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Bus,
  Radio,
  EyeOff,
  Trash2,
  ShieldAlert,
  RefreshCw,
  LogOut,
  X,
  GripVertical,
} from "lucide-react";
import { auth } from "../lib/firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import FirebaseAuth from "./FirebaseAuth";
import NominatimPlacePicker from "./NominatimPlacePicker";
import "./OwnerDashboardPanel.css";

export default function OwnerDashboardPanel({
  onRegistered,
  onDataDeleted,
  onPathChange,
  onLocationChange,
  onSignedOut,
}) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [registeredBus, setRegisteredBus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [isSharing, setIsSharing] = useState(false);
  const [currentPos, setCurrentPos] = useState(null);
  const [gpsError, setGpsError] = useState(null);

  const watchIdRef = useRef(null);
  const postIntervalRef = useRef(null);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isToggling, setIsToggling] = useState(false);

  // Registration Form State
  const [originCity, setOriginCity] = useState("");
  const [originLocation, setOriginLocation] = useState(null);

  const [destinationCity, setDestinationCity] = useState("");
  const [destinationLocation, setDestinationLocation] = useState(null);

  const [plateNumber, setPlateNumber] = useState("");
  const [routeNumber, setRouteNumber] = useState("");
  const [registering, setRegistering] = useState(false);

  // Custom route waypoints
  const [middleStops, setMiddleStops] = useState([]);
  const [newMiddleLocation, setNewMiddleLocation] = useState(null);

  // Drag and drop refs
  const dragItem = useRef(null);
  const dragOverItem = useRef(null);

  /*
   * -------------------------------------------------
   * TEST ROUTE
   * -------------------------------------------------
   */
  const useTestRoute = () => {
    const origin = {
      placeId: "test-origin",
      placeName: "Colombo Fort",
      cityName: "Colombo",
      latitude: 6.9334231,
      longitude: 79.8530151,
    };

    const waypoint = {
      placeId: "test-waypoint",
      placeName: "Kadawatha",
      cityName: "Kadawatha",
      latitude: 7.003923,
      longitude: 79.9546032,
    };

    const destination = {
      placeId: "test-destination",
      placeName: "Kandy",
      cityName: "Kandy",
      latitude: 7.2905715,
      longitude: 80.6337262,
    };

    setPlateNumber("NB-1234");
    setRouteNumber("01");

    setOriginCity("Colombo");
    setDestinationCity("Kandy");

    setOriginLocation(origin);
    setDestinationLocation(destination);

    setMiddleStops([
      {
        location: waypoint,
      },
    ]);
  };

  /*
   * -------------------------------------------------
   * SEND ROUTE DEFINITION TO PARENT
   * -------------------------------------------------
   *
   * This does NOT generate or save a route.
   *
   * It only sends:
   *
   * origin
   * waypoint(s)
   * destination
   *
   * to OwnerDashboardPage.
   */
  useEffect(() => {
    if (!onPathChange) {
      return;
    }

    const stops = [
      originLocation
        ? {
            ...originLocation,
            cityName: originCity || originLocation.cityName || "",
          }
        : null,

      ...middleStops.map((stop) => stop.location).filter(Boolean),

      destinationLocation
        ? {
            ...destinationLocation,
            cityName: destinationCity || destinationLocation.cityName || "",
          }
        : null,
    ].filter(Boolean);

    onPathChange({
      busId: registeredBus?.busId || null,

      plateNumber,
      routeNumber,
      originCity,
      destinationCity,

      originLocation,
      destinationLocation,

      middleStops,
      stops,
    });
  }, [
    registeredBus?.busId,
    originCity,
    destinationCity,
    originLocation,
    destinationLocation,
    middleStops,
    plateNumber,
    routeNumber,
    onPathChange,
  ]);

  /*
   * -------------------------------------------------
   * AUTHENTICATION
   * -------------------------------------------------
   */
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);

      if (currentUser) {
        await loadMyBus(currentUser);
      }

      setAuthLoading(false);
    });

    return () => unsub();
  }, []);

  /*
   * -------------------------------------------------
   * LOAD OWNER BUS
   * -------------------------------------------------
   */
  const loadMyBus = async (currentUser) => {
    setLoading(true);
    setError(null);

    try {
      const token = await currentUser.getIdToken();

      const res = await fetch("/api/buses/my-bus", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (res.ok) {
        const data = await res.json();

        setRegisteredBus(data);
        setIsSharing(data.active);

        // Restore the saved route into the route state.
        setPlateNumber(data.plateNumber || "");
        setRouteNumber(data.routeNumber || "");

        setOriginCity(data.originCity || "");
        setDestinationCity(data.destinationCity || "");

        setOriginLocation(data.originLocation || null);
        setDestinationLocation(data.destinationLocation || null);

        // Backend returns "waypoints".
        // The panel internally stores them as middleStops.
        setMiddleStops(
          Array.isArray(data.waypoints)
            ? data.waypoints.map((waypoint) => ({
                location: waypoint.location || waypoint,
              }))
            : []
        );

        setNewMiddleLocation(null);

        if (onRegistered) {
          onRegistered(data);
        }
      } else if (res.status === 404) {
        // Normal state, owner has no bus yet.
        setRegisteredBus(null);
      } else {
        console.warn("Failed to load owner bus:", res.status);

        setRegisteredBus(null);
      }
    } catch (err) {
      console.warn("Could not load bus:", err);
      setRegisteredBus(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!registeredBus) {
      stopGps();
      return;
    }

    if (registeredBus.active) {
      startGps();
    } else {
      stopGps();
    }

    return () => {
      stopGps();
    };
  }, [registeredBus?.busId, registeredBus?.active]);

  const startGps = () => {
    if (!navigator.geolocation) {
      setGpsError("Geolocation not supported.");
      return;
    }

    /*
     * Prevent duplicate GPS watchers.
     */
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const position = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };

        setCurrentPos(position);

        if (onLocationChange) {
          onLocationChange(position);
        }

        setGpsError(null);

        /*
         * GPS success confirms that location sharing
         * is actually working.
         *
         * The button itself is controlled by the
         * server toggle, not this callback.
         */
      },
      (err) => {
        let msg = "Position unavailable.";

        if (err.code === 1) {
          msg = "Location permission denied.";
        } else if (err.code === 2) {
          msg = "Location unavailable.";
        } else if (err.code === 3) {
          msg = "Location timeout - retrying...";
        }

        setGpsError(msg);

        /*
         * Do NOT change isSharing here.
         *
         * isSharing represents the user's selected
         * sharing state, not whether one GPS reading
         * succeeded.
         */
      },
      {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 2000,
      }
    );

    watchIdRef.current = id;
  };

  const stopGps = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    if (postIntervalRef.current) {
      clearInterval(postIntervalRef.current);
      postIntervalRef.current = null;
    }

    setCurrentPos(null);

    if (onLocationChange) {
      onLocationChange(null);
    }
  };

  /*
   * -------------------------------------------------
   * LIVE LOCATION POST
   * -------------------------------------------------
   */
  const postLocation = useCallback(
    async (lat, lng) => {
      if (!registeredBus || !user || !isSharing) {
        return;
      }

      try {
        const token = await user.getIdToken();

        await fetch(`/api/buses/${registeredBus.busId}/location`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            latitude: lat,
            longitude: lng,
            speed: 0,
            heading: 0,
          }),
        });
      } catch (err) {
        console.warn("Location post failed:", err);
      }
    },
    [registeredBus, user, isSharing]
  );

  useEffect(() => {
    if (!isSharing || !currentPos) {
      return;
    }

    postLocation(currentPos.lat, currentPos.lng);

    const iv = setInterval(
      () => postLocation(currentPos.lat, currentPos.lng),
      3000
    );

    postIntervalRef.current = iv;

    return () => {
      clearInterval(iv);
      postIntervalRef.current = null;
    };
  }, [isSharing, currentPos?.lat, currentPos?.lng, postLocation]);

  /*
   * -------------------------------------------------
   * REGISTER BUS
   * -------------------------------------------------
   */
  const handleRegister = async (e) => {
    e.preventDefault();

    if (
      !plateNumber ||
      !routeNumber ||
      !originCity ||
      !destinationCity ||
      !originLocation ||
      !destinationLocation ||
      !user
    ) {
      return;
    }

    setRegistering(true);
    setError(null);

    try {
      const token = await user.getIdToken();

      const res = await fetch("/api/buses/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          plateNumber,
          routeNumber,
          originCity,
          destinationCity,

          originLocation,
          destinationLocation,

          /*
           * Save only the waypoint definitions.
           *
           * No generated road path is sent.
           */
          middleStops: middleStops.map((stop) => {
            const loc = stop.location || stop;

            return {
              placeId: loc.placeId || "",
              placeName: loc.placeName || "",
              cityName: loc.cityName || "",
              latitude: loc.latitude,
              longitude: loc.longitude,
            };
          }),
        }),
      });

      const data = await res.json();

      if (res.ok) {
        setRegisteredBus(data);
        setIsSharing(true);

        if (onRegistered) {
          onRegistered(data);
        }
      } else {
        setError(data.error || "Registration failed. Please try again.");
      }
    } catch (err) {
      console.error("Bus registration failed:", err);

      setError("Network error. Check your connection.");
    } finally {
      setRegistering(false);
    }
  };

  /*
   * -------------------------------------------------
   * TOGGLE ACTIVE
   * -------------------------------------------------
   */
  const handleToggleActive = async () => {
    if (!registeredBus || !user || isToggling) {
      return;
    }

    setIsToggling(true);
    setError(null);

    const nextState = !registeredBus.active;

    try {
      const token = await user.getIdToken();

      const res = await fetch(
        `/api/buses/${registeredBus.busId}/toggle-active`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            active: nextState,
          }),
        }
      );

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));

        throw new Error(data.error || `Server returned status ${res.status}`);
      }

      /*
       * Backend successfully changed the bus state.
       *
       * Update the UI immediately.
       */
      setRegisteredBus((prev) => ({
        ...prev,
        active: nextState,
      }));

      /*
       * Update button state immediately.
       *
       * Do NOT wait for GPS callback.
       */
      setIsSharing(nextState);

      if (!nextState) {
        /*
         * Stop browser GPS immediately.
         */
        stopGps();
      }

      /*
       * When resuming, the registeredBus effect
       * will start GPS after active=true is applied.
       */
    } catch (err) {
      console.error("Toggle sync failed:", err);

      setError(err.message || "Could not update location sharing.");
    } finally {
      setIsToggling(false);
    }
  };

  /*
   * -------------------------------------------------
   * DELETE BUS
   * -------------------------------------------------
   */
  const handleDeleteBus = async () => {
    if (!registeredBus || !user) {
      return;
    }

    setIsDeleting(true);

    try {
      const token = await user.getIdToken();

      const res = await fetch(`/api/buses/${registeredBus.busId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      if (res.ok) {
        stopGps();

        setRegisteredBus(null);
        if (onLocationChange) {
          onLocationChange(null);
        }
        setShowDeleteModal(false);

        setPlateNumber("");
        setRouteNumber("");

        setOriginCity("");
        setOriginLocation(null);

        setDestinationCity("");
        setDestinationLocation(null);

        setMiddleStops([]);
        setNewMiddleLocation(null);

        setError(null);

        if (onDataDeleted) {
          onDataDeleted();
        }
      } else {
        setError(
          `Failed to delete vehicle. Server responded with status ${res.status}`
        );
      }
    } catch (err) {
      setError(
        "Network connectivity breakdown. Could not communicate deletion request."
      );
    } finally {
      setIsDeleting(false);
    }
  };

  /*
   * -------------------------------------------------
   * DRAG & DROP
   * -------------------------------------------------
   */
  const handleDragStart = (e, index) => {
    dragItem.current = index;
  };

  const handleDragEnter = (e, index) => {
    dragOverItem.current = index;
  };

  const handleDrop = () => {
    if (dragItem.current === null || dragOverItem.current === null) {
      return;
    }

    const copyListItems = [...middleStops];

    const dragItemContent = copyListItems[dragItem.current];

    copyListItems.splice(dragItem.current, 1);

    copyListItems.splice(dragOverItem.current, 0, dragItemContent);

    dragItem.current = null;
    dragOverItem.current = null;

    setMiddleStops(copyListItems);
  };

  /*
   * -------------------------------------------------
   * ADD WAYPOINT
   * -------------------------------------------------
   */
  const handleAddMiddleCity = () => {
    if (!newMiddleLocation) {
      return;
    }

    setMiddleStops((prev) => [
      ...prev,
      {
        location: newMiddleLocation,
      },
    ]);

    setNewMiddleLocation(null);
  };

  const removeMiddleCity = (index) => {
    setMiddleStops((prev) => prev.filter((_, i) => i !== index));
  };

  /*
   * -------------------------------------------------
   * LOADING
   * -------------------------------------------------
   */
  if (authLoading) {
    return (
      <div className="owner-panel-loading-state">
        <RefreshCw size={28} className="owner-panel-loading-spinner" />

        <p className="owner-panel-loading-text">Loading secure portal...</p>
      </div>
    );
  }

  if (!user) {
    return <FirebaseAuth />;
  }

  if (loading) {
    return (
      <div className="owner-panel-loading-state">
        <RefreshCw size={28} className="owner-panel-loading-spinner" />

        <p className="owner-panel-loading-text">
          Fetching your vehicle profile...
        </p>
      </div>
    );
  }

  const displayName = user.displayName || user.email?.split("@")[0] || "Owner";

  /*
   * -------------------------------------------------
   * RENDER
   * -------------------------------------------------
   */
  return (
    <div className="owner-panel-container">
      {/* Owner Header */}
      <div className="owner-user-header">
        <div>
          <div className="owner-user-welcome">Welcome back 👋</div>

          <div className="owner-user-name">{displayName}</div>

          <div className="owner-user-email">{user.email}</div>
        </div>

        <button
          onClick={async () => {
            try {
              if (registeredBus && user && isSharing) {
                const token = await user.getIdToken();

                const response = await fetch(
                  `/api/buses/${registeredBus.busId}/toggle-active`,
                  {
                    method: "PUT",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      active: false,
                    }),
                  }
                );

                if (!response.ok) {
                  console.warn(
                    "Failed to turn off bus location sharing before sign out."
                  );
                }
              }

              stopGps();

              await signOut(auth);

              if (onSignedOut) {
                onSignedOut();
              }
            } catch (error) {
              console.error("Sign out failed:", error);

              stopGps();

              await signOut(auth);

              if (onSignedOut) {
                onSignedOut();
              }
            }
          }}
          title="Sign out"
          className="owner-signout-btn"
        >
          <LogOut size={14} />
          Sign Out
        </button>
      </div>

      {registeredBus ? (
        /* =================================================
           REGISTERED BUS
           ================================================= */
        <div className="owner-card-panel">
          <div className="owner-bus-card-header">
            <div
              className={`owner-bus-icon-container ${
                isSharing ? "live" : "idle"
              }`}
            >
              <Bus size={22} color={isSharing ? "#10b981" : "#f59e0b"} />
            </div>

            <div>
              <div className="owner-bus-card-title">Your Registered Bus</div>

              <div className="owner-bus-card-id">ID: {registeredBus.busId}</div>
            </div>

            <span
              className={`owner-bus-status-tag ${isSharing ? "live" : "idle"}`}
            >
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
                value={`${currentPos.lat.toFixed(5)}, ${currentPos.lng.toFixed(
                  5
                )}`}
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
            className={`owner-toggle-sharing-btn ${
              isSharing ? "stop" : "start"
            }`}
            style={{
              opacity: isToggling ? 0.7 : 1,
              cursor: isToggling ? "not-allowed" : "pointer",
            }}
          >
            {isToggling ? (
              <>
                <RefreshCw
                  size={16}
                  style={{
                    animation: "spin 1s linear infinite",
                  }}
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

          <div
            style={{
              textAlign: "center",
            }}
          >
            <button
              onClick={() => setShowDeleteModal(true)}
              className="owner-delete-trigger-btn"
            >
              <Trash2 size={12} />
              Deregister & Delete Bus
            </button>
          </div>
        </div>
      ) : (
        /* =================================================
           REGISTRATION FORM
           ================================================= */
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

          {/* =============================================
              BASIC BUS INFORMATION
             ============================================= */}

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

          {/* =============================================
              ORIGIN
             ============================================= */}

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

          {/* =============================================
              WAYPOINTS
             ============================================= */}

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

                      <div
                        style={{
                          minWidth: 0,
                        }}
                      >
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
              <div className="middle-cities-empty">
                No route waypoints added.
              </div>
            )}
          </div>

          {/* =============================================
              DESTINATION
             ============================================= */}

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

          {/* =============================================
              REGISTER
             ============================================= */}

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
                  style={{
                    animation: "spin 1s linear infinite",
                  }}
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

          {/* =============================================
              TEST ROUTE
             ============================================= */}

          <button
            type="button"
            onClick={useTestRoute}
            style={{
              width: "100%",
              marginTop: "8px",
              padding: "0.6rem",
              borderRadius: "8px",
              border: "1px dashed rgba(59, 130, 246, 0.4)",
              background: "rgba(59, 130, 246, 0.08)",
              color: "#60a5fa",
              fontSize: "0.8rem",
              fontWeight: 600,
              cursor: "pointer",
              transition: "all 0.2s ease",
            }}
          >
            ⚡ Auto-Fill Test Route (Colombo → Kadawatha → Kandy)
          </button>
        </form>
      )}

      {/* =================================================
          DELETE MODAL
          ================================================= */}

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
                      style={{
                        animation: "spin 1s linear infinite",
                      }}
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
    </div>
  );
}

/*
 * Reusable bus detail row.
 */
function Row({ label, value, valueColor }) {
  return (
    <div className="owner-bus-detail-row">
      <span className="owner-bus-detail-label">{label}</span>

      <span
        className="owner-bus-detail-val"
        style={{
          color: valueColor || "#f8fafc",
        }}
      >
        {value}
      </span>
    </div>
  );
}
