import React, { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, useMap, useMapEvents, Popup } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Custom Markers to avoid asset loading issues and provide high-fidelity visuals
const destinationIcon = L.divIcon({
  className: 'custom-destination-marker',
  html: `
    <div style="
      background-color: #ec4899; 
      width: 14px; 
      height: 14px; 
      border: 2px solid white; 
      border-radius: 50%; 
      box-shadow: 0 0 10px rgba(236, 72, 153, 0.7);
    "></div>
  `,
  iconSize: [14, 14],
  iconAnchor: [7, 7]
});

const userIcon = L.divIcon({
  className: 'custom-user-marker-wrapper',
  html: `<div class="pulse-user-icon" style="width: 16px; height: 16px;"></div>`,
  iconSize: [16, 16],
  iconAnchor: [8, 8]
});

// Code from: BusMap.jsx
// Where to update: Inside the createBusIcon function's HTML template string
const createBusIcon = (heading, color, isClosest) => {
  return L.divIcon({
    className: 'custom-bus-marker-wrapper',
    html: `
      <div class="bus-map-icon" style="
        background-color: ${color}; 
        width: 32px; 
        height: 32px; 
        transform: rotate(${heading}deg);
        transition: transform 3s linear, background-color 0.3s ease; /* ADDED THIS LINE FOR SMOOTHING */
        border: 2.5px solid ${isClosest ? '#10b981' : '#ffffff'};
        box-shadow: ${isClosest ? '0 0 14px rgba(16, 185, 129, 0.8)' : '0 4px 10px rgba(0, 0, 0, 0.4)'};
      ">
        <div class="bus-icon-inner">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-1.1 0-2 .9-2 2v7c0 1.1.9 2 2 2h10"/>
            <circle cx="7" cy="17" r="2"/>
            <circle cx="17" cy="17" r="2"/>
          </svg>
        </div>
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 16]
  });
};

// Component to dynamically fit map boundaries to include the selected route coordinates
function RouteBoundsHandler({ path }) {
  const map = useMap();
  useEffect(() => {
    if (path && path.length > 0) {
      const bounds = L.latLngBounds(path.map(p => [p.latitude, p.longitude]));
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
    }
  }, [path, map]);
  return null;
}

// Component to handle mouse clicks on the Leaflet Map
function MapClickHandler({ onMapClick }) {
  useMapEvents({
    click: (e) => {
      onMapClick(e.latlng);
    }
  });
  return null;
}

// Component to fly to the user's live location smoothly
function FlyToUser({ userLocation }) {
  const map = useMap();
  useEffect(() => {
    if (userLocation) {
      map.flyTo([userLocation.lat, userLocation.lng], 15, { animate: true, duration: 1.5 });
    }
  }, [map, userLocation]);
  return null;
}

export default function BusMap({ 
  buses, 
  selectedRoute, 
  userLocation, 
  destination, 
  onMapClick, 
  closestBusId 
}) {
  const defaultCenter = [7.8731, 80.7718]; // Sri Lanka center
  const defaultZoom = 7;

  return (
    <div className="map-viewport">
      <MapContainer 
        center={defaultCenter} 
        zoom={defaultZoom} 
        zoomControl={false} // Hide to styling overlays
        style={{ width: '100%', height: '100%' }}
      >
        {/* Dark theme map tiles from CartoDB */}
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
          url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        />

        {/* Smooth zoom controller */}
        <FlyToUser userLocation={userLocation} />

        {/* Selected Route Polyline */}
        {selectedRoute && selectedRoute.path && (
          <>
            <Polyline 
              positions={selectedRoute.path.map(p => [p.latitude, p.longitude])}
              pathOptions={{ 
                color: selectedRoute.color, 
                weight: 5, 
                opacity: 0.8,
                lineCap: 'round',
                lineJoin: 'round'
              }}
            />
            <RouteBoundsHandler path={selectedRoute.path} />
          </>
        )}

        {/* User Location Marker */}
        {userLocation && (
          <Marker position={[userLocation.lat, userLocation.lng]} icon={userIcon}>
            <Popup>
              <div style={{ color: '#0f172a', fontWeight: 600 }}>Your Starting Point</div>
            </Popup>
          </Marker>
        )}

        {/* Destination Location Marker */}
        {destination && (
          <Marker position={[destination.lat, destination.lng]} icon={destinationIcon}>
            <Popup>
              <div style={{ color: '#0f172a', fontWeight: 600 }}>Your Destination</div>
            </Popup>
          </Marker>
        )}

        {/* Active Bus Markers */}
        {buses.map(bus => {
          const isClosest = bus.id === closestBusId;
          const routeColor = selectedRoute && selectedRoute.id === bus.routeId 
            ? selectedRoute.color 
            : '#64748b'; // default grey for other routes' buses

          return (
            <Marker 
              key={bus.id} 
              position={[bus.latitude, bus.longitude]} 
              icon={createBusIcon(bus.heading, routeColor, isClosest)}
            >
              <Popup>
                <div style={{ color: '#0f172a', fontSize: '0.85rem' }}>
                  <div style={{ fontWeight: 'bold', marginBottom: '4px' }}>Bus {bus.id} ({bus.plateNumber})</div>
                  <div>Speed: {Math.round(bus.speed)} km/h</div>
                  <div>Status: <span style={{ 
                    color: bus.status === 'ON_TIME' ? '#10b981' : '#f59e0b',
                    fontWeight: 600
                  }}>{bus.status}</span></div>
                </div>
              </Popup>
            </Marker>
          );
        })}

        <MapClickHandler onMapClick={onMapClick} />
      </MapContainer>
    </div>
  );
}
