import React, { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "../../lib/loadGoogleMaps";
import { getHexagonPolygonCoordinates } from "../../lib/h3Transit";
import "./BusMap.css";

const DARK_MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#07090e" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#07090e" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#94a3b8" }] },
  {
    featureType: "administrative.locality",
    elementType: "labels.text.fill",
    stylers: [{ color: "#cbd5e1" }],
  },
  {
    featureType: "poi",
    elementType: "labels.text.fill",
    stylers: [{ color: "#475569" }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: "#0f172a" }],
  },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#1e293b" }],
  },
  {
    featureType: "road",
    elementType: "geometry.stroke",
    stylers: [{ color: "#07090e" }],
  },
  {
    featureType: "road",
    elementType: "labels.text.fill",
    stylers: [{ color: "#64748b" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry",
    stylers: [{ color: "#334155" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.stroke",
    stylers: [{ color: "#0f172a" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#020617" }],
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: [{ color: "#334155" }],
  },
];

function createBusIconDataUrl(heading, color, isClosest) {
  const stroke = isClosest ? "#10b981" : "#ffffff";
  const shadow = isClosest ? "rgba(16, 185, 129, 0.8)" : "rgba(0, 0, 0, 0.5)";
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36">
      <g transform="rotate(${heading} 18 18)">
        <circle cx="18" cy="18" r="15" fill="${color}" stroke="${stroke}" stroke-width="2.5" />
        <g transform="translate(9, 9) scale(0.75)" stroke="#ffffff" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-1.1 0-2 .9-2 2v7c0 1.1.9 2 2 2h10"/>
          <circle cx="7" cy="17" r="2"/>
          <circle cx="17" cy="17" r="2"/>
        </g>
      </g>
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function createUserIconDataUrl() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="10" fill="rgba(59, 130, 246, 0.3)" />
      <circle cx="12" cy="12" r="6" fill="#3b82f6" stroke="#ffffff" stroke-width="2" />
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function createDestinationIconDataUrl() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9" fill="#ec4899" stroke="#ffffff" stroke-width="2" />
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function createPickupPinDataUrl() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="34" height="42" viewBox="0 0 34 42">
      <defs>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="2" flood-color="rgba(0,0,0,0.5)"/>
        </filter>
      </defs>
      <path d="M17 0 C7.6 0 0 7.6 0 17 C0 27 17 42 17 42 C17 42 34 27 34 17 C34 7.6 26.4 0 17 0 Z" fill="#10b981" filter="url(#shadow)"/>
      <circle cx="17" cy="16" r="7" fill="#ffffff"/>
      <circle cx="17" cy="16" r="3.5" fill="#10b981"/>
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function createDropoffPinDataUrl() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="34" height="42" viewBox="0 0 34 42">
      <defs>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="2" flood-color="rgba(0,0,0,0.5)"/>
        </filter>
      </defs>
      <path d="M17 0 C7.6 0 0 7.6 0 17 C0 27 17 42 17 42 C17 42 34 27 34 17 C34 7.6 26.4 0 17 0 Z" fill="#ef4444" filter="url(#shadow)"/>
      <circle cx="17" cy="16" r="7" fill="#ffffff"/>
      <circle cx="17" cy="16" r="3.5" fill="#ef4444"/>
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function createStopIconDataUrl(type, label = "") {
  const isOrigin = type === "origin";
  const bg = isOrigin ? "#10b981" : "#ef4444";
  const text = label || (isOrigin ? "A" : "B");

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
      <circle cx="14" cy="14" r="12" fill="${bg}" stroke="#ffffff" stroke-width="2.5" />
      <text x="14" y="18" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="800" fill="#ffffff" text-anchor="middle">${text}</text>
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

export default function BusMap({
  buses = [],
  selectedRoute,
  userLocation,
  destination,
  onMapClick,
  closestBusId,
  h3Hexagons = [],
  showH3Hexagons = false,
  h3HexagonColor = "#facc15", // Vibrant yellow
  h3Layers = null, // Optional { dist0: [], dist1: [], dist2: [] }
  pickupLocation = null,
  dropoffLocation = null,
  pinPickerMode = null, // 'pickup' | 'dropoff' | null
  onPickupPinned = null,
  onDropoffPinned = null,
  directJourney = null,
  devMode = false,
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const polylineRef = useRef(null);
  const debugConnectionRef = useRef(null);
  const debugPassengerMarkerRef = useRef(null);
  const debugRoutePointMarkerRef = useRef(null);
  const stopMarkersRef = useRef([]);
  const hexagonPolygonsRef = useRef([]);
  const userMarkerRef = useRef(null);
  const destMarkerRef = useRef(null);
  const pickupMarkerRef = useRef(null);
  const dropoffMarkerRef = useRef(null);
  const busMarkersRef = useRef(new Map());
  const infoWindowRef = useRef(null);

  // Direct journey walking connectors & dev inspector overlays
  const pickupWalkLineRef = useRef(null);
  const dropoffWalkLineRef = useRef(null);
  const devBoardMarkerRef = useRef(null);
  const devAlightMarkerRef = useRef(null);
  const devBoardHexPolygonRef = useRef(null);
  const devAlightHexPolygonRef = useRef(null);

  const onPickupPinnedRef = useRef(onPickupPinned);
  onPickupPinnedRef.current = onPickupPinned;
  const onDropoffPinnedRef = useRef(onDropoffPinned);
  onDropoffPinnedRef.current = onDropoffPinned;

  const [mapLoaded, setMapLoaded] = useState(false);

  // 1. Initialize Google Map (Centered on Colombo / Western Province transit network)
  useEffect(() => {
    let isMounted = true;

    loadGoogleMaps()
      .then(async (googleMaps) => {
        if (!isMounted || !mapContainerRef.current || mapInstanceRef.current) {
          return;
        }

        const { Map, InfoWindow } = await googleMaps.importLibrary("maps");

        const map = new Map(mapContainerRef.current, {
          center: { lat: 6.9000, lng: 79.9100 },
          zoom: 12,
          styles: DARK_MAP_STYLE,
          disableDefaultUI: true,
          zoomControl: false,
          gestureHandling: "greedy",
        });

        infoWindowRef.current = new InfoWindow();

        mapInstanceRef.current = map;
        setMapLoaded(true);
      })
      .catch((err) => {
        console.error("Failed to load Google Maps:", err);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Update map click listener if onMapClick or pinPickerMode changes
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const clickListener = mapInstanceRef.current.addListener("click", (e) => {
      const coords = { lat: e.latLng.lat(), lng: e.latLng.lng() };

      if (pinPickerMode === "pickup" && onPickupPinnedRef.current) {
        onPickupPinnedRef.current(coords);
        return;
      }

      if (pinPickerMode === "dropoff" && onDropoffPinnedRef.current) {
        onDropoffPinnedRef.current(coords);
        return;
      }

      if (onMapClick) {
        onMapClick(coords);
      }
    });

    return () => {
      if (window.google && window.google.maps) {
        window.google.maps.event.removeListener(clickListener);
      }
    };
  }, [onMapClick, pinPickerMode]);

  // 2. Render Polyline & Bounds for Selected Route
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current || !window.google) return;
    const map = mapInstanceRef.current;
    const googleMaps = window.google.maps;

    // Clear existing polyline
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }

    // Clear existing stop markers
    stopMarkersRef.current.forEach((m) => m.setMap(null));
    stopMarkersRef.current = [];

    if (selectedRoute && selectedRoute.path && selectedRoute.path.length > 0) {
      const pathCoords = selectedRoute.path
        .map((p) => ({
          lat:
            typeof p.lat === "function" ? p.lat() : Number(p.latitude ?? p.lat),

          lng:
            typeof p.lng === "function"
              ? p.lng()
              : Number(p.longitude ?? p.lng),
        }))
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));

      const polyline = new googleMaps.Polyline({
        path: pathCoords,
        geodesic: true,
        strokeColor: selectedRoute.color || "#3b82f6",
        strokeOpacity: 0.85,
        strokeWeight: 5,
        map: map,
      });

      polylineRef.current = polyline;

      // Render Stop Markers (Only Origin and Destination - skip intermediate waypoints)
      const validMarkers =
        selectedRoute.stopMarkers && selectedRoute.stopMarkers.length > 0
          ? selectedRoute.stopMarkers.filter(
              (stop) => stop.type === "origin" || stop.type === "destination"
            )
          : pathCoords.length >= 2
          ? [
              {
                lat: pathCoords[0].lat,
                lng: pathCoords[0].lng,
                name: "Origin",
                type: "origin",
              },
              {
                lat: pathCoords[pathCoords.length - 1].lat,
                lng: pathCoords[pathCoords.length - 1].lng,
                name: "Destination",
                type: "destination",
              },
            ]
          : [];

      validMarkers.forEach((stop) => {
        const label = stop.type === "origin" ? "A" : "B";

        const marker = new googleMaps.Marker({
          position: { lat: stop.lat, lng: stop.lng },
          map: map,
          title: stop.name,
          icon: {
            url: createStopIconDataUrl(stop.type, label),
            scaledSize: new googleMaps.Size(28, 28),
            anchor: new googleMaps.Point(14, 14),
          },
        });

        marker.addListener("click", () => {
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(`
              <div style="color: #0f172a; padding: 6px 10px; font-family: sans-serif; font-size: 0.85rem;">
                <div style="font-weight: 700;">${stop.name}</div>
                <div style="font-size: 0.75rem; color: #64748b; text-transform: capitalize; margin-top: 2px;">${
                  stop.type === "origin"
                    ? "Starting Location"
                    : "Destination Location"
                }</div>
              </div>
            `);
            infoWindowRef.current.open(map, marker);
          }
        });

        stopMarkersRef.current.push(marker);
      });

      // Fit bounds to display full route clearly to the right of route panel
      const bounds = new googleMaps.LatLngBounds();
      pathCoords.forEach((coord) => bounds.extend(coord));
      if (selectedRoute.stopMarkers) {
        selectedRoute.stopMarkers.forEach((stop) =>
          bounds.extend({ lat: stop.lat, lng: stop.lng })
        );
      }
      map.fitBounds(bounds, { top: 80, bottom: 80, left: 390, right: 80 });
    }
  }, [selectedRoute, mapLoaded]);

  // 2.5 Render Multi-Level H3 Hexagons Overlay (dist 0, dist 1, dist 2)
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current || !window.google) return;
    const map = mapInstanceRef.current;
    const googleMaps = window.google.maps;

    // Clear previous hexagon polygons
    hexagonPolygonsRef.current.forEach((poly) => poly.setMap(null));
    hexagonPolygonsRef.current = [];

    if (!showH3Hexagons) {
      return;
    }

    const renderPolygon = (cellId, strokeColor, fillColor, strokeOpacity, fillOpacity, levelLabel) => {
      const coords = getHexagonPolygonCoordinates(cellId);
      if (!coords || coords.length === 0) return;

      const polygon = new googleMaps.Polygon({
        paths: coords,
        strokeColor,
        strokeOpacity,
        strokeWeight: 1.2,
        fillColor,
        fillOpacity,
        map: map,
        clickable: true,
      });

      polygon.addListener("click", (e) => {
        if (infoWindowRef.current) {
          infoWindowRef.current.setContent(`
            <div style="color: #0f172a; padding: 6px 10px; font-family: sans-serif; font-size: 0.85rem;">
              <div style="font-weight: 700; color: ${strokeColor};">⬡ ${levelLabel}</div>
              <div style="font-family: monospace; font-size: 0.78rem; color: #334155; margin-top: 3px;">${cellId}</div>
            </div>
          `);
          infoWindowRef.current.setPosition(e.latLng);
          infoWindowRef.current.open(map);
        }
      });

      hexagonPolygonsRef.current.push(polygon);
    };

    if (h3Layers) {
      // 1. Distance 2 (Outer ring: pink / purple)
      (h3Layers.dist2 || []).forEach((cellId) => {
        renderPolygon(cellId, "#ec4899", "#ec4899", 0.6, 0.1, "H3 Distance = 2 (~600m Walk)");
      });

      // 2. Distance 1 (Middle ring: amber / orange)
      (h3Layers.dist1 || []).forEach((cellId) => {
        renderPolygon(cellId, "#f59e0b", "#f59e0b", 0.75, 0.16, "H3 Distance = 1 (~300m Walk)");
      });

      // 3. Distance 0 (Direct route cells: vibrant yellow)
      (h3Layers.dist0 || []).forEach((cellId) => {
        renderPolygon(cellId, "#facc15", "#facc15", 0.95, 0.28, "H3 Distance = 0 (Bus Route)");
      });
    } else if (h3Hexagons && h3Hexagons.length > 0) {
      // Fallback single-level array
      h3Hexagons.forEach((cellId) => {
        renderPolygon(cellId, h3HexagonColor || "#facc15", h3HexagonColor || "#facc15", 0.9, 0.22, "H3 Hexagon Cell");
      });
    }
  }, [h3Hexagons, h3Layers, showH3Hexagons, h3HexagonColor, mapLoaded]);

  // Debug: show passenger location -> nearest point on bus route
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current || !window.google) {
      return;
    }

    const map = mapInstanceRef.current;
    const googleMaps = window.google.maps;

    // Clear previous debug line
    if (debugConnectionRef.current) {
      debugConnectionRef.current.setMap(null);
      debugConnectionRef.current = null;
    }

    // Clear previous passenger debug marker
    if (debugPassengerMarkerRef.current) {
      debugPassengerMarkerRef.current.setMap(null);
      debugPassengerMarkerRef.current = null;
    }

    // Clear previous route-point debug marker
    if (debugRoutePointMarkerRef.current) {
      debugRoutePointMarkerRef.current.setMap(null);
      debugRoutePointMarkerRef.current = null;
    }

    const debugConnection = selectedRoute?.debugConnection;

    if (
      !debugConnection ||
      !debugConnection.passenger ||
      !debugConnection.nearestRoutePoint
    ) {
      return;
    }

    const passengerPosition = {
      lat: Number(debugConnection.passenger.latitude),
      lng: Number(debugConnection.passenger.longitude),
    };

    const nearestRoutePosition = {
      lat: Number(debugConnection.nearestRoutePoint.latitude),
      lng: Number(debugConnection.nearestRoutePoint.longitude),
    };

    if (
      !Number.isFinite(passengerPosition.lat) ||
      !Number.isFinite(passengerPosition.lng) ||
      !Number.isFinite(nearestRoutePosition.lat) ||
      !Number.isFinite(nearestRoutePosition.lng)
    ) {
      return;
    }

    // Passenger marker
    debugPassengerMarkerRef.current = new googleMaps.Marker({
      position: passengerPosition,
      map,
      title: "Passenger location",
      icon: {
        path: googleMaps.SymbolPath.CIRCLE,
        scale: 7,
        fillColor: "#3b82f6",
        fillOpacity: 1,
        strokeColor: "#ffffff",
        strokeWeight: 2,
      },
    });

    // Nearest route point marker
    debugRoutePointMarkerRef.current = new googleMaps.Marker({
      position: nearestRoutePosition,
      map,
      title: "Nearest point on bus route",
      icon: {
        path: googleMaps.SymbolPath.CIRCLE,
        scale: 6,
        fillColor: "#f59e0b",
        fillOpacity: 1,
        strokeColor: "#ffffff",
        strokeWeight: 2,
      },
    });

    // Connection line
    debugConnectionRef.current = new googleMaps.Polyline({
      path: [passengerPosition, nearestRoutePosition],
      geodesic: true,
      strokeColor: "#f59e0b",
      strokeOpacity: 0.9,
      strokeWeight: 3,
      map,
    });
  }, [selectedRoute, mapLoaded]);

  // 2.8 Render Direct Journey Walking Connectors & Dev Inspector Overlays
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current || !window.google) return;
    const map = mapInstanceRef.current;
    const googleMaps = window.google.maps;

    // Clear previous walking connectors
    if (pickupWalkLineRef.current) {
      pickupWalkLineRef.current.setMap(null);
      pickupWalkLineRef.current = null;
    }
    if (dropoffWalkLineRef.current) {
      dropoffWalkLineRef.current.setMap(null);
      dropoffWalkLineRef.current = null;
    }

    // Clear previous dev markers & highlighted hexes
    if (devBoardMarkerRef.current) {
      devBoardMarkerRef.current.setMap(null);
      devBoardMarkerRef.current = null;
    }
    if (devAlightMarkerRef.current) {
      devAlightMarkerRef.current.setMap(null);
      devAlightMarkerRef.current = null;
    }
    if (devBoardHexPolygonRef.current) {
      devBoardHexPolygonRef.current.setMap(null);
      devBoardHexPolygonRef.current = null;
    }
    if (devAlightHexPolygonRef.current) {
      devAlightHexPolygonRef.current.setMap(null);
      devAlightHexPolygonRef.current = null;
    }

    if (!directJourney) return;

    // --- Walking Connector 1: Pickup Pin -> Snapped Boarding Point A ---
    const pickupPos =
      pickupLocation && Number.isFinite(Number(pickupLocation.latitude))
        ? { lat: Number(pickupLocation.latitude), lng: Number(pickupLocation.longitude) }
        : null;

    const boardPos =
      directJourney.boardStopLat && Number.isFinite(Number(directJourney.boardStopLat))
        ? { lat: Number(directJourney.boardStopLat), lng: Number(directJourney.boardStopLng) }
        : null;

    if (pickupPos && boardPos) {
      const lineSymbol = {
        path: "M 0,-1 0,1",
        strokeOpacity: 1,
        scale: 3,
      };

      pickupWalkLineRef.current = new googleMaps.Polyline({
        path: [pickupPos, boardPos],
        geodesic: true,
        strokeColor: devMode ? "#06b6d4" : "#10b981",
        strokeOpacity: 0,
        strokeWeight: devMode ? 3.5 : 2.5,
        icons: [{ icon: lineSymbol, offset: "0", repeat: "10px" }],
        map,
      });
    }

    // --- Walking Connector 2: Snapped Alighting Point B -> Drop-off Pin ---
    const dropoffPos =
      dropoffLocation && Number.isFinite(Number(dropoffLocation.latitude))
        ? { lat: Number(dropoffLocation.latitude), lng: Number(dropoffLocation.longitude) }
        : null;

    const alightPos =
      directJourney.alightStopLat && Number.isFinite(Number(directJourney.alightStopLat))
        ? { lat: Number(directJourney.alightStopLat), lng: Number(directJourney.alightStopLng) }
        : null;

    if (alightPos && dropoffPos) {
      const lineSymbol = {
        path: "M 0,-1 0,1",
        strokeOpacity: 1,
        scale: 3,
      };

      dropoffWalkLineRef.current = new googleMaps.Polyline({
        path: [alightPos, dropoffPos],
        geodesic: true,
        strokeColor: devMode ? "#a855f7" : "#ef4444",
        strokeOpacity: 0,
        strokeWeight: devMode ? 3.5 : 2.5,
        icons: [{ icon: lineSymbol, offset: "0", repeat: "10px" }],
        map,
      });
    }

    // --- Dev Mode Inspector: Highlight Snapped Vertices & H3 Matching Hexagons ---
    if (devMode) {
      // 1. Boarding Snapped Road Vertex Marker
      if (boardPos) {
        devBoardMarkerRef.current = new googleMaps.Marker({
          position: boardPos,
          map,
          title: `[DEV] Boarding Road Vertex #${directJourney.boardPolylineIndex ?? "?"}`,
          label: {
            text: `#${directJourney.boardPolylineIndex ?? ""}`,
            color: "#ffffff",
            fontSize: "10px",
            fontWeight: "bold",
          },
          icon: {
            path: googleMaps.SymbolPath.CIRCLE,
            scale: 13,
            fillColor: "#06b6d4",
            fillOpacity: 0.95,
            strokeColor: "#ffffff",
            strokeWeight: 2,
          },
          zIndex: 9999,
        });

        devBoardMarkerRef.current.addListener("click", () => {
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(`
              <div style="color: #0f172a; padding: 6px 10px; font-family: sans-serif; font-size: 0.82rem;">
                <div style="font-weight: 700; color: #0891b2;">🛠️ Snapped Boarding Point</div>
                <div>Polyline Vertex: <strong>#${directJourney.boardPolylineIndex ?? "?"}</strong> of ${directJourney.totalPolylinePoints ?? "?"}</div>
                <div>Walk to Asphalt: <strong>${directJourney.pickupWalkMeters}m</strong></div>
                <div style="font-size: 0.72rem; color: #64748b; margin-top: 3px;">H3: ${directJourney.pickupHex || "N/A"} (Lvl ${directJourney.pickupDistanceLevel ?? "?"})</div>
              </div>
            `);
            infoWindowRef.current.open(map, devBoardMarkerRef.current);
          }
        });
      }

      // 2. Alighting Snapped Road Vertex Marker
      if (alightPos) {
        devAlightMarkerRef.current = new googleMaps.Marker({
          position: alightPos,
          map,
          title: `[DEV] Alighting Road Vertex #${directJourney.alightPolylineIndex ?? "?"}`,
          label: {
            text: `#${directJourney.alightPolylineIndex ?? ""}`,
            color: "#ffffff",
            fontSize: "10px",
            fontWeight: "bold",
          },
          icon: {
            path: googleMaps.SymbolPath.CIRCLE,
            scale: 13,
            fillColor: "#a855f7",
            fillOpacity: 0.95,
            strokeColor: "#ffffff",
            strokeWeight: 2,
          },
          zIndex: 9999,
        });

        devAlightMarkerRef.current.addListener("click", () => {
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(`
              <div style="color: #0f172a; padding: 6px 10px; font-family: sans-serif; font-size: 0.82rem;">
                <div style="font-weight: 700; color: #7c3aed;">🛠️ Snapped Alighting Point</div>
                <div>Polyline Vertex: <strong>#${directJourney.alightPolylineIndex ?? "?"}</strong> of ${directJourney.totalPolylinePoints ?? "?"}</div>
                <div>Walk to Dest: <strong>${directJourney.dropoffWalkMeters}m</strong></div>
                <div style="font-size: 0.72rem; color: #64748b; margin-top: 3px;">H3: ${directJourney.dropoffHex || "N/A"} (Lvl ${directJourney.dropoffDistanceLevel ?? "?"})</div>
              </div>
            `);
            infoWindowRef.current.open(map, devAlightMarkerRef.current);
          }
        });
      }

      // 3. Highlight Boarding H3 Cell
      if (directJourney.pickupHex) {
        const boardCoords = getHexagonPolygonCoordinates(directJourney.pickupHex);
        if (boardCoords && boardCoords.length > 0) {
          devBoardHexPolygonRef.current = new googleMaps.Polygon({
            paths: boardCoords,
            strokeColor: "#06b6d4",
            strokeOpacity: 0.95,
            strokeWeight: 2.5,
            fillColor: "#06b6d4",
            fillOpacity: 0.25,
            map,
            zIndex: 900,
          });
        }
      }

      // 4. Highlight Alighting H3 Cell
      if (directJourney.dropoffHex) {
        const alightCoords = getHexagonPolygonCoordinates(directJourney.dropoffHex);
        if (alightCoords && alightCoords.length > 0) {
          devAlightHexPolygonRef.current = new googleMaps.Polygon({
            paths: alightCoords,
            strokeColor: "#a855f7",
            strokeOpacity: 0.95,
            strokeWeight: 2.5,
            fillColor: "#a855f7",
            fillOpacity: 0.25,
            map,
            zIndex: 900,
          });
        }
      }
    }
  }, [directJourney, pickupLocation, dropoffLocation, devMode, mapLoaded]);

  // 3. Render User Location Marker & FlyTo
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current || !window.google) return;
    const map = mapInstanceRef.current;
    const googleMaps = window.google.maps;

    if (userLocation) {
      const position = { lat: userLocation.lat, lng: userLocation.lng };

      if (!userMarkerRef.current) {
        userMarkerRef.current = new googleMaps.Marker({
          position,
          map,
          title: "Your Location",
          icon: {
            url: createUserIconDataUrl(),
            scaledSize: new googleMaps.Size(24, 24),
            anchor: new googleMaps.Point(12, 12),
          },
        });
      } else {
        userMarkerRef.current.setPosition(position);
        userMarkerRef.current.setMap(map);
      }

      map.panTo(position);
      if (map.getZoom() < 12) {
        map.setZoom(14);
      }
    } else if (userMarkerRef.current) {
      userMarkerRef.current.setMap(null);
    }
  }, [userLocation, mapLoaded]);

  // 4. Render Destination Marker
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current || !window.google) return;
    const map = mapInstanceRef.current;
    const googleMaps = window.google.maps;

    if (destination) {
      const position = { lat: destination.lat, lng: destination.lng };

      if (!destMarkerRef.current) {
        destMarkerRef.current = new googleMaps.Marker({
          position,
          map,
          title: "Destination",
          icon: {
            url: createDestinationIconDataUrl(),
            scaledSize: new googleMaps.Size(24, 24),
            anchor: new googleMaps.Point(12, 12),
          },
        });
      } else {
        destMarkerRef.current.setPosition(position);
        destMarkerRef.current.setMap(map);
      }
    } else if (destMarkerRef.current) {
      destMarkerRef.current.setMap(null);
    }
  }, [destination, mapLoaded]);

  // 4.5 Render Draggable Pickup & Dropoff Pins
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current || !window.google) return;
    const map = mapInstanceRef.current;
    const googleMaps = window.google.maps;

    // --- Pickup Pin (Green) ---
    if (pickupLocation && Number.isFinite(Number(pickupLocation.latitude)) && Number.isFinite(Number(pickupLocation.longitude))) {
      const pos = { lat: Number(pickupLocation.latitude), lng: Number(pickupLocation.longitude) };
      if (!pickupMarkerRef.current) {
        pickupMarkerRef.current = new googleMaps.Marker({
          position: pos,
          map,
          title: pickupLocation.placeName || "Pickup Location",
          draggable: true,
          icon: {
            url: createPickupPinDataUrl(),
            scaledSize: new googleMaps.Size(32, 40),
            anchor: new googleMaps.Point(16, 40),
          },
        });

        pickupMarkerRef.current.addListener("dragend", (e) => {
          if (onPickupPinnedRef.current) {
            onPickupPinnedRef.current({ lat: e.latLng.lat(), lng: e.latLng.lng() });
          }
        });
      } else {
        pickupMarkerRef.current.setPosition(pos);
        pickupMarkerRef.current.setMap(map);
      }
    } else if (pickupMarkerRef.current) {
      pickupMarkerRef.current.setMap(null);
    }

    // --- Dropoff Pin (Red) ---
    if (dropoffLocation && Number.isFinite(Number(dropoffLocation.latitude)) && Number.isFinite(Number(dropoffLocation.longitude))) {
      const pos = { lat: Number(dropoffLocation.latitude), lng: Number(dropoffLocation.longitude) };
      if (!dropoffMarkerRef.current) {
        dropoffMarkerRef.current = new googleMaps.Marker({
          position: pos,
          map,
          title: dropoffLocation.placeName || "Drop-off Location",
          draggable: true,
          icon: {
            url: createDropoffPinDataUrl(),
            scaledSize: new googleMaps.Size(32, 40),
            anchor: new googleMaps.Point(16, 40),
          },
        });

        dropoffMarkerRef.current.addListener("dragend", (e) => {
          if (onDropoffPinnedRef.current) {
            onDropoffPinnedRef.current({ lat: e.latLng.lat(), lng: e.latLng.lng() });
          }
        });
      } else {
        dropoffMarkerRef.current.setPosition(pos);
        dropoffMarkerRef.current.setMap(map);
      }
    } else if (dropoffMarkerRef.current) {
      dropoffMarkerRef.current.setMap(null);
    }
  }, [pickupLocation, dropoffLocation, onPickupPinned, onDropoffPinned, mapLoaded]);

  // 5. Render Active Bus Markers
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current || !window.google) return;
    const map = mapInstanceRef.current;
    const googleMaps = window.google.maps;
    const currentBusIds = new Set(buses.map((b) => b.id));

    // Remove old bus markers
    busMarkersRef.current.forEach((marker, id) => {
      if (!currentBusIds.has(id)) {
        marker.setMap(null);
        busMarkersRef.current.delete(id);
      }
    });

    // Add / Update bus markers
    buses.forEach((bus) => {
      const position = {
        lat: Number(bus.latitude),
        lng: Number(bus.longitude),
      };
      const isClosest = bus.id === closestBusId;
      const routeColor =
        selectedRoute && selectedRoute.id === bus.id
          ? selectedRoute.color
          : "#64748b";

      const iconUrl = createBusIconDataUrl(
        bus.heading || 0,
        routeColor,
        isClosest
      );

      const iconObject = {
        url: iconUrl,
        scaledSize: new googleMaps.Size(36, 36),
        anchor: new googleMaps.Point(18, 18),
      };

      let marker = busMarkersRef.current.get(bus.id);

      if (!marker) {
        marker = new googleMaps.Marker({
          position,
          map,
          title: `Bus ${bus.plateNumber || bus.id}`,
          icon: iconObject,
        });

        marker.addListener("click", () => {
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(`
              <div style="color: #0f172a; padding: 4px; font-family: sans-serif; font-size: 0.85rem;">
                <div style="font-weight: 700; margin-bottom: 4px;">Bus ${
                  bus.plateNumber || bus.id
                }</div>
                <div>Speed: ${Math.round(bus.speed || 0)} km/h</div>
                <div>Status: <span style="color: ${
                  bus.status === "ON_TIME" || bus.status === "DRIVING"
                    ? "#10b981"
                    : "#f59e0b"
                }; font-weight: 600;">${bus.status || "Active"}</span></div>
              </div>
            `);
            infoWindowRef.current.open(map, marker);
          }
        });

        busMarkersRef.current.set(bus.id, marker);
      } else {
        marker.setPosition(position);
        marker.setIcon(iconObject);
      }
    });
  }, [buses, selectedRoute, closestBusId, mapLoaded]);

  return (
    <div className={`map-viewport ${pinPickerMode ? "pin-picking" : ""}`}>
      <div ref={mapContainerRef} className="map-container" />

      {pinPickerMode && (
        <div className="map-pin-picker-hint">
          <span style={{ fontSize: "1.1rem" }}>📍</span>
          <span>
            Click anywhere on the map to set{" "}
            <strong style={{ color: pinPickerMode === "pickup" ? "#10b981" : "#ef4444" }}>
              {pinPickerMode === "pickup" ? "Pickup Location" : "Drop-off Location"}
            </strong>
          </span>
        </div>
      )}

      {!mapLoaded && (
        <div className="map-loading-overlay">Loading Google Maps...</div>
      )}
    </div>
  );
}
