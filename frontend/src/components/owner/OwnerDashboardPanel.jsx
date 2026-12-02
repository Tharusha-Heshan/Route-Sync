import React, { useState, useEffect, useRef } from "react";
import { LogOut, TriangleAlert } from "lucide-react";
import { auth } from "../../lib/firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import FirebaseAuth from "../common/FirebaseAuth";
import OwnerRegistrationForm from "./OwnerRegistrationForm";
import OwnerLiveGpsHud from "./OwnerLiveGpsHud";
import { computeRoadRoute } from "../../lib/routeDirections";
import { computeH3CellsForPath } from "../../lib/h3Transit";
import { reverseGeocode } from "../../lib/reverseGeocode";
import "./OwnerDashboardPanel.css";

function isUsableStop(stop) {
  if (!stop) return false;
  const lat = Number(stop.latitude);
  const lng = Number(stop.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
}

/** Identity of a stop list by position, so a renamed city doesn't count as a new route. */
function stopsKey(stops) {
  return stops
    .filter(isUsableStop)
    .map((s) => `${Number(s.latitude).toFixed(6)},${Number(s.longitude).toFixed(6)}`)
    .join("|");
}

function savedStops(bus) {
  if (!bus) return [];
  const middle = Array.isArray(bus.waypoints)
    ? [...bus.waypoints].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)).map((wp) => wp.location || wp)
    : [];
  return [bus.originLocation, ...middle, bus.destinationLocation].filter(Boolean);
}

/** Road polyline and H3 cells for a stop list (one Google Routes call, straight lines as a fallback). */
async function computeRouteGeometry(stops) {
  const usable = stops.filter(isUsableStop);
  let routePolyline = null;
  let h3Cells = [];
  try {
    if (usable.length >= 2) {
      const routeResult = await computeRoadRoute(usable);
      // Prefer the compact Google encoded polyline (~3 KB instead of ~600 KB)
      if (routeResult?.encodedPolyline) {
        routePolyline = routeResult.encodedPolyline;
      } else if (routeResult?.path?.length > 0) {
        routePolyline = JSON.stringify(routeResult.path);
      }
      if (routeResult?.path?.length > 0) {
        h3Cells = computeH3CellsForPath(routeResult.path, 9);
      }
    }
  } catch (routeErr) {
    console.warn("Could not calculate the road polyline:", routeErr);
  }
  if (h3Cells.length === 0 && usable.length > 0) {
    h3Cells = computeH3CellsForPath(usable, 9);
  }
  return { routePolyline, h3Cells };
}

function toLocationPayload(loc, cityOverride) {
  if (!loc) return null;
  return {
    placeId: loc.placeId || null,
    placeName: loc.placeName || null,
    cityName: (cityOverride || loc.cityName || "").trim(),
    latitude: Number(loc.latitude),
    longitude: Number(loc.longitude),
  };
}

