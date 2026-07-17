// Code from: OwnerDashboardPage.jsx
import React, { useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import OwnerDashboard from '../components/OwnerDashboard';
import { ArrowLeft, Compass } from 'lucide-react';

export default function OwnerDashboardPage() {
  const navigate = useNavigate();
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const handleOwnerRegistered = useCallback((info) => {
    console.log('Bus registered/loaded:', info);
  }, []);

  const handleDataReset = useCallback(() => {
    setRefreshTrigger(prev => prev + 1);
  }, []);

  return (
    <div style={{
      minHeight: '100vh',
      background: 'radial-gradient(ellipse at 20% 20%, rgba(59,130,246,0.06) 0%, transparent 60%), #07090e',
      padding: '0',
      overflowY: 'auto'
    }}>
      {/* Top sticky nav bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '1rem 1.5rem',
        borderBottom: '1px solid rgba(255,255,255,0.05)',
        background: 'rgba(7,9,14,0.7)',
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
        >
          <ArrowLeft size={14} /> Passenger Map
        </button>
      </div>

      {/* Main content */}
      <div style={{ maxWidth: 520, margin: '2rem auto', padding: '0 1.25rem 3rem' }}>
        <OwnerDashboard
          key={refreshTrigger}
          onRegistered={handleOwnerRegistered}
          onDataDeleted={handleDataReset}
        />
      </div>
    </div>
  );
}