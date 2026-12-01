import React, { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { loadGoogleMaps } from "../../lib/loadGoogleMaps";
import { latLngToCell } from "h3-js";
import { getHexagonPolygonCoordinates } from "../../lib/h3Transit";
import { COLORS as C, infoWindowHtml } from "../../lib/theme";
import "./BusMap.css";

const LIGHT_MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#F5F0E7" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#FFFFFF" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#5A5C70" }] },
  { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#2B2D42" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "poi.park", stylers: [{ visibility: "on" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#E9E6D6" }] },
  { featureType: "poi.park", elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "transit.station.bus", stylers: [{ visibility: "on" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#FFFFFF" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#E6DED0" }] },
  { featureType: "road", elementType: "labels.text.fill", stylers: [{ color: "#7A7C8E" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#FBE7CC" }] },
  { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#F1D3A8" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#D9E2E6" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#7A7C8E" }] },
];

function createBusIconDataUrl(heading, color, isClosest) {
  const stroke = isClosest ? C.ink : "#ffffff";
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
      <circle cx="12" cy="12" r="10" fill="rgba(43, 45, 66, 0.16)" />
      <circle cx="12" cy="12" r="6" fill="${C.ink}" stroke="#FFFFFF" stroke-width="2" />
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function createDestinationIconDataUrl() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="8" fill="${C.accentStrong}" stroke="#ffffff" stroke-width="2.5" />
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function createPickupPinDataUrl() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="34" height="42" viewBox="0 0 34 42">
      <defs>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="2" flood-color="rgba(43,45,66,0.35)"/>
        </filter>
      </defs>
      <path d="M17 0 C7.6 0 0 7.6 0 17 C0 27 17 42 17 42 C17 42 34 27 34 17 C34 7.6 26.4 0 17 0 Z" fill="${C.ink}" filter="url(#shadow)"/>
      <circle cx="17" cy="16" r="7" fill="#ffffff"/>
      <circle cx="17" cy="16" r="3.5" fill="${C.ink}"/>
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function createDropoffPinDataUrl() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="34" height="42" viewBox="0 0 34 42">
      <defs>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="2" flood-color="rgba(43,45,66,0.35)"/>
        </filter>
      </defs>
      <path d="M17 0 C7.6 0 0 7.6 0 17 C0 27 17 42 17 42 C17 42 34 27 34 17 C34 7.6 26.4 0 17 0 Z" fill="${C.accentStrong}" filter="url(#shadow)"/>
      <circle cx="17" cy="16" r="7" fill="#ffffff"/>
      <circle cx="17" cy="16" r="3.5" fill="${C.accentStrong}"/>
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function createWaypointPinDataUrl(number) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="30" height="38" viewBox="0 0 30 38">
      <defs>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="rgba(43,45,66,0.35)"/>
        </filter>
      </defs>
      <path d="M15 0 C6.7 0 0 6.7 0 15 C0 24 15 38 15 38 C15 38 30 24 30 15 C30 6.7 23.3 0 15 0 Z" fill="${C.inkSecondary}" filter="url(#shadow)"/>
      <circle cx="15" cy="14" r="8.5" fill="#ffffff"/>
      <text x="15" y="18" font-family="system-ui, sans-serif" font-size="10" font-weight="600" fill="${C.ink}" text-anchor="middle">${number}</text>
    </svg>
  `;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

function createStopIconDataUrl(type, label = "") {
  const isOrigin = type === "origin";
  const isTransfer = type === "transfer";
  const bg = isOrigin ? C.ink : isTransfer ? "#ffffff" : C.accentStrong;
  const fg = isTransfer ? C.ink : "#ffffff";
  const ring = isTransfer ? C.ink : "#ffffff";
  const text = label || (isOrigin ? "A" : isTransfer ? "T" : "B");

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
      <circle cx="14" cy="14" r="12" fill="${bg}" stroke="${ring}" stroke-width="2.5" />
      <text x="14" y="18" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="600" fill="${fg}" text-anchor="middle">${text}</text>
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
  h3HexagonColor = C.accent,
  h3Layers = null, // Optional { dist0: [], dist1: [], dist2: [] }
  pickupLocation = null,
  dropoffLocation = null,
  waypointMarkers = [],
  pinPickerMode = null, // 'pickup' | 'stop' | 'dropoff' | 'origin' | 'destination' | 'waypoint' | null
  onPickupPinned = null,
  onDropoffPinned = null,
  onWaypointPinned = null,
  directJourney = null,
  devMode = false,
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const polylineRef = useRef(null);
  const segmentPolylinesRef = useRef([]);
  const debugConnectionRef = useRef(null);
  const debugPassengerMarkerRef = useRef(null);
  const debugRoutePointMarkerRef = useRef(null);
  const stopMarkersRef = useRef([]);
  const waypointMarkersRef = useRef([]);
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
  const onWaypointPinnedRef = useRef(onWaypointPinned);
  onWaypointPinnedRef.current = onWaypointPinned;

  const lastFittedRouteKeyRef = useRef(null);
  const hasInitialUserCenteredRef = useRef(false);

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
          styles: LIGHT_MAP_STYLE,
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

      // "stop" is the passenger's get-on point in Find a bus; it uses the pickup pin.
      if (
        (pinPickerMode === "pickup" || pinPickerMode === "origin" || pinPickerMode === "stop") &&
        onPickupPinnedRef.current
      ) {
        onPickupPinnedRef.current(coords);
        return;
      }

      if ((pinPickerMode === "dropoff" || pinPickerMode === "destination") && onDropoffPinnedRef.current) {
        onDropoffPinnedRef.current(coords);
        return;
      }

      if (pinPickerMode === "waypoint" && onWaypointPinnedRef.current) {
        onWaypointPinnedRef.current(coords);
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

    // Clear existing polylines
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
    if (segmentPolylinesRef.current) {
      segmentPolylinesRef.current.forEach((p) => p.setMap(null));
      segmentPolylinesRef.current = [];
    }

    // Clear existing stop markers
    stopMarkersRef.current.forEach((m) => m.setMap(null));
    stopMarkersRef.current = [];

    if (selectedRoute) {
      const bounds = new googleMaps.LatLngBounds();

      // Check if multi-segment journey is provided
      if (selectedRoute.segments && selectedRoute.segments.length > 0) {
        selectedRoute.segments.forEach((seg) => {
          if (!seg.path || seg.path.length === 0) return;

          const coords = seg.path
            .map((p) => ({
              lat: typeof p.lat === "function" ? p.lat() : Number(p.latitude ?? p.lat),
              lng: typeof p.lng === "function" ? p.lng() : Number(p.longitude ?? p.lng),
            }))
            .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));

          if (coords.length < 2) return;
          coords.forEach((c) => bounds.extend(c));

          let polyline;
          if (seg.isTransferWalk) {
            // Dashed amber walking connection between buses
            const lineSymbol = {
              path: "M 0,-1 0,1",
              strokeOpacity: 1,
              scale: 3,
            };
            polyline = new googleMaps.Polyline({
              path: coords,
              geodesic: true,
              strokeColor: C.inkSecondary,
              strokeOpacity: 0,
              strokeWeight: 3.5,
              icons: [{ icon: lineSymbol, offset: "0", repeat: "10px" }],
              map: map,
            });
          } else {
            // Solid bus route polyline with route's specific color
            polyline = new googleMaps.Polyline({
              path: coords,
              geodesic: true,
              strokeColor: seg.color || C.accent,
              strokeOpacity: 0.88,
              strokeWeight: 5,
              map: map,
            });
          }

          segmentPolylinesRef.current.push(polyline);
        });
      } else if (selectedRoute.path && selectedRoute.path.length > 0) {
        // Fallback for single direct route
        const pathCoords = selectedRoute.path
          .map((p) => ({
            lat: typeof p.lat === "function" ? p.lat() : Number(p.latitude ?? p.lat),
            lng: typeof p.lng === "function" ? p.lng() : Number(p.longitude ?? p.lng),
          }))
          .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));

        pathCoords.forEach((c) => bounds.extend(c));

        const polyline = new googleMaps.Polyline({
          path: pathCoords,
          geodesic: true,
          strokeColor: selectedRoute.color || C.accent,
          strokeOpacity: 0.85,
          strokeWeight: 5,
          map: map,
        });

        polylineRef.current = polyline;
      }

      // Render Stop Markers (Origin, Transfers, Destination)
      const validMarkers =
        selectedRoute.stopMarkers && selectedRoute.stopMarkers.length > 0
          ? selectedRoute.stopMarkers.filter(
              (stop) =>
                stop &&
                Number.isFinite(stop.lat) &&
                Number.isFinite(stop.lng) &&
                (stop.lat !== 0 || stop.lng !== 0) &&
                (stop.type === "origin" ||
                 stop.type === "destination" ||
                 stop.type === "transfer")
            )
          : [];

      validMarkers.forEach((stop) => {
        bounds.extend({ lat: stop.lat, lng: stop.lng });

        const label =
          stop.type === "origin"
            ? "A"
            : stop.type === "transfer"
            ? "⇄"
            : "B";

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

        const subtitle =
          stop.type === "origin"
            ? "Board here"
            : stop.type === "transfer"
            ? "Change buses"
            : "Get off here";

        marker.addListener("click", () => {
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(
              infoWindowHtml({ title: stop.name, lines: [subtitle], meta: stop.details })
            );
            infoWindowRef.current.open(map, marker);
          }
        });

        stopMarkersRef.current.push(marker);
      });

      // Fit bounds to focus on the new path without jarring back-and-forth re-zooming
      const routeKey = `${selectedRoute.id || selectedRoute.name}_${selectedRoute.segments?.length || 0}_${selectedRoute.path?.length || 0}`;
      if (!bounds.isEmpty() && lastFittedRouteKeyRef.current !== routeKey) {
        lastFittedRouteKeyRef.current = routeKey;

        // Adaptive left padding: check if window is desktop wide or mobile
        const isDesktop = window.innerWidth > 900;
        const padding = {
          top: 70,
          bottom: 70,
          left: isDesktop ? 360 : 40,
          right: 50,
        };

        map.fitBounds(bounds, padding);

        // Cap excessive zoom-in on short transfer legs
        const zoomListener = googleMaps.event.addListenerOnce(map, "idle", () => {
          if (map.getZoom() > 16) {
            map.setZoom(16);
          }
        });
      }
    } else {
      lastFittedRouteKeyRef.current = null;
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

    // One multi-path polygon per layer instead of one polygon per cell: a long journey has
    // well over a thousand cells across the three rings, and creating that many map objects
    // (each with its own listener) froze the page on every plan selection.
    const renderLayer = (cellIds, strokeColor, fillColor, strokeOpacity, fillOpacity, levelLabel) => {
      if (!cellIds || cellIds.length === 0) return;
      const paths = [];
      for (const cellId of cellIds) {
        const coords = getHexagonPolygonCoordinates(cellId);
        if (coords && coords.length > 0) paths.push(coords);
      }
      if (paths.length === 0) return;

      const polygon = new googleMaps.Polygon({
        paths,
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
          const cellId = latLngToCell(e.latLng.lat(), e.latLng.lng(), 9);
          infoWindowRef.current.setContent(infoWindowHtml({ title: levelLabel, meta: cellId }));
          infoWindowRef.current.setPosition(e.latLng);
          infoWindowRef.current.open(map);
        }
      });

      hexagonPolygonsRef.current.push(polygon);
    };

    if (h3Layers) {
      // 1. Distance 2 (Outer ring: pink / purple)
      renderLayer(h3Layers.dist2, C.accentSoft, C.accentSoft, 0.9, 0.18, "Within 600 m walk");
      // 2. Distance 1 (Middle ring: amber / orange)
      renderLayer(h3Layers.dist1, "#FFBF66", "#FFBF66", 0.9, 0.22, "Within 300 m walk");
      // 3. Distance 0 (Direct route cells: vibrant yellow)
      renderLayer(h3Layers.dist0, C.accent, C.accent, 1, 0.3, "On the route");
    } else if (h3Hexagons && h3Hexagons.length > 0) {
      // Fallback single-level array
      renderLayer(h3Hexagons, h3HexagonColor || C.accent, h3HexagonColor || C.accent, 0.9, 0.22, "H3 cell");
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
        fillColor: C.ink,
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
        fillColor: C.accentStrong,
        fillOpacity: 1,
        strokeColor: "#ffffff",
        strokeWeight: 2,
      },
    });

    // Connection line
    debugConnectionRef.current = new googleMaps.Polyline({
      path: [passengerPosition, nearestRoutePosition],
      geodesic: true,
      strokeColor: C.inkSecondary,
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
        strokeColor: C.inkSecondary,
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
        strokeColor: C.inkSecondary,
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
            fontWeight: "500",
          },
          icon: {
            path: googleMaps.SymbolPath.CIRCLE,
            scale: 13,
            fillColor: C.ink,
            fillOpacity: 0.95,
            strokeColor: "#ffffff",
            strokeWeight: 2,
          },
          zIndex: 9999,
        });

        devBoardMarkerRef.current.addListener("click", () => {
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(infoWindowHtml({
              title: "Snapped boarding point",
              lines: [`Vertex #${directJourney.boardPolylineIndex ?? "?"} of ${directJourney.totalPolylinePoints ?? "?"}`, `Walk to road ${directJourney.pickupWalkMeters} m`],
              meta: `${directJourney.pickupHex || "No cell"} · level ${directJourney.pickupDistanceLevel ?? "?"}`,
            }));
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
            fontWeight: "500",
          },
          icon: {
            path: googleMaps.SymbolPath.CIRCLE,
            scale: 13,
            fillColor: C.accentStrong,
            fillOpacity: 0.95,
            strokeColor: "#ffffff",
            strokeWeight: 2,
          },
          zIndex: 9999,
        });

        devAlightMarkerRef.current.addListener("click", () => {
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(infoWindowHtml({
              title: "Snapped drop-off point",
              lines: [`Vertex #${directJourney.alightPolylineIndex ?? "?"} of ${directJourney.totalPolylinePoints ?? "?"}`, `Walk to destination ${directJourney.dropoffWalkMeters} m`],
              meta: `${directJourney.dropoffHex || "No cell"} · level ${directJourney.dropoffDistanceLevel ?? "?"}`,
            }));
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
            strokeColor: C.ink,
            strokeOpacity: 0.95,
            strokeWeight: 2.5,
            fillColor: C.ink,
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
            strokeColor: C.accentStrong,
            strokeOpacity: 0.95,
            strokeWeight: 2.5,
            fillColor: C.accentStrong,
            fillOpacity: 0.25,
            map,
            zIndex: 900,
          });
        }
      }
    }
  }, [directJourney, pickupLocation, dropoffLocation, devMode, mapLoaded]);

  // 3. Render User Location Marker & FlyTo (only initial flyTo or when no route is active)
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

      // Only pan to user location on first detection, or if no route is currently selected
      if (!hasInitialUserCenteredRef.current && !selectedRoute) {
        hasInitialUserCenteredRef.current = true;
        map.panTo(position);
        if (map.getZoom() < 12) {
          map.setZoom(14);
        }
      }
    } else if (userMarkerRef.current) {
      userMarkerRef.current.setMap(null);
    }
  }, [userLocation, mapLoaded, selectedRoute]);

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
          ? selectedRoute.color || C.accent
          : C.accent;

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
            infoWindowRef.current.setContent(infoWindowHtml({
              title: `Bus ${bus.plateNumber || bus.id}`,
              lines: [`${Math.round(bus.speed || 0)} km/h`],
              meta: String(bus.status || "Active").replace(/_/g, " ").toLowerCase(),
            }));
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

  // 4.6 Render Waypoint Pins (Amber #1, #2...)
  useEffect(() => {
    if (!mapLoaded || !mapInstanceRef.current || !window.google) return;
    const map = mapInstanceRef.current;
    const googleMaps = window.google.maps;

    // Clear previous waypoint markers
    waypointMarkersRef.current.forEach((m) => m.setMap(null));
    waypointMarkersRef.current = [];

    if (!waypointMarkers || waypointMarkers.length === 0) return;

    waypointMarkers.forEach((wp, index) => {
      const lat = Number(wp.latitude ?? wp.lat);
      const lng = Number(wp.longitude ?? wp.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const num = wp.orderIndex != null ? wp.orderIndex : index + 1;
      const marker = new googleMaps.Marker({
        position: { lat, lng },
        map,
        title: wp.placeName || wp.cityName || `Waypoint #${num}`,
        icon: {
          url: createWaypointPinDataUrl(num),
          scaledSize: new googleMaps.Size(30, 38),
          anchor: new googleMaps.Point(15, 38),
        },
      });

      marker.addListener("click", () => {
        if (infoWindowRef.current) {
          infoWindowRef.current.setContent(infoWindowHtml({
            title: `Stop ${num}`,
            lines: [wp.placeName || wp.cityName || "Via location"],
          }));
          infoWindowRef.current.open(map, marker);
        }
      });

      waypointMarkersRef.current.push(marker);
    });
  }, [waypointMarkers, mapLoaded]);

  const getPinPickerDetails = () => {
    if (pinPickerMode === "pickup" || pinPickerMode === "origin") {
      return { label: "the starting point" };
    }
    if (pinPickerMode === "stop") {
      return { label: "your stop" };
    }
    if (pinPickerMode === "dropoff" || pinPickerMode === "destination") {
      return { label: "the destination" };
    }
    if (pinPickerMode === "waypoint") {
      return { label: "a stop along the road" };
    }
    return { label: "a location" };
  };

  const pinDetails = getPinPickerDetails();

  return (
    <div className={`map-viewport ${pinPickerMode ? "pin-picking" : ""}`}>
      <div ref={mapContainerRef} className="map-container" />

      {pinPickerMode && (
        <div className="map-pin-picker-hint">
          <MapPin size={16} strokeWidth={1.5} />
          <span>
            Click the map to set <strong>{pinDetails.label}</strong>
          </span>
        </div>
      )}

      {!mapLoaded && (
        <div className="map-loading-overlay">Loading map</div>
      )}
    </div>
  );
}
