import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Bus, MapPin, Radio, EyeOff, Trash2, ShieldAlert, RefreshCw, Navigation, LogOut, X, GripVertical } from 'lucide-react';
import { auth } from '../lib/firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import FirebaseAuth from './FirebaseAuth';
import { loadGoogleMaps } from '../lib/loadGoogleMaps';

function CityAutocomplete({ label, value, onChange, placeholder, exclude }) {
  const [inputVal, setInputVal] = useState(value);
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => { 
    setInputVal(value); 
  }, [value]);

  useEffect(() => {
    if (inputVal.length < 2 || inputVal === value) {
      setSuggestions([]);
      setOpen(false);
      return;
    }

    setLoading(true);
    const delayDebounce = setTimeout(() => {
      // 1. Fetch from Backend Cities Search API
      fetch(`/api/buses/cities?query=${encodeURIComponent(inputVal)}`)
        .then((res) => res.json())
        .then((data) => {
          const apiResults = (Array.isArray(data) ? data : [])
            .map(item => typeof item === 'object' ? item.name : item)
            .filter(name => name !== exclude);

          // 2. If Google Maps SDK is loaded, also use Google Places / Geocoder suggestions
          if (window.google && window.google.maps) {
            try {
              const geocoder = new window.google.maps.Geocoder();
              geocoder.geocode(
                { address: inputVal + ', Sri Lanka', componentRestrictions: { country: 'LK' } },
                (results, status) => {
                  if (status === 'OK' && results) {
                    const googleNames = results
                      .map(r => r.formatted_address.split(',')[0].trim())
                      .filter(name => name && name !== exclude);

                    const combined = Array.from(new Set([...apiResults, ...googleNames]));
                    setSuggestions(combined);
                  } else {
                    setSuggestions(apiResults);
                  }
                  setOpen(true);
                  setLoading(false);
                }
              );
              return;
            } catch (e) {
              console.warn('Google Geocoder search fallback:', e);
            }
          }

          setSuggestions(apiResults);
          setOpen(true);
          setLoading(false);
        })
        .catch((err) => {
          console.warn("Live search fetch failed:", err);
          setLoading(false);
        });
    }, 350);

    return () => clearTimeout(delayDebounce);
  }, [inputVal, value, exclude]);

  const handleInput = (e) => {
    const q = e.target.value;
    setInputVal(q);
    if (q.length === 0) {
      onChange('');
    }
  };

  const handleSelect = (city) => {
    setInputVal(city);
    onChange(city);
    setSuggestions([]);
    setOpen(false);
  };

  useEffect(() => {
    const handler = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={wrapRef} style={{ position: 'relative', marginBottom: 14 }}>
      {label && (
        <label style={{ display: 'block', fontSize: '0.7rem', color: '#64748b', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          {label}
        </label>
      )}
      <div style={{ position: 'relative' }}>
        <Navigation size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#475569', pointerEvents: 'none' }} />
        <input
          type="text"
          value={inputVal}
          onChange={handleInput}
          onFocus={() => {
            if (inputVal.length >= 2 && suggestions.length > 0) setOpen(true);
          }}
          placeholder={placeholder}
          style={{
            width: '100%',
            paddingLeft: 32,
            paddingRight: 32,
            paddingTop: 10,
            paddingBottom: 10,
            background: 'rgba(7,9,14,0.7)',
            border: `1px solid ${open ? 'rgba(59,130,246,0.5)' : 'rgba(255,255,255,0.08)'}`,
            borderRadius: 8,
            color: '#f8fafc',
            fontSize: '0.9rem',
            outline: 'none',
            boxSizing: 'border-box'
          }}
          autoComplete="off"
        />
        {loading && (
          <RefreshCw 
            size={12} 
            style={{ 
              position: 'absolute', 
              right: 12, 
              top: '50%', 
              transform: 'translateY(-50%)', 
              animation: 'spin 1s linear infinite',
              color: '#3b82f6'
            }} 
          />
        )}
      </div>

      {open && suggestions.length > 0 && (
        <div style={{
          position: 'absolute',
          top: 'calc(100% + 4px)',
          left: 0,
          right: 0,
          background: '#0f172a',
          border: '1px solid rgba(59,130,246,0.25)',
          borderRadius: 8,
          zIndex: 150,
          boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
          maxHeight: '200px',
          overflowY: 'auto'
        }}>
          {suggestions.map((city, idx) => (
            <div
              key={idx}
              onMouseDown={() => handleSelect(city)}
              style={{
                padding: '0.6rem 1rem',
                cursor: 'pointer',
                fontSize: '0.85rem',
                color: '#e2e8f0',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                borderBottom: '1px solid rgba(255,255,255,0.04)',
                transition: 'background 0.15s'
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(59,130,246,0.12)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              <MapPin size={13} style={{ color: '#3b82f6', flexShrink: 0 }} />
              <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                {city}
              </span>
            </div>
          ))}
        </div>
      )}

      {open && inputVal.length >= 2 && suggestions.length === 0 && !loading && (
        <div style={{
          position: 'absolute',
          top: 'calc(100% + 4px)',
          left: 0, right: 0,
          background: '#0f172a',
          border: '1px solid rgba(255,255,255,0.06)',
          borderRadius: 8,
          padding: '0.7rem 1rem',
          zIndex: 150,
          fontSize: '0.8rem',
          color: '#64748b'
        }}>
          No matching locations found
        </div>
      )}
    </div>
  );
}

export default function OwnerDashboard({ onRegistered, onDataDeleted, onPathChange }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [registeredBus, setRegisteredBus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [isSharing, setIsSharing] = useState(false);
  const [currentPos, setCurrentPos] = useState(null);
  const [gpsError, setGpsError] = useState(null);
  const watchIdRef = useRef(null);
  const postIntervalRef = useRef(null);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isToggling, setIsToggling] = useState(false);

  const [cities, setCities] = useState([]);
  
  // Registration Form State
  const [plateNumber, setPlateNumber] = useState('');
  const [routeNumber, setRouteNumber] = useState('');
  const [originCity, setOriginCity] = useState('');
  const [destinationCity, setDestinationCity] = useState('');
  const [registering, setRegistering] = useState(false);
  
  // Dynamic Middle Cities State
  const [middleCities, setMiddleCities] = useState([]);
  const [newMiddleCity, setNewMiddleCity] = useState('');
  
  // Drag and Drop Refs for list reordering
  const dragItem = useRef();
  const dragOverItem = useRef();

  // Load Google Maps SDK
  useEffect(() => {
    loadGoogleMaps().catch(err => console.warn('Google Maps load error:', err));
  }, []);

  // Notify parent of path changes for real-time map preview
  useEffect(() => {
    if (onPathChange) {
      const stops = [originCity, ...middleCities, destinationCity].filter(Boolean);
      onPathChange({
        plateNumber,
        routeNumber,
        originCity,
        destinationCity,
        stops
      });
    }
  }, [originCity, middleCities, destinationCity, plateNumber, routeNumber, onPathChange]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        await loadMyBus(currentUser);
      }
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  const loadMyBus = async (currentUser) => {
    setLoading(true);
    setError(null);
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch('/api/buses/my-bus', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setRegisteredBus(data);
        setIsSharing(data.active);
        if (onRegistered) onRegistered(data);
      } else {
        setRegisteredBus(null);
      }
    } catch (err) {
      console.warn('Could not load bus:', err);
      setRegisteredBus(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!registeredBus || !registeredBus.active) {
      stopGps();
      return;
    }
    startGps();
    return () => stopGps();
  }, [registeredBus]);

  const startGps = () => {
    if (!navigator.geolocation) {
      setGpsError('Geolocation not supported.');
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setCurrentPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsError(null);
        setIsSharing(true);
      },
      (err) => {
        let msg = 'Position unavailable.';
        if (err.code === 1) msg = 'Location permission denied.';
        else if (err.code === 3) msg = 'Location timeout - retrying...';
        setGpsError(msg);
        setIsSharing(false);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 2000 }
    );
    watchIdRef.current = id;
  };

  const stopGps = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (postIntervalRef.current) {
      clearInterval(postIntervalRef.current);
      postIntervalRef.current = null;
    }
    setIsSharing(false);
  };

  const postLocation = useCallback(async (lat, lng) => {
    if (!registeredBus || !user || !isSharing) return;
    try {
      const token = await user.getIdToken();
      await fetch(`/api/buses/${registeredBus.busId}/location`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ latitude: lat, longitude: lng, speed: 0, heading: 0 })
      });
    } catch (err) {
      console.warn('Location post failed:', err);
    }
  }, [registeredBus, user, isSharing]);

  useEffect(() => {
    if (!isSharing || !currentPos) return;
    postLocation(currentPos.lat, currentPos.lng);
    const iv = setInterval(() => postLocation(currentPos.lat, currentPos.lng), 3000);
    postIntervalRef.current = iv;
    return () => { clearInterval(iv); postIntervalRef.current = null; };
  }, [isSharing, currentPos?.lat, currentPos?.lng, postLocation]);

  const handleRegister = async (e) => {
    e.preventDefault();
    if (!plateNumber || !routeNumber || !originCity || !destinationCity || !user) return;
    setRegistering(true);
    setError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/buses/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ 
          plateNumber, 
          routeNumber, 
          originCity, 
          destinationCity,
          stops: middleCities 
        })
      });
      const data = await res.json();
      if (res.ok) {
        setRegisteredBus(data);
        setIsSharing(true);
        if (onRegistered) onRegistered(data);
      } else {
        setError(data.error || 'Registration failed. Please try again.');
      }
    } catch (err) {
      setError('Network error. Check your connection.');
    } finally {
      setRegistering(false);
    }
  };

  const handleToggleActive = async () => {
    if (!registeredBus || !user || isToggling) return;
    setIsToggling(true);
    const nextState = !isSharing;

    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/buses/${registeredBus.busId}/toggle-active`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}` 
        },
        body: JSON.stringify({ active: nextState })
      });

      if (res.ok) {
        setRegisteredBus(prev => ({ ...prev, active: nextState }));
        if (nextState) {
          startGps();
        } else {
          stopGps();
        }
      } else {
        console.warn("Failed to sync status toggle with server.");
      }
    } catch (err) {
      console.error('Toggle sync failed:', err);
    } finally {
      setIsToggling(false);
    }
  };

  const handleDeleteBus = async () => {
    if (!registeredBus || !user) return;
    
    setIsDeleting(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/buses/${registeredBus.busId}`, {
        method: 'DELETE',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
  
      if (res.ok) {
        stopGps();
        setRegisteredBus(null);
        setShowDeleteModal(false);
        setPlateNumber(''); 
        setRouteNumber('');
        setOriginCity(''); 
        setDestinationCity('');
        setMiddleCities([]);
        
        if (onDataDeleted) {
          onDataDeleted();
        }
      } else {
        setError(`Failed to delete vehicle. Server responded with status ${res.status}`);
      }
    } catch (err) {
      setError('Network connectivity breakdown. Could not communicate deletion request.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Drag and Drop Helpers
  const handleDragStart = (e, index) => {
    dragItem.current = index;
  };

  const handleDragEnter = (e, index) => {
    dragOverItem.current = index;
  };

  const handleDrop = () => {
    if (dragItem.current !== null && dragOverItem.current !== null) {
      const copyListItems = [...middleCities];
      const dragItemContent = copyListItems[dragItem.current];
      copyListItems.splice(dragItem.current, 1);
      copyListItems.splice(dragOverItem.current, 0, dragItemContent);
      dragItem.current = null;
      dragOverItem.current = null;
      setMiddleCities(copyListItems);
    }
  };

  const handleAddMiddleCity = () => {
    if (newMiddleCity.trim() !== '') {
      setMiddleCities([...middleCities, newMiddleCity]);
      setNewMiddleCity('');
    }
  };

  const removeMiddleCity = (index) => {
    const updated = middleCities.filter((_, i) => i !== index);
    setMiddleCities(updated);
  };

  if (authLoading) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center' }}>
        <RefreshCw size={28} style={{ animation: 'spin 1.2s linear infinite', color: '#3b82f6' }} />
        <p style={{ color: '#64748b', marginTop: 12 }}>Loading secure portal...</p>
      </div>
    );
  }

  if (!user) {
    return <FirebaseAuth />;
  }

  if (loading) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center' }}>
        <RefreshCw size={28} style={{ animation: 'spin 1.2s linear infinite', color: '#3b82f6' }} />
        <p style={{ color: '#64748b', marginTop: 12 }}>Fetching your vehicle profile...</p>
      </div>
    );
  }

  const displayName = user.displayName || user.email?.split('@')[0] || 'Owner';

  return (
    <div style={{ color: '#e2e8f0', fontFamily: 'system-ui, sans-serif' }}>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <div style={{ fontSize: '0.75rem', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Welcome back 👋</div>
          <div style={{ fontWeight: 700, fontSize: '1.15rem', color: '#f8fafc', marginTop: 2 }}>{displayName}</div>
          <div style={{ fontSize: '0.75rem', color: '#34d399' }}>{user.email}</div>
        </div>
        <button
          onClick={() => signOut(auth)}
          title="Sign out"
          style={{
            background: 'rgba(239,68,68,0.08)',
            border: '1px solid rgba(239,68,68,0.2)',
            color: '#f87171',
            borderRadius: 8,
            padding: '0.45rem 0.75rem',
            cursor: 'pointer',
            fontSize: '0.8rem',
            display: 'flex',
            alignItems: 'center',
            gap: 6
          }}
        >
          <LogOut size={14} /> Sign Out
        </button>
      </div>

      {registeredBus ? (
        <div style={{
          background: 'rgba(15, 23, 42, 0.7)',
          backdropFilter: 'blur(14px)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 16,
          padding: '1.25rem',
          boxShadow: '0 20px 40px rgba(0,0,0,0.4)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: '1rem' }}>
            <div style={{
              padding: '0.6rem',
              borderRadius: 10,
              background: isSharing ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)'
            }}>
              <Bus size={22} color={isSharing ? '#10b981' : '#f59e0b'} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '1rem' }}>Your Registered Bus</div>
              <div style={{ fontSize: '0.7rem', color: '#475569', fontFamily: 'monospace' }}>
                ID: {registeredBus.busId}
              </div>
            </div>
            <span style={{
              marginLeft: 'auto',
              fontSize: '0.7rem',
              fontWeight: 600,
              padding: '3px 10px',
              borderRadius: 99,
              background: isSharing ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)',
              color: isSharing ? '#10b981' : '#f59e0b',
              border: `1px solid ${isSharing ? 'rgba(16,185,129,0.25)' : 'rgba(245,158,11,0.25)'}`
            }}>
              {isSharing ? '● LIVE' : '◌ IDLE'}
            </span>
          </div>

          <div style={{
            background: 'rgba(7,9,14,0.5)',
            borderRadius: 10,
            padding: '0.9rem 1rem',
            marginBottom: '1rem',
            border: '1px solid rgba(255,255,255,0.04)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8
          }}>
            <Row label="Plate Number" value={registeredBus.plateNumber} />
            <Row label="Route Number" value={registeredBus.routeNumber || '—'} valueColor="#f59e0b" />
            <Row label="Route" value={`${registeredBus.originCity || '-'} → ${registeredBus.destinationCity || '-'}`} valueColor="#3b82f6" />
            {currentPos && (
              <Row label="Current Position" value={`${currentPos.lat.toFixed(5)}, ${currentPos.lng.toFixed(5)}`} valueColor="#34d399" />
            )}
          </div>

          {gpsError && (
            <div style={{
              background: 'rgba(239,68,68,0.08)',
              border: '1px solid rgba(239,68,68,0.2)',
              borderRadius: 8,
              padding: '0.6rem 0.9rem',
              fontSize: '0.78rem',
              color: '#fca5a5',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginBottom: '1rem'
            }}>
              <X size={14} /> {gpsError}
            </div>
          )}

          <button
            onClick={handleToggleActive}
            disabled={isToggling}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              padding: '0.75rem',
              borderRadius: 9,
              border: `1px solid ${isSharing ? 'rgba(245,158,11,0.3)' : 'rgba(16,185,129,0.3)'}`,
              background: isSharing ? 'rgba(245,158,11,0.08)' : 'rgba(16,185,129,0.08)',
              color: isSharing ? '#f59e0b' : '#10b981',
              fontWeight: 600,
              fontSize: '0.88rem',
              cursor: isToggling ? 'not-allowed' : 'pointer',
              marginBottom: 10,
              opacity: isToggling ? 0.7 : 1
            }}
          >
            {isToggling ? (
              <><RefreshCw size={16} style={{ animation: 'spin 1s linear infinite' }} /> Updating status...</>
            ) : isSharing ? (
              <><EyeOff size={16} /> Stop Location Sharing</>
            ) : (
              <><Radio size={16} /> Resume Location Sharing</>
            )}
          </button>

          <div style={{ textAlign: 'center' }}>
            <button
              onClick={() => setShowDeleteModal(true)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#ef4444',
                fontSize: '0.75rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                opacity: 0.7,
                textDecoration: 'underline'
              }}
              onMouseEnter={e => e.currentTarget.style.opacity = '1'}
              onMouseLeave={e => e.currentTarget.style.opacity = '0.7'}
            >
              <Trash2 size={12} /> Deregister & Delete Bus
            </button>
          </div>
        </div>

      ) : (
        <form onSubmit={handleRegister} style={{
          background: 'rgba(15,23,42,0.7)',
          backdropFilter: 'blur(14px)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 16,
          padding: '1.5rem',
          boxShadow: '0 20px 40px rgba(0,0,0,0.4)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: '1.25rem' }}>
            <div style={{ padding: '0.5rem', borderRadius: 9, background: 'rgba(59,130,246,0.1)' }}>
              <Bus size={20} color="#3b82f6" />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>Register Your Bus</div>
              <div style={{ fontSize: '0.72rem', color: '#475569' }}>Start broadcasting your route to passengers</div>
            </div>
          </div>

          {error && (
            <div style={{
              background: 'rgba(239,68,68,0.1)',
              border: '1px solid rgba(239,68,68,0.25)',
              color: '#fca5a5',
              padding: '0.65rem 0.9rem',
              borderRadius: 8,
              fontSize: '0.8rem',
              marginBottom: '1rem',
              display: 'flex',
              alignItems: 'center',
              gap: 8
            }}>
              <X size={14} /> {error}
            </div>
          )}

          <div style={{ display: 'flex', gap: 12, marginBottom: 14 }}>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', fontSize: '0.7rem', color: '#64748b', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Plate Number
              </label>
              <input
                type="text"
                value={plateNumber}
                onChange={e => setPlateNumber(e.target.value)}
                required
                placeholder="e.g. NB-1234"
                style={{
                  width: '100%', padding: '10px 12px', background: 'rgba(7,9,14,0.7)', border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: 8, color: '#f8fafc', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box'
                }}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', fontSize: '0.7rem', color: '#64748b', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Route Number
              </label>
              <input
                type="text"
                value={routeNumber}
                onChange={e => setRouteNumber(e.target.value)}
                required
                placeholder="e.g. 138"
                style={{
                  width: '100%', padding: '10px 12px', background: 'rgba(7,9,14,0.7)', border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: 8, color: '#f8fafc', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box'
                }}
              />
            </div>
          </div>

          <CityAutocomplete
            label="Origin City"
            value={originCity}
            onChange={setOriginCity}
            placeholder="Type origin city... (e.g. Colombo)"
            exclude={destinationCity}
          />

          {/* Dynamic Draggable Middle Cities Section */}
          <div style={{ marginBottom: '1.25rem', padding: '1rem', background: 'rgba(7,9,14,0.3)', borderRadius: 10, border: '1px dashed rgba(255,255,255,0.1)' }}>
            <label style={{ display: 'block', fontSize: '0.7rem', color: '#64748b', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Middle Cities / Route Stops
            </label>
            
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <div style={{ flex: 1 }}>
                <CityAutocomplete
                  value={newMiddleCity}
                  onChange={setNewMiddleCity}
                  placeholder="Add a middle city..."
                />
              </div>
              <button
                type="button"
                onClick={handleAddMiddleCity}
                disabled={!newMiddleCity}
                style={{
                  padding: '0 1rem', background: 'rgba(59,130,246,0.15)', color: '#3b82f6', border: '1px solid rgba(59,130,246,0.3)', 
                  borderRadius: 8, cursor: newMiddleCity ? 'pointer' : 'not-allowed', height: '38px', fontWeight: 600
                }}
              >
                Add
              </button>
            </div>

            {middleCities.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {middleCities.map((city, index) => (
                  <div
                    key={index}
                    draggable
                    onDragStart={(e) => handleDragStart(e, index)}
                    onDragEnter={(e) => handleDragEnter(e, index)}
                    onDragEnd={handleDrop}
                    onDragOver={(e) => e.preventDefault()}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px',
                      background: 'rgba(30, 41, 59, 0.6)', borderRadius: 6, cursor: 'grab', border: '1px solid rgba(255,255,255,0.05)'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <GripVertical size={14} color="#64748b" />
                      <span style={{ fontSize: '0.85rem', color: '#cbd5e1' }}>{city}</span>
                    </div>
                    <button type="button" onClick={() => removeMiddleCity(index)} style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer' }}>
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {middleCities.length === 0 && (
              <div style={{ fontSize: '0.75rem', color: '#475569', textAlign: 'center' }}>No middle stops added yet.</div>
            )}
          </div>

          <CityAutocomplete
            label="Destination City"
            value={destinationCity}
            onChange={setDestinationCity}
            placeholder="Type destination city... (e.g. Kandy)"
            exclude={originCity}
          />

          <button
            type="submit"
            disabled={registering || !plateNumber || !routeNumber || !originCity || !destinationCity}
            style={{
              width: '100%',
              marginTop: 4,
              padding: '0.8rem',
              borderRadius: 9,
              border: 'none',
              background: 'linear-gradient(135deg, #2563eb, #0891b2)',
              color: '#fff',
              fontWeight: 700,
              fontSize: '0.9rem',
              cursor: registering || !plateNumber || !routeNumber || !originCity || !destinationCity ? 'not-allowed' : 'pointer',
              opacity: registering || !plateNumber || !routeNumber || !originCity || !destinationCity ? 0.5 : 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              transition: 'opacity 0.2s'
            }}
          >
            {registering ? (
              <><RefreshCw size={16} style={{ animation: 'spin 1s linear infinite' }} /> Registering...</>
            ) : (
              <><Radio size={16} /> Register Bus & Start Route</>
            )}
          </button>
        </form>
      )}

      {showDeleteModal && (
        <div style={{
          position: 'fixed', inset: 0,
          background: 'rgba(2,6,23,0.85)',
          backdropFilter: 'blur(6px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 9999, padding: '1rem'
        }}>
          <div style={{
            background: '#0f172a',
            border: '1px solid rgba(239,68,68,0.25)',
            borderRadius: 14,
            maxWidth: 400,
            width: '100%',
            padding: '1.5rem',
            boxShadow: '0 25px 50px -12px rgba(0,0,0,0.7)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#ef4444', marginBottom: '0.9rem' }}>
              <ShieldAlert size={22} />
              <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Confirm Permanent Deletion</h4>
            </div>
            <p style={{ fontSize: '0.84rem', color: '#94a3b8', lineHeight: '1.5', margin: '0 0 1.25rem' }}>
              This will permanently remove your bus from the system, stop all live tracking, and delete the route. This action cannot be undone.
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setShowDeleteModal(false)}
                disabled={isDeleting}
                style={{
                  padding: '0.5rem 1rem', borderRadius: 6,
                  background: 'rgba(255,255,255,0.05)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  color: '#94a3b8', cursor: 'pointer', fontSize: '0.82rem'
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteBus}
                disabled={isDeleting}
                style={{
                  padding: '0.5rem 1.1rem', borderRadius: 6,
                  background: '#ef4444', border: 'none',
                  color: '#fff', fontWeight: 700, cursor: 'pointer',
                  fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: 6
                }}
              >
                {isDeleting ? <><RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} /> Deleting...</> : <><Trash2 size={14} /> Yes, Delete</>}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

function Row({ label, value, valueColor }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.83rem' }}>
      <span style={{ color: '#64748b' }}>{label}</span>
      <span style={{ fontWeight: 600, color: valueColor || '#f8fafc', textAlign: 'right', maxWidth: '55%' }}>{value}</span>
    </div>
  );
}