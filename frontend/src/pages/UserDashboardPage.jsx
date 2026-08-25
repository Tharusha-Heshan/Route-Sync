import React from "react";
import BusMap from "../components/BusMap";
import { useWebSocket } from "../hooks/useWebSocket";
import { useNavigate } from "react-router-dom";
import { Bus } from "lucide-react";

export default function UserDashboard() {
  const navigate = useNavigate();

  // Receive live bus updates
  const { buses } = useWebSocket();

  return (
    <div className="app-container">
      {/* Main Google Map */}
      <BusMap buses={buses} selectedRoute={null} />

      {/* Owner Portal Navigation */}
      <button
        onClick={() => navigate("/owner")}
        style={{
          position: "fixed",
          top: "76px",
          right: "24px",
          zIndex: 1100,
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "10px 16px",
          border: "1px solid rgba(255, 255, 255, 0.1)",
          borderRadius: "10px",
          background: "rgba(15, 23, 42, 0.85)",
          backdropFilter: "blur(12px)",
          color: "#f8fafc",
          fontSize: "0.85rem",
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        <Bus size={16} />
        Bus Owner Portal
      </button>
    </div>
  );
}
