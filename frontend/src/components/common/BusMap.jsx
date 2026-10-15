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

function createStopIconDataUrl(type, label) {
  let bgColor = "#3b82f6";
  if (type === "destination") bgColor = "#ec4899";
  if (type === "waypoint") bgColor = "#8b5cf6";

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
      <circle cx="14" cy="14" r="12" fill="${bgColor}" stroke="#ffffff" stroke-width="2" />
      <text x="14" y="18" font-size="10" font-weight="bold" fill="#ffffff" text-anchor="middle" font-family="sans-serif">${label}</text>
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
  const busMarkersRef = useRef(new Map());
  const infoWindowRef = useRef(null);

  const [mapLoaded, setMapLoaded] = useState(false);

  // 1. Initialize Google Map
  useEffect(() => {
    let isMounted = true;

    loadGoogleMaps()
      .then(async (googleMaps) => {
        if (!isMounted || !mapContainerRef.current || mapInstanceRef.current) {
          return;
        }

        const { Map, InfoWindow } = await googleMaps.importLibrary("maps");

        const map = new Map(mapContainerRef.current, {
          center: { lat: 7.8731, lng: 80.7718 },
          zoom: 7,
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

  // Update map click listener if onMapClick changes
  useEffect(() => {
    if (!mapInstanceRef.current || !onMapClick) return;
    const clickListener = mapInstanceRef.current.addListener("click", (e) => {
      onMapClick({ lat: e.latLng.lat(), lng: e.latLng.lng() });
    });
    return () => {
      if (window.google && window.google.maps) {
        window.google.maps.event.removeListener(clickListener);
      }
    };
  }, [onMapClick]);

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

      // Fit bounds
      const bounds = new googleMaps.LatLngBounds();
      pathCoords.forEach((coord) => bounds.extend(coord));
      if (selectedRoute.stopMarkers) {
        selectedRoute.stopMarkers.forEach((stop) =>
          bounds.extend({ lat: stop.lat, lng: stop.lng })
        );
      }
      //map.fitBounds(bounds, { top: 60, bottom: 60, left: 60, right: 60 });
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
    <div className="map-viewport">
      <div ref={mapContainerRef} className="map-container" />
      {!mapLoaded && (
        <div className="map-loading-overlay">Loading Google Maps...</div>
      )}
    </div>
  );
}
