import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { BusFront, Plus, MapPin, RefreshCw } from "lucide-react";
import AppTopbar from "@/components/layout/AppTopbar";
import { COLORS } from "@/lib/theme";
import { decodePolyline } from "@/lib/routeDirections";
import BusMap from "@/components/map/BusMap";
import { useWebSocket } from "@/hooks/useWebSocket";
import "./MockBusStudioPage.css";
import { deleteMockBus, reseedMockBuses, reverseMockBus, saveMockBus, toggleMockBus } from "@/api/mockBuses";
import { useMockRoutePreview } from "@/features/dev-tools/mock-studio/useMockRoutePreview";
import { useMockBusList } from "@/features/dev-tools/mock-studio/useMockBusList";
import MockBusForm from "@/features/dev-tools/mock-studio/MockBusForm";
import MockBusList from "@/features/dev-tools/mock-studio/MockBusList";
import { reverseGeocode } from "@/lib/reverseGeocode";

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

  // Road route + H3 coverage for the form's stops
  const { routeStats, computedPolyline, setComputedPolyline, computedPath, setComputedPath, h3Layers } =
    useMockRoutePreview({ originLocation, destinationLocation, waypoints });
  const [showH3Hexagons, setShowH3Hexagons] = useState(true);

  // Bus list (mock and owner registered)
  const {
    mockBuses,
    setMockBuses,
    mockBusesLoading,
    previewBus,
    setPreviewBus,
    busFilter,
    setBusFilter,
    confirmDeleteId,
    setConfirmDeleteId,
    filteredBuses,
    loadMockBuses,
  } = useMockBusList();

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

    const loc = await reverseGeocode(coords.lat, coords.lng);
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

    const loc = await reverseGeocode(coords.lat, coords.lng);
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

    const loc = await reverseGeocode(coords.lat, coords.lng);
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
      const res = await toggleMockBus(busId);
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
      const res = await reverseMockBus(busId);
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

      const res = await saveMockBus(editingBusId, payload);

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
      const res = await deleteMockBus(busId);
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
      const res = await reseedMockBuses();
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
              <MockBusForm
                busType={busType}
                destinationCity={destinationCity}
                destinationLocation={destinationLocation}
                editActiveStatus={editActiveStatus}
                editTravelDirection={editTravelDirection}
                editingBusId={editingBusId}
                fromName={fromName}
                h3Layers={h3Layers}
                handleAddTextWaypoint={handleAddTextWaypoint}
                handleCancelEdit={handleCancelEdit}
                handleCreateMockBus={handleCreateMockBus}
                handleRandomPlate={handleRandomPlate}
                handleRemoveWaypoint={handleRemoveWaypoint}
                handleSwapOriginDestination={handleSwapOriginDestination}
                navigate={navigate}
                newWaypointLocation={newWaypointLocation}
                originCity={originCity}
                originLocation={originLocation}
                plateNumber={plateNumber}
                renderPin={renderPin}
                routeColor={routeColor}
                routeNumber={routeNumber}
                routeStats={routeStats}
                setBusType={setBusType}
                setDestinationCity={setDestinationCity}
                setDestinationLocation={setDestinationLocation}
                setEditActiveStatus={setEditActiveStatus}
                setEditTravelDirection={setEditTravelDirection}
                setNewWaypointLocation={setNewWaypointLocation}
                setOriginCity={setOriginCity}
                setOriginLocation={setOriginLocation}
                setPinPickerMode={setPinPickerMode}
                setPlateNumber={setPlateNumber}
                setRouteColor={setRouteColor}
                setRouteNumber={setRouteNumber}
                setSubmitSuccess={setSubmitSuccess}
                submitError={submitError}
                submitSuccess={submitSuccess}
                submitting={submitting}
                toName={toName}
                waypoints={waypoints}
              />
            )}

            {activeTab === "active" && (
              <MockBusList
                actionLoadingId={actionLoadingId}
                busFilter={busFilter}
                confirmDeleteId={confirmDeleteId}
                filteredBuses={filteredBuses}
                handleDeleteMockBus={handleDeleteMockBus}
                handleReverseBusRoute={handleReverseBusRoute}
                handleStartEdit={handleStartEdit}
                handleToggleBusStatus={handleToggleBusStatus}
                mockBuses={mockBuses}
                mockBusesLoading={mockBusesLoading}
                previewBus={previewBus}
                setBusFilter={setBusFilter}
                setConfirmDeleteId={setConfirmDeleteId}
                setPreviewBus={setPreviewBus}
              />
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
