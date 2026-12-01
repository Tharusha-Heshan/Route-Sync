// Code from: App.jsx
// Where to update: Replace the entire contents of src/App.jsx

import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import UserDashboard from './pages/UserDashboardPage';
import OwnerDashboardPage from './pages/OwnerDashboardPage';
import TransitGraphPage from './pages/TransitGraphPage';
import MockBusStudioPage from './pages/MockBusStudioPage';

export default function App() {
  return (
    <Router>
      <Routes>
        {/* Passenger view scales natively at the root path */}
        <Route path="/" element={<UserDashboard />} />
        
        {/* Clean, completely independent dashboard page path for the bus operators */}
        <Route path="/owner" element={<OwnerDashboardPage />} />
        
        {/* Mock Bus Studio for creating custom corridors and interactive pin testing */}
        <Route path="/mock-buses" element={<MockBusStudioPage />} />
        
        {/* Development visual explorer for the H3 transit routing graph */}
        <Route path="/graph" element={<TransitGraphPage />} />
        
        {/* Catch-all fallback redirect to prevent broken pages */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}