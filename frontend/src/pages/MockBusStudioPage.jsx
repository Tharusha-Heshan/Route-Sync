import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  BusFront,
  Plus,
  Trash2,
  MapPin,
  RefreshCw,
  Eye,
  Check,
  Dices,
  ExternalLink,
  X,
  Edit3,
  ArrowLeftRight,
  ArrowUpDown,
  TriangleAlert,
} from "lucide-react";
import AppTopbar from "@/components/layout/AppTopbar";
import { COLORS } from "@/lib/theme";
import BusMap from "@/components/map/BusMap";
import NominatimPlacePicker from "@/components/places/NominatimPlacePicker";
import { computeRoadRoute, computeOsrmRoute, decodePolyline } from "@/lib/routeDirections";
import { haversineDistanceMeters } from "@/features/passenger/lib/busProgress";
import { computeH3CellsForPath, computeMultiLevelH3Layers } from "@/lib/h3Transit";
import { useWebSocket } from "@/hooks/useWebSocket";
import "./MockBusStudioPage.css";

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

async function reverseGeocodeCoords(lat, lng) {
  try {
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=jsonv2&addressdetails=1`
    );
    if (resp.ok) {
      const data = await resp.json();
      let name = data.display_name || `Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
      if (name.includes(",")) {
        const parts = name.split(",");
        name = parts.slice(0, 2).map((p) => p.trim()).join(", ");
      }
      const city =
        data.address?.city ||
        data.address?.town ||
        data.address?.suburb ||
        data.address?.neighbourhood ||
        "";
      return {
        placeId: `pin-${Date.now()}`,
        placeName: name,
        cityName: city,
        latitude: lat,
        longitude: lng,
      };
    }
  } catch (err) {
    console.warn("Reverse geocode failed:", err);
  }

  return {
    placeId: `pin-${Date.now()}`,
    placeName: `Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    cityName: "",
    latitude: lat,
    longitude: lng,
  };
}

export default function MockBusStudioPage() {
  const navigate = useNavigate();
  const { buses } = useWebSocket();

  // Tab State: 'create' | 'active'
  const [activeTab, setActiveTab] = useState("create");

  // Form State
  const [routeNumber, setRouteNumber] = useState("");
  const [plateNumber, setPlateNumber] = useState("");
  const [busType, setBusType] = useState("AC Luxury");
  const [routeColor, setRouteColor] = useState(COLORS.accent);
  const [editTravelDirection, setEditTravelDirection] = useState("FORWARD");

  const [originLocation, setOriginLocation] = useState(null);
  const [originCity, setOriginCity] = useState("");
  const [destinationLocation, setDestinationLocation] = useState(null);
  const [destinationCity, setDestinationCity] = useState("");

  const [waypoints, setWaypoints] = useState([]);
  const [newWaypointLocation, setNewWaypointLocation] = useState(null);

  // Pin Picker Mode: 'origin' | 'destination' | 'waypoint' | null
  const [pinPickerMode, setPinPickerMode] = useState(null);

  // Computed Route & H3 State
  const [routeStats, setRouteStats] = useState({
    distanceMeters: null,
    durationMillis: null,
    totalPoints: 0,
    loading: false,
    error: null,
  });
  const [computedPolyline, setComputedPolyline] = useState(null);
  const [computedPath, setComputedPath] = useState([]);
  const [showH3Hexagons, setShowH3Hexagons] = useState(true);

  // Active Mock & Owner Buses List State
  const [mockBuses, setMockBuses] = useState([]);
  const [mockBusesLoading, setMockBusesLoading] = useState(false);
  const [previewBus, setPreviewBus] = useState(null);
  const [busFilter, setBusFilter] = useState("all"); // 'all' | 'mock' | 'owner'
  const [confirmDeleteId, setConfirmDeleteId] = useState(null); // inline confirm state

  const isBusMock = (bus) => {
    return bus.mock === true || (bus.id && bus.id.startsWith("MOCK-BUS-"));
  };

  const filteredBuses = useMemo(() => {
    if (busFilter === "mock") return mockBuses.filter(isBusMock);
    if (busFilter === "owner") return mockBuses.filter((b) => !isBusMock(b));
    return mockBuses;
  }, [mockBuses, busFilter]);

  // Submission & Edit State
  const [editingBusId, setEditingBusId] = useState(null);
  const [editActiveStatus, setEditActiveStatus] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(null);
  const [submitError, setSubmitError] = useState(null);

  // Generate random plate
  const handleRandomPlate = () => {
    const letters = ["NC", "ND", "WP", "SP", "CP"];
    const prefix = letters[Math.floor(Math.random() * letters.length)];
    const num = Math.floor(1000 + Math.random() * 9000);
    setPlateNumber(`${prefix}-${num}`);
  };

  // Load existing mock buses
  const loadMockBuses = useCallback(async () => {
    setMockBusesLoading(true);
    try {
      const res = await fetch("/api/dev/mock-buses");
      if (res.ok) {
        const data = await res.json();
        setMockBuses(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.error("Failed to load mock buses:", err);
    } finally {
      setMockBusesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMockBuses();
  }, [loadMockBuses]);

  // Compute road route polyline whenever origin, waypoints, or destination change
  useEffect(() => {
    let isMounted = true;

    async function updateRoutePreview() {
      if (!originLocation || !destinationLocation) {
        setComputedPolyline(null);
        setComputedPath([]);
        setRouteStats({
          distanceMeters: null,
          durationMillis: null,
          totalPoints: 0,
          loading: false,
          error: null,
        });
        return;
      }

      setRouteStats((prev) => ({ ...prev, loading: true, error: null }));

      const stopsForRoute = [
        originLocation,
        ...waypoints.map((wp) => wp.location).filter(Boolean),
        destinationLocation,
      ].filter(
        (stop) =>
          stop &&
          Number.isFinite(Number(stop.latitude)) &&
          Number.isFinite(Number(stop.longitude))
      );

      try {
        const result = await computeRoadRoute(stopsForRoute);
        if (!isMounted) return;

        if (result && result.path && result.path.length >= 2) {
          setComputedPath(result.path);
          setComputedPolyline(result.encodedPolyline || JSON.stringify(result.path));
          setRouteStats({
            distanceMeters: result.distanceMeters,
            durationMillis: result.durationMillis,
            totalPoints: result.path.length,
            loading: false,
            error: null,
          });
        } else {
          throw new Error("Could not compute road route");
        }
      } catch (err) {
        if (!isMounted) return;
        console.warn("Google road route failed in the browser, trying OSRM:", err);

        // Fallback 1: OSRM straight from the browser (works even when the backend's
        // outbound HTTPS is blocked, e.g. by antivirus TLS scanning).
        try {
          const osrm = await computeOsrmRoute(stopsForRoute);
          if (!isMounted) return;
          setComputedPath(osrm.path);
          setComputedPolyline(osrm.encodedPolyline);
          setRouteStats({
            distanceMeters: osrm.distanceMeters,
            durationMillis: osrm.durationMillis,
            totalPoints: osrm.path.length,
            loading: false,
            error: null,
          });
          return;
        } catch (osrmErr) {
          if (!isMounted) return;
          console.warn("OSRM road route failed in the browser, asking the backend instead:", osrmErr);
        }

        // Fallback 2: backend routing (Google server key -> OSRM -> straight line), same chain the seeder uses.
        try {
          const resp = await fetch("/api/dev/mock-buses/route-preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              originLocation,
              destinationLocation,
              waypoints: waypoints
                .filter((wp) => wp.location)
                .map((wp, i) => ({ location: wp.location, orderIndex: i + 1 })),
            }),
          });
          if (!resp.ok) throw new Error(`Backend route preview returned ${resp.status}`);
          const { encodedPolyline } = await resp.json();
          const path = encodedPolyline ? decodePolyline(encodedPolyline) : [];
          if (!isMounted) return;
          if (path.length < 2) throw new Error("Backend returned an empty road path");

          let meters = 0;
          for (let i = 1; i < path.length; i++) {
            meters += haversineDistanceMeters(
              path[i - 1].latitude, path[i - 1].longitude, path[i].latitude, path[i].longitude
            );
          }
          setComputedPath(path);
          setComputedPolyline(encodedPolyline);
          setRouteStats({
            distanceMeters: Math.round(meters),
            durationMillis: null,
            totalPoints: path.length,
            loading: false,
            error: null,
          });
        } catch (fallbackErr) {
          if (!isMounted) return;
          console.warn("Backend road route fallback failed:", fallbackErr);
          setComputedPath([]);
          setComputedPolyline(null);
          setRouteStats((prev) => ({
            ...prev,
            loading: false,
            error: "Unable to calculate road route between these points.",
          }));
        }
      }
    }

    const timer = setTimeout(updateRoutePreview, 400);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [originLocation, destinationLocation, waypoints]);

  // Compute multi-level H3 layers for the preview path
  const h3Layers = useMemo(() => {
    if (!computedPath || computedPath.length === 0) return null;
    const baseCells = computeH3CellsForPath(computedPath, 9);
    return computeMultiLevelH3Layers(baseCells);
  }, [computedPath]);

  // Pin dropping handlers
  const handlePinOrigin = async (coords) => {
    setOriginLocation({
      placeId: `pin-origin-${Date.now()}`,
      placeName: "Locating address...",
      cityName: "",
      latitude: coords.lat,
      longitude: coords.lng,
    });
    setPinPickerMode(null);

    const loc = await reverseGeocodeCoords(coords.lat, coords.lng);
    setOriginLocation(loc);
    if (loc.cityName) {
      setOriginCity(loc.cityName);
    }
  };

  const handlePinDestination = async (coords) => {
    setDestinationLocation({
      placeId: `pin-dest-${Date.now()}`,
      placeName: "Locating address...",
      cityName: "",
      latitude: coords.lat,
      longitude: coords.lng,
    });
    setPinPickerMode(null);

    const loc = await reverseGeocodeCoords(coords.lat, coords.lng);
    setDestinationLocation(loc);
    if (loc.cityName) {
      setDestinationCity(loc.cityName);
    }
  };

  const handlePinWaypoint = async (coords) => {
    const tempIndex = waypoints.length + 1;
    const tempWp = {
      location: {
        placeId: `pin-wp-${Date.now()}`,
        placeName: `Waypoint #${tempIndex}...`,
        cityName: "",
        latitude: coords.lat,
        longitude: coords.lng,
      },
      orderIndex: tempIndex,
    };

    setWaypoints((prev) => [...prev, tempWp]);
    setPinPickerMode(null);

    const loc = await reverseGeocodeCoords(coords.lat, coords.lng);
    setWaypoints((prev) =>
      prev.map((item, idx) => (idx === prev.length - 1 ? { ...item, location: loc } : item))
    );
  };

  const handleAddTextWaypoint = () => {
    if (!newWaypointLocation) return;
    setWaypoints((prev) => [
      ...prev,
      {
        location: newWaypointLocation,
        orderIndex: prev.length + 1,
      },
    ]);
    setNewWaypointLocation(null);
  };

  const handleRemoveWaypoint = (indexToRemove) => {
    setWaypoints((prev) =>
      prev
        .filter((_, idx) => idx !== indexToRemove)
        .map((wp, idx) => ({ ...wp, orderIndex: idx + 1 }))
    );
  };

  // Start Editing an Existing Bus
  const handleStartEdit = (bus) => {
    setEditingBusId(bus.id);
    setRouteNumber(bus.routeNumber || "");
    setPlateNumber(bus.plateNumber || "");
    setBusType(bus.busType || "AC Luxury");
    setOriginLocation(bus.originLocation || null);
    setOriginCity(bus.originCity || "");
    setDestinationLocation(bus.destinationLocation || null);
    setDestinationCity(bus.destinationCity || "");
    setWaypoints(
      Array.isArray(bus.waypoints)
        ? bus.waypoints.map((wp, i) => ({
            location: wp.location,
            orderIndex: wp.orderIndex || i + 1,
          }))
        : []
    );
    setEditActiveStatus(bus.active !== false);
    setEditTravelDirection(bus.travelDirection || "FORWARD");

    if (bus.routePolyline) {
      const poly = bus.routePolyline.trim();
      let path = [];
      try {
        if (poly.startsWith("[") && poly.endsWith("]")) {
          path = JSON.parse(poly);
        } else {
          path = decodePolyline(poly);
        }
      } catch (e) {
        console.warn("Could not decode polyline for edit:", e);
      }
      setComputedPath(path);
      setComputedPolyline(bus.routePolyline);
    }

    setSubmitError(null);
    setSubmitSuccess(null);
    setActiveTab("create");
  };

  // Cancel Editing
  const handleCancelEdit = () => {
    setEditingBusId(null);
    setRouteNumber("");
    setPlateNumber("");
    setOriginLocation(null);
    setOriginCity("");
    setDestinationLocation(null);
    setDestinationCity("");
    setWaypoints([]);
    setComputedPolyline(null);
    setComputedPath([]);
    setEditActiveStatus(true);
    setEditTravelDirection("FORWARD");
    setSubmitError(null);
  };

  // Swap Origin and Destination (Quick Direction Reversal)
  const handleSwapOriginDestination = () => {
    const tempOriginLoc = originLocation;
    const tempOriginCity = originCity;
    setOriginLocation(destinationLocation);
    setOriginCity(destinationCity);
    setDestinationLocation(tempOriginLoc);
    setDestinationCity(tempOriginCity);

    setWaypoints((prev) =>
      [...prev].reverse().map((wp, idx) => ({ ...wp, orderIndex: idx + 1 }))
    );

    if (computedPath && computedPath.length > 0) {
      setComputedPath((prev) => [...prev].reverse());
    }
  };

  // Toggle Live/Active Status of a Mock Bus
  const handleToggleBusStatus = async (busId) => {
    setActionLoadingId(busId);
    try {
      const res = await fetch(`/api/dev/mock-buses/${busId}/toggle-status`, {
        method: "PATCH",
      });
      if (res.ok) {
        const updated = await res.json();
        setMockBuses((prev) => prev.map((b) => (b.id === busId ? updated : b)));
        if (previewBus?.id === busId) {
          setPreviewBus(updated);
        }
        if (editingBusId === busId) {
          setEditActiveStatus(updated.active !== false);
        }
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "Could not change the bus status");
      }
    } catch (err) {
      console.error("Failed to toggle bus status:", err);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Reverse Route of a Mock Bus
  const handleReverseBusRoute = async (busId) => {
    setActionLoadingId(busId);
    try {
      const res = await fetch(`/api/dev/mock-buses/${busId}/reverse`, {
        method: "POST",
      });
      if (res.ok) {
        const updated = await res.json();
        setMockBuses((prev) => prev.map((b) => (b.id === busId ? updated : b)));
        if (previewBus?.id === busId) {
          setPreviewBus(updated);
        }
        if (editingBusId === busId) {
          handleStartEdit(updated);
        }
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "Could not reverse the route");
      }
    } catch (err) {
      console.error("Failed to reverse bus route:", err);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Submit & Create or Update Mock Bus
  const handleCreateMockBus = async (e) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    if (!routeNumber.trim()) {
      setSubmitError("Add a route number");
      return;
    }
    if (!originLocation || !destinationLocation) {
      setSubmitError("Pick a start and an end");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        routeNumber: routeNumber.trim(),
        plateNumber: plateNumber.trim() || `NC-${Math.floor(1000 + Math.random() * 9000)}`,
        busType,
        originCity: originCity.trim() || originLocation.cityName || "Origin",
        destinationCity: destinationCity.trim() || destinationLocation.cityName || "Destination",
        originLocation,
        destinationLocation,
        waypoints: waypoints.map((wp, i) => ({
          location: wp.location,
          orderIndex: i + 1,
        })),
        routePolyline: computedPolyline,
        h3Cells: h3Layers?.dist0 || [],
        active: editActiveStatus,
        travelDirection: editTravelDirection || "FORWARD",
      };

      const url = editingBusId ? `/api/dev/mock-buses/${editingBusId}` : "/api/dev/mock-buses";
      const method = editingBusId ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const saved = await res.json();
        const wasEditing = !!editingBusId;
        setSubmitSuccess({ ...saved, wasEditing });
        await loadMockBuses();

        if (previewBus && previewBus.id === saved.id) {
          setPreviewBus(saved);
        }

        if (wasEditing) {
          // If we were editing, stay in edit mode with updated data or clear smoothly
          handleStartEdit(saved);
        } else {
          // Reset form for fresh creation
          handleCancelEdit();
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        setSubmitError(errData.error || `Could not ${editingBusId ? "save" : "create"} the bus`);
      }
    } catch (err) {
      console.error(`Failed to ${editingBusId ? "update" : "create"} mock bus:`, err);
      setSubmitError(`Could not reach the server to ${editingBusId ? "save" : "create"} the bus`);
    } finally {
      setSubmitting(false);
    }
  };

  // Delete Mock Bus
  const handleDeleteMockBus = async (busId) => {
    try {
      const res = await fetch(`/api/dev/mock-buses/${busId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        if (previewBus?.id === busId) {
          setPreviewBus(null);
        }
        setConfirmDeleteId(null);
        loadMockBuses();
      }
    } catch (err) {
      console.error("Failed to delete mock bus:", err);
    }
  };

  // Reseed defaults
  const handleReseedDefaults = async () => {
    try {
      const res = await fetch("/api/dev/mock-buses/reseed", { method: "POST" });
      if (res.ok) {
        loadMockBuses();
        setPreviewBus(null);
      }
    } catch (err) {
      console.error("Failed to reseed mock buses:", err);
    }
  };

  // Route for map display
  const mapSelectedRoute = useMemo(() => {
    if (activeTab === "create") {
      if (computedPath.length >= 2) {
        return {
          id: "mock-preview",
          name: `Route ${routeNumber || "Preview"}, ${originCity || "Start"} to ${destinationCity || "End"}`,
          color: routeColor,
          path: computedPath,
          stopMarkers: [
            originLocation && {
              lat: Number(originLocation.latitude),
              lng: Number(originLocation.longitude),
              name: originCity || originLocation.placeName || "Origin",
              type: "origin",
            },
            destinationLocation && {
              lat: Number(destinationLocation.latitude),
              lng: Number(destinationLocation.longitude),
              name: destinationCity || destinationLocation.placeName || "Destination",
              type: "destination",
            },
          ].filter(Boolean),
        };
      }
      return null;
    }

    if (previewBus) {
      let path = [];
      if (previewBus.routePolyline) {
        const poly = previewBus.routePolyline.trim();
        if (poly.startsWith("[") && poly.endsWith("]")) {
          path = JSON.parse(poly);
        } else {
          path = decodePolyline(poly);
        }
      }

      return {
        id: previewBus.id,
        name: `Route ${previewBus.routeNumber}, ${previewBus.originCity || "Start"} to ${previewBus.destinationCity || "End"}`,
        color: previewBus.color || COLORS.accent,
        path,
        stopMarkers: [
          previewBus.originLocation && {
            lat: Number(previewBus.originLocation.latitude),
            lng: Number(previewBus.originLocation.longitude),
            name: previewBus.originCity || previewBus.originLocation.placeName || "Origin",
            type: "origin",
          },
          previewBus.destinationLocation && {
            lat: Number(previewBus.destinationLocation.latitude),
            lng: Number(previewBus.destinationLocation.longitude),
            name: previewBus.destinationCity || previewBus.destinationLocation.placeName || "Destination",
            type: "destination",
          },
        ].filter(Boolean),
      };
    }

    return null;
  }, [
    activeTab,
    computedPath,
    routeNumber,
    routeColor,
    originCity,
    destinationCity,
    originLocation,
    destinationLocation,
    previewBus,
  ]);

  const fromName = originCity || originLocation?.cityName || "Start";
  const toName = destinationCity || destinationLocation?.cityName || "End";

  const renderPin = (mode, label) => (
    <button
      type="button"
      onClick={() => setPinPickerMode((prev) => (prev === mode ? null : mode))}
      className={`ui-btn ui-btn--ghost ui-btn--sm ${pinPickerMode === mode ? "is-active" : ""}`}
      aria-pressed={pinPickerMode === mode}
    >
      <MapPin size={14} />
      {pinPickerMode === mode ? "Click the map" : label}
    </button>
  );

  return (
    <div className="studio-shell">
      <AppTopbar title="Mock buses">
        <button
          type="button"
          onClick={handleReseedDefaults}
          className="ui-btn ui-btn--secondary ui-btn--sm"
          title="Replace mock buses with the three default test routes"
        >
          <RefreshCw size={14} />
          Reset to defaults
        </button>
      </AppTopbar>

      <div className="studio-body">
        <aside className="studio-side">
          <div className="studio-side-head">
            <div className="ui-segmented" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "create"}
                onClick={() => {
                  setActiveTab("create");
                  setPreviewBus(null);
                }}
              >
                <Plus size={16} />
                {editingBusId ? "Edit bus" : "New bus"}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "active"}
                onClick={() => {
                  setActiveTab("active");
                  setPinPickerMode(null);
                }}
              >
                <BusFront size={16} />
                All buses <span className="ui-muted ui-num">{mockBuses.length}</span>
              </button>
            </div>
          </div>

          <div className="studio-side-scroll">
            {activeTab === "create" && (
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
            )}

            {activeTab === "active" && (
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
            )}
          </div>
        </aside>

        <main className="studio-map">
          <BusMap
            buses={buses}
            selectedRoute={mapSelectedRoute}
            pickupLocation={activeTab === "create" ? originLocation : null}
            dropoffLocation={activeTab === "create" ? destinationLocation : null}
            waypointMarkers={activeTab === "create" ? waypoints.map((w) => w.location).filter(Boolean) : []}
            pinPickerMode={pinPickerMode}
            onPickupPinned={handlePinOrigin}
            onDropoffPinned={handlePinDestination}
            onWaypointPinned={handlePinWaypoint}
            h3Layers={h3Layers}
            showH3Hexagons={showH3Hexagons}
          />

          {h3Layers && (
            <button
              type="button"
              role="switch"
              aria-checked={showH3Hexagons}
              onClick={() => setShowH3Hexagons((prev) => !prev)}
              className="studio-map-toggle ui-floating"
            >
              <span className="ui-switch" aria-checked={showH3Hexagons} />
              Coverage hexagons
            </button>
          )}
        </main>
      </div>
    </div>
  );
}
