import React, { useState, useEffect, useRef } from "react";
import { LogOut } from "lucide-react";
import { auth } from "../../lib/firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import FirebaseAuth from "../common/FirebaseAuth";
import OwnerRegistrationForm from "./OwnerRegistrationForm";
import OwnerLiveGpsHud from "./OwnerLiveGpsHud";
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

  useEffect(() => {
    if (!onPathChange) return;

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

  // Load Bus Information for Current User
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

        setPlateNumber(data.plateNumber || "");
        setRouteNumber(data.routeNumber || "");
        setOriginCity(data.originCity || "");
        setDestinationCity(data.destinationCity || "");

        if (data.originLocation) {
          setOriginLocation(data.originLocation);
        }
        if (data.destinationLocation) {
          setDestinationLocation(data.destinationLocation);
        }

        if (Array.isArray(data.waypoints)) {
          setMiddleStops(
            data.waypoints.map((wp) => ({
              location: wp.location || wp,
            }))
          );
        }

        if (data.active) {
          startGps(data.busId, currentUser);
        }

        if (onRegistered) {
          onRegistered(data);
        }
      } else if (res.status === 404) {
        setRegisteredBus(null);
        setIsSharing(false);
      } else {
        setError("Could not load your registered bus.");
      }
    } catch (err) {
      console.error("Failed to fetch my-bus:", err);
      setError("Network error loading your bus details.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
      if (firebaseUser) {
        loadMyBus(firebaseUser);
      } else {
        stopGps();
        setRegisteredBus(null);
        setIsSharing(false);
      }
    });

    return () => {
      unsubscribe();
      stopGps();
    };
  }, []);

  // Post Location to Backend
  const postLocation = async (busId, lat, lng, speed, heading, firebaseUser) => {
    try {
      const token = await firebaseUser.getIdToken();
      await fetch(`/api/buses/${busId}/location`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          latitude: lat,
          longitude: lng,
          speed: speed || 0,
          heading: heading || 0,
        }),
      });
    } catch (err) {
      console.error("Failed to post GPS position:", err);
    }
  };

  // Start GPS Tracking
  const startGps = (busId, firebaseUser) => {
    stopGps();
    setGpsError(null);

    if (!navigator.geolocation) {
      setGpsError("Geolocation is not supported by this browser.");
      return;
    }

    let latestPosition = null;

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const coords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speed: pos.coords.speed != null ? Math.round(pos.coords.speed * 3.6) : 0,
          heading: pos.coords.heading || 0,
        };
        latestPosition = coords;
        setCurrentPos(coords);
        if (onLocationChange) {
          onLocationChange(coords);
        }
      },
      (err) => {
        console.error("Geolocation watch error:", err);
        setGpsError("Unable to retrieve GPS position. Check permissions.");
      },
      {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 10000,
      }
    );

    postIntervalRef.current = setInterval(() => {
      if (latestPosition && busId && firebaseUser) {
        postLocation(
          busId,
          latestPosition.lat,
          latestPosition.lng,
          latestPosition.speed,
          latestPosition.heading,
          firebaseUser
        );
      }
    }, 3000);
  };

  // Stop GPS Tracking
  const stopGps = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (postIntervalRef.current !== null) {
      clearInterval(postIntervalRef.current);
      postIntervalRef.current = null;
    }
    setCurrentPos(null);
    if (onLocationChange) {
      onLocationChange(null);
    }
  };

  // Toggle Active State
  const handleToggleActive = async () => {
    if (!registeredBus || !user || isToggling) return;
    setIsToggling(true);
    setError(null);

    const nextState = !isSharing;

    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/buses/${registeredBus.busId}/toggle-active`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      if (res.ok) {
        const updated = await res.json();
        setRegisteredBus(updated);
        setIsSharing(updated.active);

        if (updated.active) {
          startGps(updated.busId, user);
        } else {
          stopGps();
        }
      } else {
        setError(`Failed to update status. Status: ${res.status}`);
      }
    } catch (err) {
      console.error("Toggle active error:", err);
      setError("Network error while updating sharing status.");
    } finally {
      setIsToggling(false);
    }
  };

  // Register New Bus
  const handleRegister = async (e) => {
    e.preventDefault();
    if (!user) {
      setError("You must be authenticated to register a bus.");
      return;
    }

    if (!originLocation || !destinationLocation) {
      setError("Please search and select valid origin and destination locations.");
      return;
    }

    setRegistering(true);
    setError(null);

    try {
      const token = await user.getIdToken();
      const payload = {
        plateNumber: plateNumber.trim(),
        routeNumber: routeNumber.trim(),
        originCity: originCity.trim(),
        destinationCity: destinationCity.trim(),
        originLocation,
        destinationLocation,
        waypoints: middleStops
          .map((stop, index) => ({
            location: stop.location,
            orderIndex: index,
          }))
          .filter((wp) => wp.location),
      };

      const res = await fetch("/api/buses/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = await res.json();
        setRegisteredBus(data);
        setIsSharing(true);
        startGps(data.busId, user);
        if (onRegistered) {
          onRegistered(data);
        }
      } else {
        const errText = await res.text();
        setError(errText || "Registration failed. Verify all fields.");
      }
    } catch (err) {
      console.error("Bus registration exception:", err);
      setError("Network error connecting to the registration system.");
    } finally {
      setRegistering(false);
    }
  };

  // Delete Bus
  const handleDeleteBus = async () => {
    if (!registeredBus || !user) return;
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
        if (onLocationChange) onLocationChange(null);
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
        setError(`Failed to delete vehicle. Server responded with status ${res.status}`);
      }
    } catch (err) {
      setError("Network connectivity breakdown. Could not communicate deletion request.");
    } finally {
      setIsDeleting(false);
    }
  };

  // Drag & Drop
  const handleDragStart = (e, index) => {
    dragItem.current = index;
  };

  const handleDragEnter = (e, index) => {
    dragOverItem.current = index;
  };

  const handleDrop = () => {
    if (dragItem.current === null || dragOverItem.current === null) return;
    const copyListItems = [...middleStops];
    const dragItemContent = copyListItems[dragItem.current];
    copyListItems.splice(dragItem.current, 1);
    copyListItems.splice(dragOverItem.current, 0, dragItemContent);
    dragItem.current = null;
    dragOverItem.current = null;
    setMiddleStops(copyListItems);
  };

  const handleAddMiddleCity = () => {
    if (!newMiddleLocation) return;
    setMiddleStops((prev) => [...prev, { location: newMiddleLocation }]);
    setNewMiddleLocation(null);
  };

  const removeMiddleCity = (index) => {
    setMiddleStops((prev) => prev.filter((_, i) => i !== index));
  };

  // Loading Screen
  if (authLoading || loading) {
    return (
      <div className="owner-dashboard-panel">
        <div className="owner-loading-state">
          <div className="owner-loading-spinner" />
          <span>Synchronizing owner workspace...</span>
        </div>
      </div>
    );
  }

  // Auth Screen
  if (!user) {
    return (
      <div className="owner-dashboard-panel">
        <FirebaseAuth onAuthSuccess={(authUser) => setUser(authUser)} />
      </div>
    );
  }

  return (
    <div className="owner-dashboard-panel">
      {/* HEADER WITH USER INFO & LOGOUT */}
      <div className="owner-panel-top-bar">
        <div className="owner-user-info">
          <div className="owner-user-avatar">
            {user.email ? user.email[0].toUpperCase() : "O"}
          </div>
          <div className="owner-user-text">
            <span className="owner-user-role">Authenticated Owner</span>
            <span className="owner-user-email">{user.email}</span>
          </div>
        </div>

        <button
          onClick={async () => {
            try {
              if (registeredBus && isSharing && user) {
                const token = await user.getIdToken();
                await fetch(`/api/buses/${registeredBus.busId}/toggle-active`, {
                  method: "PUT",
                  headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json",
                  },
                });
              }
            } catch (toggleError) {
              console.error("Auto-stop sharing before signout failed:", toggleError);
            } finally {
              stopGps();
              await signOut(auth);
              if (onSignedOut) onSignedOut();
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
        <OwnerLiveGpsHud
          registeredBus={registeredBus}
          isSharing={isSharing}
          currentPos={currentPos}
          gpsError={gpsError}
          isToggling={isToggling}
          handleToggleActive={handleToggleActive}
          showDeleteModal={showDeleteModal}
          setShowDeleteModal={setShowDeleteModal}
          isDeleting={isDeleting}
          handleDeleteBus={handleDeleteBus}
        />
      ) : (
        <OwnerRegistrationForm
          plateNumber={plateNumber}
          setPlateNumber={setPlateNumber}
          routeNumber={routeNumber}
          setRouteNumber={setRouteNumber}
          originCity={originCity}
          setOriginCity={setOriginCity}
          originLocation={originLocation}
          setOriginLocation={setOriginLocation}
          destinationCity={destinationCity}
          setDestinationCity={setDestinationCity}
          destinationLocation={destinationLocation}
          setDestinationLocation={setDestinationLocation}
          middleStops={middleStops}
          newMiddleLocation={newMiddleLocation}
          setNewMiddleLocation={setNewMiddleLocation}
          handleAddMiddleCity={handleAddMiddleCity}
          removeMiddleCity={removeMiddleCity}
          handleDragStart={handleDragStart}
          handleDragEnter={handleDragEnter}
          handleDrop={handleDrop}
          handleRegister={handleRegister}
          registering={registering}
          error={error}
        />
      )}
    </div>
  );
}
