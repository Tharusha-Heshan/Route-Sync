// Code from: Sidebar.jsx
import React, { useState, useEffect } from 'react';
import { MapPin, Navigation, Compass, AlertCircle, Radio, X, Bus, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

// Reusable Dynamic City Search Dropdown Component
function AsyncCitySearch({ placeholder, icon: Icon, color, onSelectLocation, selectedLocationLabel }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  useEffect(() => {
    if (query.length < 2) {
      setResults([]);
      setDropdownOpen(false);
      return;
    }
    
    setIsSearching(true);
    const delayDebounceFn = setTimeout(() => {
      fetch(`/api/buses/cities?query=${encodeURIComponent(query)}`)
        .then(res => res.json())
        .then(data => {
          setResults(data);
          setDropdownOpen(true);
          setIsSearching(false);
        })
        .catch(err => {
          console.error("Search error", err);
          setIsSearching(false);
        });
    }, 400);

    return () => clearTimeout(delayDebounceFn);
  }, [query]);

  const handleSelect = (city) => {
    onSelectLocation({ lat: city.latitude, lng: city.longitude }, city.name);
    setQuery('');
    setDropdownOpen(false);
  };

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        backgroundColor: 'rgba(7, 9, 14, 0.65)',
        border: `1px solid ${selectedLocationLabel ? color : 'rgba(255, 255, 255, 0.08)'}`,
        borderRadius: '8px',
        padding: '0.6rem 0.8rem',
      }}>
        <Icon size={16} color={selectedLocationLabel ? color : '#94a3b8'} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: '0.65rem', textTransform: 'uppercase', color: '#64748b', fontWeight: 600 }}>
            {placeholder}
          </div>
          <input
            type="text"
            value={selectedLocationLabel || query}
            onChange={(e) => {
              if (selectedLocationLabel) onSelectLocation(null, null); // clear selection on new type
              setQuery(e.target.value);
            }}
            placeholder="Type to search location..."
            style={{
              background: 'transparent',
              border: 'none',
              color: '#e2e8f0',
              fontSize: '0.8rem',
              outline: 'none',
              width: '100%',
              textOverflow: 'ellipsis'
            }}
          />
        </div>
        {isSearching && <Radio size={14} color={color} style={{ animation: 'pulse 1.5s infinite' }} />}
      </div>

      {/* Floating Auto-complete Results Dropdown */}
      {dropdownOpen && results.length > 0 && !selectedLocationLabel && (
        <ul style={{
          position: 'absolute',
          top: '100%',
          left: 0,
          right: 0,
          backgroundColor: '#0f172a',
          border: '1px solid rgba(255,255,255,0.1)',
          borderRadius: '8px',
          marginTop: '4px',
          padding: 0,
          listStyle: 'none',
          maxHeight: '180px',
          overflowY: 'auto',
          zIndex: 50,
          boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)'
        }}>
          {results.map((city, idx) => (
            <li 
              key={idx}
              onClick={() => handleSelect(city)}
              style={{
                padding: '10px 12px',
                fontSize: '0.75rem',
                color: '#cbd5e1',
                cursor: 'pointer',
                borderBottom: '1px solid rgba(255,255,255,0.05)',
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}
              onMouseOver={(e) => e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.05)'}
              onMouseOut={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
            >
              <Search size={12} color="#64748b" />
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {city.name}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Sidebar({
  routes,
  selectedRoute,
  onSelectRoute,
  userLocation,
  destination,
  setUserLocation, 
  setDestination,
  closestBusDetails,
  connectionStatus,
  busesCount,
  isOpen,
  onClose
}) {
  const navigate = useNavigate();

  // Keep track of the display labels for our custom selected coordinates
  const [userLocLabel, setUserLocLabel] = useState("");
  const [destLabel, setDestLabel] = useState("");

  const handleUserLocationSelect = (coords, label) => {
    // Note: Ensure your App.jsx passes down setUserLocation setter!
    if (setUserLocation) setUserLocation(coords); 
    setUserLocLabel(label || "");
  };

  const handleDestinationSelect = (coords, label) => {
    if (setDestination) setDestination(coords);
    setDestLabel(label || "");
  };

  return (
    <div className={`hud-overlay panel-drawer ${isOpen ? 'drawer-open' : ''}`}>
      {/* App Branding & Connection Status */}
      <div className="glass-panel map-control-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h1 className="panel-title">
            <Compass style={{ color: '#3b82f6' }} />
            OmniBus Tracker
          </h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={`status-badge badge-${connectionStatus.toLowerCase()}`}>
              <span style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                backgroundColor: connectionStatus === 'CONNECTED' ? '#10b981' : connectionStatus === 'CONNECTING' ? '#f59e0b' : '#ef4444',
                display: 'inline-block'
              }}></span>
              {connectionStatus}
            </span>
            <button className="drawer-close-btn" onClick={onClose} aria-label="Close panel">
              <X size={18} />
            </button>
          </div>
        </div>
        <p className="panel-subtitle">Real-time transit fleet visualizer & tracking system.</p>

        {/* Route Selector */}
        <div className="form-group">
          <label className="form-label">Active Transit Route</label>
          <select 
            className="custom-select"
            value={selectedRoute ? selectedRoute.id : ''}
            onChange={(e) => {
              const route = routes.find(r => r.id === e.target.value);
              onSelectRoute(route || null);
            }}
          >
            <option value="">-- Select a Route --</option>
            {routes.map(r => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>

        {selectedRoute && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', color: '#94a3b8', marginTop: -6 }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: selectedRoute.color }}></span>
            <span>Route active with {busesCount} simulated buses</span>
          </div>
        )}
      </div>

      {/* Geolocation Configuration - Dynamic Search Update */}
      <div className="glass-panel map-control-panel">
        <h2 style={{ fontSize: '0.825rem', fontWeight: 700, marginBottom: 14, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#e2e8f0' }}>Choose Journey</h2>
        
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Dynamic Origin Search */}
          <AsyncCitySearch 
            placeholder="Your Location" 
            icon={MapPin} 
            color="#3b82f6" 
            onSelectLocation={handleUserLocationSelect}
            selectedLocationLabel={userLocLabel}
          />

          {/* Dynamic Destination Search */}
          <AsyncCitySearch 
            placeholder="Destination" 
            icon={Navigation} 
            color="#ec4899" 
            onSelectLocation={handleDestinationSelect}
            selectedLocationLabel={destLabel}
          />
        </div>
      </div>

      {/* Closest Bus details Panel */}
      {selectedRoute && userLocation && closestBusDetails && (
        <div className="glass-panel tracking-card" style={{ borderLeftColor: selectedRoute.color }}>
          <div className="tracking-header">
            <h3 className="tracking-title" style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#e2e8f0' }}>
              <Compass size={16} style={{ color: selectedRoute.color }} />
              Live Closest Bus Tracking
            </h3>
            <span className="status-badge" style={{ 
              backgroundColor: 'rgba(16, 185, 129, 0.08)', 
              color: '#10b981',
              border: '1px solid rgba(16, 185, 129, 0.18)' 
            }}>
              Active
            </span>
          </div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: '0.9rem', fontWeight: 700 }}>Bus {closestBusDetails.closestBus.id}</div>
            <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 500 }}>Plate: {closestBusDetails.closestBus.plateNumber}</div>
          </div>

          <div className="tracking-stats">
            <div className="stat-box">
              <div className="stat-label">Distance</div>
              <div className="stat-value">
                {closestBusDetails.distanceKm.toFixed(2)}
                <span className="stat-unit">km</span>
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Est. Arrival</div>
              <div className="stat-value" style={{ color: '#10b981' }}>
                {Math.ceil(closestBusDetails.etaMinutes)}
                <span className="stat-unit">min</span>
              </div>
            </div>
          </div>

          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', fontSize: '0.725rem', color: '#94a3b8' }}>
            <span>Speed: {Math.round(closestBusDetails.closestBus.speed)} km/h</span>
            <span>Status: <span style={{ 
              color: closestBusDetails.closestBus.status === 'ON_TIME' ? '#10b981' : '#f59e0b',
              fontWeight: 700
            }}>{closestBusDetails.closestBus.status}</span></span>
          </div>
        </div>
      )}

      {/* Guide Card */}
      {(!selectedRoute || !userLocation) && (
        <div className="glass-panel instructions-card">
          <div className="instructions-title">
            <AlertCircle size={15} style={{ color: '#3b82f6' }} />
            Quick Tracking Guide
          </div>
          <p style={{ fontSize: '0.75rem' }}>1. Search and set your <strong>Location</strong> and <strong>Destination</strong>.</p>
          <p style={{ fontSize: '0.75rem' }}>2. Choose an <strong>Active Transit Route</strong> matching your path.</p>
          <p style={{ fontSize: '0.75rem' }}>3. The system will automatically lock onto the closest active bus and calculate live distance/ETA updates.</p>
        </div>
      )}

      {/* Navigation to Owner Portal */}
      <div style={{ marginTop: 'auto', paddingTop: '1.5rem' }}>
        <button 
          onClick={() => navigate('/owner')}
          className="custom-select"
          style={{ 
            width: '100%',
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center',
            gap: 10, 
            cursor: 'pointer',
            borderColor: 'rgba(52, 211, 153, 0.4)',
            backgroundColor: 'rgba(52, 211, 153, 0.1)',
            color: '#34d399',
            padding: '0.8rem',
            fontWeight: 600
          }}
        >
          <Bus size={18} />
          Bus Owner Portal
        </button>
      </div>
    </div>
  );
}