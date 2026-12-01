import React, { useState, useEffect, useRef } from "react";
import { LogOut, TriangleAlert } from "lucide-react";
import { auth } from "../../lib/firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import FirebaseAuth from "../common/FirebaseAuth";
import OwnerRegistrationForm from "./OwnerRegistrationForm";
import OwnerLiveGpsHud from "./OwnerLiveGpsHud";
import { computeRoadRoute } from "../../lib/routeDirections";
import { computeH3CellsForPath } from "../../lib/h3Transit";
import "./OwnerDashboardPanel.css";

export default function OwnerDashboardPanel({
  onRegistered,
  onDataDeleted,
  onPathChange,
  onLocationChange,
  onSignedOut,
  onAuthStatusChange,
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

    const isReverse = registeredBus?.travelDirection === "REVERSE";

    const baseStops = [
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

    const activeStops = isReverse ? [...baseStops].reverse() : baseStops;

    onPathChange({
      busId: registeredBus?.busId || null,
      plateNumber,
      routeNumber,
      originCity: isReverse ? destinationCity : originCity,
      destinationCity: isReverse ? originCity : destinationCity,
      originLocation: isReverse ? destinationLocation : originLocation,
      destinationLocation: isReverse ? originLocation : destinationLocation,
      middleStops,
      stops: activeStops,
      travelDirection: registeredBus?.travelDirection || "FORWARD",
      routePolyline: registeredBus?.routePolyline || null,
    });
  }, [
    registeredBus?.busId,
    registeredBus?.travelDirection,
    registeredBus?.routePolyline,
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
        setError("Could not load your bus. Refresh to try again");
      }
    } catch (err) {
      console.error("Failed to fetch my-bus:", err);
      setError("Could not reach the server to load your bus");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
      if (onAuthStatusChange) {
        onAuthStatusChange(Boolean(firebaseUser));
      }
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
      setGpsError("This browser cannot share location. Try a phone browser");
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
        setGpsError("No GPS signal. Allow location access for this site");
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
        body: JSON.stringify({ active: nextState }),
      });

      if (res.ok) {
        const data = await res.json();
        const newActive = Boolean(data.active);
        setRegisteredBus((prev) => ({
          ...prev,
          active: newActive,
        }));
        setIsSharing(newActive);

        if (newActive) {
          startGps(registeredBus.busId, user);
        } else {
          stopGps();
        }
      } else {
        setError(`Could not change sharing (error ${res.status})`);
      }
    } catch (err) {
      console.error("Toggle active error:", err);
      setError("Could not reach the server to change sharing");
    } finally {
      setIsToggling(false);
    }
  };

  // Switch travel direction with confirmation
  const [isUpdatingDirection, setIsUpdatingDirection] = useState(false);
  const handleSwitchDirection = async (newDirection) => {
    if (!registeredBus || !user || isUpdatingDirection) return;
    setIsUpdatingDirection(true);
    setError(null);

    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/buses/${registeredBus.busId}/direction`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ direction: newDirection }),
      });

      if (res.ok) {
        const data = await res.json();
        setRegisteredBus((prev) => ({
          ...prev,
          travelDirection: data.travelDirection,
        }));
      } else {
        setError("Could not switch direction");
      }
    } catch (err) {
      console.error("Switch direction error:", err);
      setError("Could not reach the server to switch direction");
    } finally {
      setIsUpdatingDirection(false);
    }
  };

  // Set Next Scheduled Trip
  const handleSaveNextTrip = async (departureTime, nextDirection) => {
    if (!registeredBus || !user) return;
    setError(null);

    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/buses/${registeredBus.busId}/next-trip`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          nextDepartureTime: departureTime,
          nextTripDirection: nextDirection,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setRegisteredBus((prev) => ({
          ...prev,
          nextDepartureTime: data.nextDepartureTime,
          nextTripDirection: data.nextTripDirection,
        }));
      } else {
        setError("Could not save the next trip");
      }
    } catch (err) {
      console.error("Save next trip error:", err);
      setError("Could not reach the server to save the next trip");
    }
  };

  // Register New Bus
  const handleRegister = async (e) => {
    e.preventDefault();
    if (!user) {
      setError("Sign in to register a bus");
      return;
    }

    if (!originLocation || !destinationLocation) {
      setError("Pick the start and end from the search results");
      return;
    }

    setRegistering(true);
    setError(null);

    try {
      // Calculate road polyline upfront using Google Routes API
      const stopsForRoute = [
        originLocation,
        ...middleStops.map((s) => s.location).filter(Boolean),
        destinationLocation,
      ].filter(
        (stop) =>
          stop &&
          Number.isFinite(Number(stop.latitude)) &&
          Number.isFinite(Number(stop.longitude)) &&
          !(Number(stop.latitude) === 0 && Number(stop.longitude) === 0)
      );

      let computedPolyline = null;
      let computedH3Cells = [];
      try {
        if (stopsForRoute.length >= 2) {
          const routeResult = await computeRoadRoute(stopsForRoute);
          // Prefer compact Google Encoded Polyline (~3KB instead of ~600KB)
          if (routeResult?.encodedPolyline) {
            computedPolyline = routeResult.encodedPolyline;
          } else if (routeResult?.path?.length > 0) {
            computedPolyline = JSON.stringify(routeResult.path);
          }

          if (routeResult?.path?.length > 0) {
            computedH3Cells = computeH3CellsForPath(routeResult.path, 9);
          }
        }
      } catch (routeErr) {
        console.warn("Could not pre-calculate road polyline during registration:", routeErr);
      }

      if (computedH3Cells.length === 0 && stopsForRoute.length > 0) {
        computedH3Cells = computeH3CellsForPath(stopsForRoute, 9);
      }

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
        routePolyline: computedPolyline,
        h3Cells: computedH3Cells,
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
        setError(errText || "Registration failed. Check the details and try again");
      }
    } catch (err) {
      console.error("Bus registration exception:", err);
      setError("Could not reach the server to register your bus");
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
        setError(`Could not remove the bus (error ${res.status})`);
      }
    } catch (err) {
      setError("Could not reach the server to remove the bus");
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

  const handleSignOut = async () => {
    try {
      if (registeredBus && isSharing && user) {
        const token = await user.getIdToken();
        await fetch(`/api/buses/${registeredBus.busId}/toggle-active`, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ active: false }),
        });
      }
    } catch (toggleError) {
      console.error("Auto-stop sharing before signout failed:", toggleError);
    } finally {
      stopGps();
      await signOut(auth);
      if (onSignedOut) onSignedOut();
    }
  };

  if (authLoading || loading) {
    return (
      <div className="owner-panel">
        <div className="ui-loading owner-panel-loading">
          <span className="ui-spinner" />
          Loading your bus
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="owner-panel owner-panel--auth">
        <FirebaseAuth
          onAuthSuccess={(authUser) => {
            setUser(authUser);
            if (onAuthStatusChange) onAuthStatusChange(true);
          }}
        />
      </div>
    );
  }

  return (
    <div className="owner-panel">
      <div className="owner-account">
        <span className="owner-avatar" aria-hidden="true">
          {user.email ? user.email[0].toUpperCase() : "O"}
        </span>
        <span className="owner-account-email">{user.email}</span>
        <button type="button" onClick={handleSignOut} className="ui-btn ui-btn--ghost ui-btn--sm">
          <LogOut size={14} />
          Sign out
        </button>
      </div>

      {registeredBus ? (
        <>
          {error && (
            <div className="ui-notice ui-notice--error">
              <TriangleAlert size={16} />
              {error}
            </div>
          )}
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
            handleSwitchDirection={handleSwitchDirection}
            handleSaveNextTrip={handleSaveNextTrip}
            isUpdatingDirection={isUpdatingDirection}
          />
        </>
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