export default function OwnerDashboardPanel({
  onRegistered,
  onDataDeleted,
  onPathChange,
  onLocationChange,
  onSignedOut,
  onAuthStatusChange,
  // Pin on map: the page owns the map, the panel owns the form.
  activePinTarget = null,
  onRequestPin,
  registerPinSink,
}) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [registeredBus, setRegisteredBus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [isSharing, setIsSharing] = useState(false);
  const [currentPos, setCurrentPos] = useState(null);
  const [gpsError, setGpsError] = useState(null);

  // Off-route warning from the server ({ meters, seconds }) and the notice shown after it stopped sharing
  const [routeWarning, setRouteWarning] = useState(null);
  const [autoStopNotice, setAutoStopNotice] = useState(null);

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

  // Route editing for an already registered bus
  const [isEditingRoute, setIsEditingRoute] = useState(false);
  const [savingRoute, setSavingRoute] = useState(false);

  // Drag and drop refs
  const dragItem = useRef(null);
  const dragOverItem = useRef(null);

  const savedRouteKey = stopsKey(savedStops(registeredBus));
  const savedPolyline = registeredBus?.routePolyline || null;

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
      // Stops in their saved (outbound) order and whether the form is open, for the map's edit pins.
      routeOrigin: originLocation,
      routeDestination: destinationLocation,
      isEditingRoute: !registeredBus?.busId || isEditingRoute,
      travelDirection: registeredBus?.travelDirection || "FORWARD",
      // While the stops are being edited the stored road path no longer matches, so the preview redraws it.
      routePolyline:
        savedPolyline && stopsKey(baseStops) === savedRouteKey ? savedPolyline : null,
    });
  }, [
    registeredBus?.busId,
    registeredBus?.travelDirection,
    savedPolyline,
    savedRouteKey,
    isEditingRoute,
    originCity,
    destinationCity,
    originLocation,
    destinationLocation,
    middleStops,
    plateNumber,
    routeNumber,
    onPathChange,
  ]);

  // Put a saved bus's details into the form fields
  const fillFormFromBus = (data) => {
    setPlateNumber(data.plateNumber || "");
    setRouteNumber(data.routeNumber || "");
    setOriginCity(data.originCity || "");
    setDestinationCity(data.destinationCity || "");
    setOriginLocation(data.originLocation || null);
    setDestinationLocation(data.destinationLocation || null);
    const middle = savedStops(data).slice(1, -1);
    setMiddleStops(middle.map((location) => ({ location })));
    setNewMiddleLocation(null);
  };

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

        fillFormFromBus(data);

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
  const postLocation = async (busId, lat, lng, speed, heading, firebaseUser, accuracy) => {
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch(`/api/buses/${busId}/location`, {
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
          accuracy: Number.isFinite(accuracy) ? accuracy : null,
        }),
      });

      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      if (!data) return;

      if (data.status === "auto-stopped" || data.active === false) {
        // The server stopped sharing (bus left its route) or sharing was already off elsewhere.
        stopGps();
        setIsSharing(false);
        setRegisteredBus((prev) => (prev ? { ...prev, active: false } : prev));
        setRouteWarning(null);
        if (data.status === "auto-stopped") {
          setAutoStopNotice({ meters: data.offRouteMeters, at: new Date() });
        }
        return;
      }

      if (data.routeStatus === "OFF_ROUTE") {
        setRouteWarning({ meters: data.offRouteMeters, seconds: data.autoStopInSeconds });
      } else {
        setRouteWarning(null);
      }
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
          accuracy: pos.coords.accuracy,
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
          firebaseUser,
          latestPosition.accuracy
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
    setRouteWarning(null);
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
    setAutoStopNotice(null);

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
      const { routePolyline: computedPolyline, h3Cells: computedH3Cells } = await computeRouteGeometry([
        originLocation,
        ...middleStops.map((s) => s.location).filter(Boolean),
        destinationLocation,
      ]);

      const token = await user.getIdToken();
      const payload = {
        plateNumber: plateNumber.trim(),
        routeNumber: routeNumber.trim(),
        originCity: originCity.trim(),
        destinationCity: destinationCity.trim(),
        originLocation,
        destinationLocation,
        // The backend reads the stops in between from middleStops
        middleStops: middleStops.map((stop) => toLocationPayload(stop.location)).filter(Boolean),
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

  const routeStopsChanged =
    Boolean(registeredBus) &&
    stopsKey([originLocation, ...middleStops.map((s) => s.location), destinationLocation].filter(Boolean)) !==
      savedRouteKey;

  const handleStartEditRoute = () => {
    if (!registeredBus) return;
    fillFormFromBus(registeredBus);
    setError(null);
    setIsEditingRoute(true);
  };

  const handleCancelEditRoute = () => {
    if (registeredBus) fillFormFromBus(registeredBus);
    setError(null);
    setIsEditingRoute(false);
    onRequestPin?.(null);
  };

  // Save edits to the bus details and route
  const handleSaveRoute = async (e) => {
    e.preventDefault();
    if (!registeredBus || !user || savingRoute) return;
    if (!isUsableStop(originLocation) || !isUsableStop(destinationLocation)) {
      setError("Pick the start and end from the search results");
      return;
    }

    setSavingRoute(true);
    setError(null);

    try {
      // Only redraw the road path when the stops moved; renames and plate changes reuse the stored one.
      let geometry = { routePolyline: null, h3Cells: [] };
      if (routeStopsChanged || !registeredBus.routePolyline) {
        geometry = await computeRouteGeometry([
          originLocation,
          ...middleStops.map((s) => s.location).filter(Boolean),
          destinationLocation,
        ]);
      }

      const token = await user.getIdToken();
      const res = await fetch(`/api/buses/${registeredBus.busId}/route`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          plateNumber: plateNumber.trim(),
          routeNumber: routeNumber.trim(),
          originCity: originCity.trim(),
          destinationCity: destinationCity.trim(),
          originLocation: toLocationPayload(originLocation, originCity),
          destinationLocation: toLocationPayload(destinationLocation, destinationCity),
          middleStops: middleStops.map((stop) => toLocationPayload(stop.location)).filter(Boolean),
          routePolyline: geometry.routePolyline,
          h3Cells: geometry.h3Cells,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setRegisteredBus((prev) => ({ ...prev, ...data }));
        fillFormFromBus(data);
        setIsEditingRoute(false);
        onRequestPin?.(null);
      } else {
        let message = `Could not save the route (error ${res.status})`;
        try {
          const body = await res.json();
          if (body?.error) message = body.error;
        } catch {
          // keep the generic message
        }
        setError(message);
      }
    } catch (err) {
      console.error("Save route error:", err);
      setError("Could not reach the server to save the route");
    } finally {
      setSavingRoute(false);
    }
  };

  // A point picked (or a pin dragged) on the map. target: "origin" | "destination" | "new-stop" | "stop:<index>"
  const pinTokenRef = useRef(0);
  const applyPin = (target, { lat, lng }) => {
    const token = ++pinTokenRef.current;
    const placeholder = {
      placeId: `pin-${Date.now()}`,
      placeName: "Finding the address",
      cityName: "",
      latitude: lat,
      longitude: lng,
    };
    const stopIndex = target.startsWith("stop:") ? Number(target.slice(5)) : null;
    const prevCity =
      target === "origin" ? originLocation?.cityName || "" : target === "destination" ? destinationLocation?.cityName || "" : "";

    const place = (loc) => {
      if (target === "origin") setOriginLocation(loc);
      else if (target === "destination") setDestinationLocation(loc);
      else if (stopIndex != null) {
        setMiddleStops((prev) => prev.map((s, i) => (i === stopIndex ? { ...s, location: loc } : s)));
      }
    };

    // A new stop goes straight into the list; the address fills in when it arrives.
    let newStopId = null;
    if (target === "new-stop") {
      newStopId = placeholder.placeId;
      setMiddleStops((prev) => [...prev, { location: placeholder }]);
    } else {
      place(placeholder);
    }
    setError(null);

    reverseGeocode(lat, lng).then((loc) => {
      const named = { ...loc, latitude: lat, longitude: lng };
      if (newStopId) {
        setMiddleStops((prev) =>
          prev.map((s) => (s.location?.placeId === newStopId ? { ...s, location: { ...named, placeId: newStopId } } : s))
        );
        return;
      }
      if (token !== pinTokenRef.current) return; // a newer pin replaced this one
      place(named);
      // Keep a city name the owner typed; replace one that came from the previous pick.
      const updateCity = (current) => (!current || current === prevCity ? named.cityName || current : current);
      if (target === "origin") setOriginCity(updateCity);
      if (target === "destination") setDestinationCity(updateCity);
    });
  };

  useEffect(() => {
    if (!registerPinSink) return undefined;
    registerPinSink(applyPin);
    return () => registerPinSink(null);
  });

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

      {registeredBus && isEditingRoute ? (
        <OwnerRegistrationForm
          mode="edit"
          onCancel={handleCancelEditRoute}
          routeChanged={routeStopsChanged}
          isSharing={isSharing}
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
          handleRegister={handleSaveRoute}
          registering={savingRoute}
          error={error}
          activePinTarget={activePinTarget}
          onRequestPin={onRequestPin}
        />
      ) : registeredBus ? (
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
            onEditRoute={handleStartEditRoute}
            routeWarning={routeWarning}
            autoStopNotice={autoStopNotice}
            onDismissAutoStop={() => setAutoStopNotice(null)}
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
          activePinTarget={activePinTarget}
          onRequestPin={onRequestPin}
        />
      )}
    </div>
  );
}
