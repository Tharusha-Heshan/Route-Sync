import React, { useState, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import OwnerDashboard from '../components/OwnerDashboard';
import BusMap from '../components/BusMap';
import { ArrowLeft, Compass, MapPin, Navigation } from 'lucide-react';
import { loadGoogleMaps } from '../lib/loadGoogleMaps';

export default function OwnerDashboardPage() {
  const navigate = useNavigate();
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [pathData, setPathData] = useState({
    plateNumber: '',
    routeNumber: '',
    originCity: '',
    destinationCity: '',
    stops: []
  });
  const [previewRoute, setPreviewRoute] = useState(null);

  const handleOwnerRegistered = useCallback((info) => {
    console.log('Bus registered/loaded:', info);
  }, []);

  const handleDataReset = useCallback(() => {
    setRefreshTrigger(prev => prev + 1);
  }, []);

  // Update real-time route path on map preview as owner types/selects stops
  const handlePathChange = useCallback((data) => {
    setPathData(data);
  }, []);

  useEffect(() => {
    let isMounted = true;
    const { originCity, destinationCity, stops } = pathData;

    if (!stops || stops.length < 2) {
      setPreviewRoute(null);
      return;
    }

    loadGoogleMaps().then((googleMaps) => {
      if (!isMounted) return;
      const geocoder = new googleMaps.Geocoder();
      const coordsPromises = stops.map((city) => {
        return new Promise((resolve) => {
          geocoder.geocode(
            { address: city + ', Sri Lanka', componentRestrictions: { country: 'LK' } },
            (results, status) => {
              if (status === 'OK' && results && results[0]) {
                const loc = results[0].geometry.location;
                resolve({ latitude: loc.lat(), longitude: loc.lng(), name: city });
              } else {
                // Fallback attempt to fetch from backend city coordinates
                fetch(`/api/buses/cities?query=${encodeURIComponent(city)}`)
                  .then(r => r.json())
                  .then(data => {
                    if (data && data[0] && data[0].latitude) {
                      resolve({ latitude: data[0].latitude, longitude: data[0].longitude, name: city });
                    } else {
                      resolve(null);
                    }
                  })
                  .catch(() => resolve(null));
              }
            }
          );
        });
      });

      Promise.all(coordsPromises).then((points) => {
        if (!isMounted) return;
        const validPoints = points.filter(Boolean);
        if (validPoints.length >= 2) {
          setPreviewRoute({
            id: 'preview-route',
            name: `${originCity} → ${destinationCity}`,
            color: '#3b82f6',
            path: validPoints
          });
        } else {
          setPreviewRoute(null);
        }
      });
    }).catch(err => {
      console.warn('Google Maps geocoding error for path preview:', err);
    });

    return () => {
      isMounted = false;
    };
  }, [pathData]);

  return (
    <div style={{
      minHeight: '100vh',
      background: 'radial-gradient(ellipse at 20% 20%, rgba(59,130,246,0.06) 0%, transparent 60%), #07090e',
      padding: '0',
      display: 'flex',
      flexDirection: 'column'
    }}>
      {/* Top sticky nav bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '1rem 1.5rem',
        borderBottom: '1px solid rgba(255,255,255,0.05)',
        background: 'rgba(7,9,14,0.85)',
        backdropFilter: 'blur(20px)',
        position: 'sticky',
        top: 0,
        zIndex: 100
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Compass size={20} style={{ color: '#3b82f6' }} />
          <span style={{ fontWeight: 700, fontSize: '1rem', color: '#f8fafc' }}>OmniBus Tracker</span>
          <span style={{
            fontSize: '0.68rem',
            padding: '2px 8px',
            borderRadius: 99,
            background: 'rgba(52,211,153,0.12)',
            color: '#34d399',
            border: '1px solid rgba(52,211,153,0.2)',
            fontWeight: 600
          }}>
            Owner Portal
          </span>
        </div>
        <button
          onClick={() => navigate('/')}
          style={{
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(255,255,255,0.08)',
            color: '#94a3b8',
            padding: '0.5rem 1rem',
            borderRadius: 9,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: '0.82rem',
            transition: 'all 0.2s'
          }}
          onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.08)'; e.currentTarget.style.color = '#f8fafc'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; e.currentTarget.style.color = '#94a3b8'; }}
        >
          <ArrowLeft size={14} /> Passenger Map
        </button>
      </div>

      {/* Main Content Area: Split 2-Column Desktop View */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '2rem',
        maxWidth: 1300,
        width: '100%',
        margin: '1.5rem auto',
        padding: '0 1.5rem 2rem',
        boxSizing: 'border-box'
      }}>
        {/* Left Column: Owner Dashboard / Form */}
        <div style={{ flex: '1 1 450px', maxWidth: 520, minWidth: 320 }}>
          <OwnerDashboard
            key={refreshTrigger}
            onRegistered={handleOwnerRegistered}
            onDataDeleted={handleDataReset}
            onPathChange={handlePathChange}
          />
        </div>

        {/* Right Column: Real-time Live Google Map Route Preview */}
        <div style={{
          flex: '1 1 500px',
          minWidth: 320,
          background: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(14px)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: 16,
          padding: '1.25rem',
          display: 'flex',
          flexDirection: 'column',
          height: '620px',
          boxSizing: 'border-box'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Navigation size={18} style={{ color: '#3b82f6' }} />
              <span style={{ fontWeight: 700, fontSize: '0.95rem', color: '#f8fafc' }}>Live Route Path Preview</span>
            </div>
            {pathData.stops.length >= 2 && (
              <span style={{ fontSize: '0.72rem', color: '#10b981', background: 'rgba(16,185,129,0.1)', padding: '2px 8px', borderRadius: 6 }}>
                {pathData.stops.length} stops active
              </span>
            )}
          </div>

          {/* Connected stops pill bar */}
          {pathData.stops.length > 0 && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              overflowX: 'auto',
              paddingBottom: 10,
              marginBottom: 10,
              fontSize: '0.75rem'
            }}>
              {pathData.stops.map((stop, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <span style={{ color: '#475569' }}>→</span>}
                  <span style={{
                    padding: '3px 8px',
                    borderRadius: 6,
                    background: idx === 0 ? 'rgba(59,130,246,0.15)' : idx === pathData.stops.length - 1 ? 'rgba(236,72,153,0.15)' : 'rgba(255,255,255,0.06)',
                    color: idx === 0 ? '#3b82f6' : idx === pathData.stops.length - 1 ? '#ec4899' : '#e2e8f0',
                    fontWeight: 600,
                    whiteSpace: 'nowrap'
                  }}>
                    {stop}
                  </span>
                </React.Fragment>
              ))}
            </div>
          )}

          {/* Map Viewport Container */}
          <div style={{ flex: 1, borderRadius: 12, overflow: 'hidden', position: 'relative' }}>
            <BusMap
              buses={[]}
              selectedRoute={previewRoute}
            />
          </div>
        </div>
      </div>
    </div>
  );
}