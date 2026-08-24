// Code from: Sidebar.jsx
import React, { useState, useEffect } from 'react';
import { MapPin, Navigation, Compass, AlertCircle, Radio, X, Bus, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import './Sidebar.css';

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
    <div className="async-search-container">
      <div 
        className="async-search-box"
        style={{ borderColor: selectedLocationLabel ? color : 'rgba(255, 255, 255, 0.08)' }}
      >
        <Icon size={16} color={selectedLocationLabel ? color : '#94a3b8'} />
        <div className="async-search-content">
          <div className="async-search-label">
            {placeholder}
          </div>
          <input
            type="text"
            value={selectedLocationLabel || query}
            onChange={(e) => {
              if (selectedLocationLabel) onSelectLocation(null, null);
              setQuery(e.target.value);
            }}
            placeholder="Type to search location..."
            className="async-search-input"
          />
        </div>
        {isSearching && <Radio size={14} color={color} className="async-search-spinner" />}
      </div>

      {/* Floating Auto-complete Results Dropdown */}
      {dropdownOpen && results.length > 0 && !selectedLocationLabel && (
        <ul className="async-search-dropdown">
          {results.map((city, idx) => (
            <li 
              key={idx}
              onClick={() => handleSelect(city)}
              className="async-search-item"
            >
              <Search size={12} color="#64748b" />
              <span className="async-search-item-text">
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

  const [userLocLabel, setUserLocLabel] = useState("");
  const [destLabel, setDestLabel] = useState("");

  const handleUserLocationSelect = (coords, label) => {
    if (setUserLocation) setUserLocation(coords); 
    setUserLocLabel(label || "");
  };

  const handleDestinationSelect = (coords, label) => {
    if (setDestination) setDestination(coords);
    setDestLabel(label || "");
  };

  const getStatusDotClass = (status) => {
    if (status === 'CONNECTED') return 'connected';
    if (status === 'CONNECTING') return 'connecting';
    return 'disconnected';
  };

  return (
    <div className={`hud-overlay panel-drawer ${isOpen ? 'drawer-open' : ''}`}>
      {/* App Branding & Connection Status */}
      <div className="glass-panel map-control-panel">
        <div className="sidebar-header-row">
          <h1 className="panel-title">
            <Compass style={{ color: '#3b82f6' }} />
            OmniBus Tracker
          </h1>
          <div className="sidebar-status-container">
            <span className={`status-badge badge-${connectionStatus.toLowerCase()}`}>
              <span className={`sidebar-status-dot ${getStatusDotClass(connectionStatus)}`}></span>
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
          <div className="sidebar-route-info">
            <span className="sidebar-route-dot" style={{ backgroundColor: selectedRoute.color }}></span>
            <span>Route active with {busesCount} simulated buses</span>
          </div>
        )}
      </div>

      {/* Geolocation Configuration - Dynamic Search Update */}
      <div className="glass-panel map-control-panel">
        <h2 className="sidebar-section-title">Choose Journey</h2>
        
        <div className="sidebar-search-group">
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

          <div className="sidebar-bus-info-header">
            <div className="sidebar-bus-id">Bus {closestBusDetails.closestBus.id}</div>
            <div className="sidebar-bus-plate">Plate: {closestBusDetails.closestBus.plateNumber}</div>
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

          <div className="sidebar-bus-footer">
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
      <div className="sidebar-owner-portal-wrapper">
        <button 
          onClick={() => navigate('/owner')}
          className="sidebar-owner-portal-btn"
        >
          <Bus size={18} />
          Bus Owner Portal
        </button>
      </div>
    </div>
  );
}