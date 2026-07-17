import React, { useState, useEffect, useMemo, useCallback } from 'react';
import BusMap from '../components/BusMap';
import Sidebar from '../components/Sidebar';
import { useWebSocket } from '../hooks/useWebSocket';
import { Menu, X } from 'lucide-react';

// Client-side Haversine distance calculator
function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth's radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export default function UserDashboard() {
  const [panelOpen, setPanelOpen] = useState(false); // mobile drawer state
  const [routes, setRoutes] = useState([]);
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [userLocation, setUserLocation] = useState(null);
  const [destination, setDestination] = useState(null);
  const [selectionMode, setSelectionMode] = useState(null); // 'currentLocation' | 'destination' | null

  // Connect to live WebSocket stream
  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const { buses, status: wsStatus } = useWebSocket(`${wsProtocol}//${window.location.host}/ws/bus-tracker`);

  // Fetch routes from backend
  const fetchRoutes = useCallback(() => {
    fetch('/api/routes')
      .then(res => {
        if (!res.ok) throw new Error('HTTP error ' + res.status);
        return res.json();
      })
      .then(data => {
        if (data && data.length > 0) {
          setRoutes(data);
        }
      })
      .catch(err => {
        console.warn('Failed to fetch routes from backend API:', err);
      });
  }, []);

  // Fetch routes on mount and every 5 seconds
  useEffect(() => {
    fetchRoutes();
    const interval = setInterval(fetchRoutes, 5000);
    return () => clearInterval(interval);
  }, [fetchRoutes]);

  // Filter buses that belong to the selected route
  const activeBusesOnRoute = useMemo(() => {
    if (!selectedRoute) return [];
    return buses.filter(bus => bus.routeId === selectedRoute.id);
  }, [selectedRoute, buses]);

  // Compute closest bus and ETA reactively
  const closestBusDetails = useMemo(() => {
    if (!selectedRoute || !userLocation || activeBusesOnRoute.length === 0) return null;

    let closestBus = null;
    let minDistance = Infinity;

    activeBusesOnRoute.forEach(bus => {
      const dist = calculateDistance(userLocation.lat, userLocation.lng, bus.latitude, bus.longitude);
      if (dist < minDistance) {
        minDistance = dist;
        closestBus = bus;
      }
    });

    if (!closestBus) return null;

    const speed = closestBus.speed > 0 ? closestBus.speed : 30; // fallback speed 30km/h
    const etaMinutes = (minDistance / speed) * 60;

    return {
      closestBus,
      distanceKm: minDistance,
      etaMinutes
    };
  }, [selectedRoute, userLocation, activeBusesOnRoute]);

  // Handle map click events
  const handleMapClick = (latlng) => {
    if (selectionMode === 'currentLocation') {
      setUserLocation(latlng);
      setSelectionMode(null);
    } else if (selectionMode === 'destination') {
      setDestination(latlng);
      setSelectionMode(null);
    }
  };

  return (
    <div className="app-container">
      {/* Sidebar Layout panel drawer */}
      <Sidebar 
        routes={routes}
        selectedRoute={selectedRoute}
        onSelectRoute={setSelectedRoute}
        userLocation={userLocation}
        destination={destination}
        selectionMode={selectionMode}
        setSelectionMode={setSelectionMode}
        closestBusDetails={closestBusDetails}
        connectionStatus={wsStatus}
        busesCount={activeBusesOnRoute.length}
        isOpen={panelOpen}
        onClose={() => setPanelOpen(false)}
      />

      {/* Main Interactive Map Context view */}
      <BusMap 
        buses={buses}
        selectedRoute={selectedRoute}
        userLocation={userLocation}
        destination={destination}
        onMapClick={handleMapClick}
        closestBusId={closestBusDetails?.closestBus?.id}
      />

      {/* Mobile Floating Toggle Button */}
      <button
        className={`mobile-panel-fab ${panelOpen ? 'panel-open' : ''}`}
        onClick={() => setPanelOpen(prev => !prev)}
        aria-label={panelOpen ? 'Close panel' : 'Open panel'}
      >
        {panelOpen ? <X size={22} /> : <Menu size={22} />}
      </button>

      {/* Mobile Backdrop drawer mask */}
      {panelOpen && (
        <div className="mobile-backdrop" onClick={() => setPanelOpen(false)} />
      )}
    </div>
  );
}