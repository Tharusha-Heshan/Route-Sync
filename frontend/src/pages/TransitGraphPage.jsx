import React, { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  RefreshCw,
  GitFork,
  Hexagon,
  Layers,
  MapPin,
  Footprints,
  Compass,
} from "lucide-react";
import "./TransitGraphPage.css";

export default function TransitGraphPage() {
  const navigate = useNavigate();
  const canvasRef = useRef(null);

  const [graphData, setGraphData] = useState({ nodes: [], edges: [] });
  const [loading, setLoading] = useState(true);
  const [selectedNode, setSelectedNode] = useState(null);
  const [hoveredNode, setHoveredNode] = useState(null);

  // Fetch graph from backend
  const fetchGraph = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/graph");
      if (res.ok) {
        const data = await res.json();
        setGraphData(data);
        if (data.nodes && data.nodes.length > 0 && !selectedNode) {
          setSelectedNode(data.nodes[0]);
        }
      }
    } catch (err) {
      console.error("Failed to fetch transit graph:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedNode]);

  useEffect(() => {
    fetchGraph();
  }, [fetchGraph]);

  // Canvas Node Position calculations
  const getNodePositions = useCallback((nodes, width, height) => {
    const positions = new Map();
    const count = nodes.length;
    if (count === 0) return positions;

    const centerX = width / 2;
    const centerY = height / 2;
    const radius = Math.min(width, height) * 0.35;

    nodes.forEach((node, idx) => {
      // Circular layout
      const angle = (idx / count) * 2 * Math.PI - Math.PI / 2;
      const x = centerX + radius * Math.cos(angle);
      const y = centerY + radius * Math.sin(angle);
      positions.set(node.busId, { x, y, radius: 28 });
    });

    return positions;
  }, []);

  // Render Canvas Graph
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    const width = (canvas.width = canvas.parentElement.clientWidth);
    const height = (canvas.height = canvas.parentElement.clientHeight);

    ctx.clearRect(0, 0, width, height);

    const positions = getNodePositions(graphData.nodes, width, height);

    // 1. Draw Edges (Transfers)
    graphData.edges.forEach((edge) => {
      const fromPos = positions.get(edge.fromRouteId);
      const toPos = positions.get(edge.toRouteId);
      if (!fromPos || !toPos) return;

      const isRelated =
        selectedNode &&
        (selectedNode.busId === edge.fromRouteId ||
          selectedNode.busId === edge.toRouteId);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(fromPos.x, fromPos.y);

      // Slight curve between nodes
      const midX = (fromPos.x + toPos.x) / 2;
      const midY = (fromPos.y + toPos.y) / 2;
      const dx = toPos.x - fromPos.x;
      const dy = toPos.y - fromPos.y;
      const normalX = -dy * 0.12;
      const normalY = dx * 0.12;
      ctx.quadraticCurveTo(midX + normalX, midY + normalY, toPos.x, toPos.y);

      // Edge coloring by distance level
      if (edge.distanceLevel === 0) {
        ctx.strokeStyle = isRelated ? "#10b981" : "rgba(16, 185, 129, 0.4)";
        ctx.lineWidth = isRelated ? 3 : 1.5;
      } else if (edge.distanceLevel === 1) {
        ctx.strokeStyle = isRelated ? "#facc15" : "rgba(250, 204, 21, 0.4)";
        ctx.lineWidth = isRelated ? 2.5 : 1.2;
      } else {
        ctx.strokeStyle = isRelated ? "#ec4899" : "rgba(236, 72, 153, 0.4)";
        ctx.lineWidth = isRelated ? 2 : 1;
      }

      ctx.stroke();

      // Draw walk badge on line midpoint if selected
      if (isRelated) {
        const badgeX = midX + normalX * 0.5;
        const badgeY = midY + normalY * 0.5;
        ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, 12, 0, 2 * Math.PI);
        ctx.fill();
        ctx.strokeStyle = ctx.strokeStyle;
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 9px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`${edge.distanceLevel}d`, badgeX, badgeY);
      }

      ctx.restore();
    });

    // 2. Draw Nodes (Routes)
    graphData.nodes.forEach((node) => {
      const pos = positions.get(node.busId);
      if (!pos) return;

      const isSelected = selectedNode?.busId === node.busId;
      const isHovered = hoveredNode?.busId === node.busId;

      ctx.save();

      // Outer glow if selected
      if (isSelected || isHovered) {
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, pos.radius + 8, 0, 2 * Math.PI);
        ctx.fillStyle = `${node.color || "#3b82f6"}33`;
        ctx.fill();
      }

      // Main Node Circle
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, pos.radius, 0, 2 * Math.PI);
      ctx.fillStyle = node.color || "#3b82f6";
      ctx.fill();
      ctx.strokeStyle = isSelected ? "#ffffff" : "rgba(255, 255, 255, 0.3)";
      ctx.lineWidth = isSelected ? 3 : 1.5;
      ctx.stroke();

      // Route Number text
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 13px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(node.routeNumber || "Bus", pos.x, pos.y - 4);

      // Total Hexagons pill below number
      ctx.font = "9px sans-serif";
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.fillText(`${node.totalHexagons || 0}⬡`, pos.x, pos.y + 10);

      // Route Label below circle
      ctx.font = "11px sans-serif";
      ctx.fillStyle = isSelected ? "#ffffff" : "#94a3b8";
      ctx.fillText(
        `${node.originCity} → ${node.destinationCity}`,
        pos.x,
        pos.y + pos.radius + 16
      );

      ctx.restore();
    });
  }, [graphData, selectedNode, hoveredNode, getNodePositions]);

  // Click on canvas to select node
  const handleCanvasClick = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const positions = getNodePositions(
      graphData.nodes,
      canvas.width,
      canvas.height
    );

    for (const node of graphData.nodes) {
      const pos = positions.get(node.busId);
      if (pos) {
        const dist = Math.hypot(pos.x - x, pos.y - y);
        if (dist <= pos.radius + 5) {
          setSelectedNode(node);
          return;
        }
      }
    }
  };

  // Connected edges for the selected node
  const selectedNodeTransfers = graphData.edges.filter(
    (e) => e.fromRouteId === selectedNode?.busId
  );

  return (
    <div className="graph-page-container">
      {/* NAVIGATION */}
      <div className="graph-nav-bar">
        <div className="graph-nav-left">
          <button
            type="button"
            onClick={() => navigate("/owner")}
            className="graph-action-btn"
          >
            <ArrowLeft size={14} />
            Owner Dashboard
          </button>

          <div className="graph-logo-badge">
            <Compass size={18} color="#facc15" />
            <span>Route-Sync Transit Graph Explorer</span>
            <span className="graph-tag">H3 Visualizer</span>
          </div>
        </div>

        <div className="graph-nav-right">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="graph-action-btn"
          >
            Passenger Map
          </button>

          <button
            type="button"
            onClick={fetchGraph}
            className="graph-action-btn refresh"
          >
            <RefreshCw
              size={13}
              style={{ animation: loading ? "spin 1s linear infinite" : "none" }}
            />
            Refresh Graph
          </button>
        </div>
      </div>

      {/* MAIN LAYOUT */}
      <div className="graph-content-layout">
        {/* CANVAS VIEWPORT */}
        <div className="graph-viewport-area">
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            className="graph-canvas-element"
          />

          {/* LEGEND OVERLAY */}
          <div className="graph-legend-card">
            <div className="legend-title">Transfer Connections</div>
            <div className="legend-items">
              <div className="legend-row">
                <span className="legend-indicator dist0" />
                <span>dist = 0 (Same Hex / 0m walk)</span>
              </div>
              <div className="legend-row">
                <span className="legend-indicator dist1" />
                <span>dist = 1 (Neighbor Hex / ~300m walk)</span>
              </div>
              <div className="legend-row">
                <span className="legend-indicator dist2" />
                <span>dist = 2 (2 Rings / ~600m walk)</span>
              </div>
            </div>
          </div>

          {/* HUD BAR */}
          <div className="graph-stats-hud">
            <div className="graph-hud-pill">
              <Layers size={14} color="#60a5fa" />
              <span>
                Total Routes: <strong>{graphData.nodes?.length || 0}</strong>
              </span>
            </div>
            <div className="graph-hud-pill">
              <GitFork size={14} color="#10b981" />
              <span>
                Transfer Edges: <strong>{graphData.edges?.length || 0}</strong>
              </span>
            </div>
            <div className="graph-hud-pill">
              <Hexagon size={14} color="#facc15" />
              <span>H3 Resolution: <strong>9 (~175m)</strong></span>
            </div>
          </div>
        </div>

        {/* SIDEBAR INSPECTOR */}
        <div className="graph-sidebar-inspector">
          <div className="sidebar-heading">
            <GitFork size={15} color="#3b82f6" />
            <span>Active Bus Routes</span>
          </div>

          <div className="sidebar-routes-list">
            {graphData.nodes.map((node) => {
              const isSelected = selectedNode?.busId === node.busId;
              return (
                <div
                  key={node.busId}
                  onClick={() => setSelectedNode(node)}
                  className={`sidebar-route-item ${isSelected ? "selected" : ""}`}
                >
                  <div className="route-item-header">
                    <span
                      className="route-pill-badge"
                      style={{ background: node.color || "#3b82f6" }}
                    >
                      Route {node.routeNumber}
                    </span>
                    <span className="route-hex-count">
                      {node.totalHexagons} Hexagons
                    </span>
                  </div>
                  <div className="route-item-terminals">
                    {node.originCity} ➔ {node.destinationCity}
                  </div>
                </div>
              );
            })}
          </div>

          {/* SELECTED ROUTE DETAILS */}
          {selectedNode && (
            <div className="route-detail-box">
              <div className="sidebar-heading">
                <Compass size={15} color="#facc15" />
                <span>Route {selectedNode.routeNumber} Transfers</span>
              </div>

              <div style={{ fontSize: "0.82rem", color: "#cbd5e1" }}>
                Connects to <strong>{selectedNodeTransfers.length}</strong> other
                routes:
              </div>

              {selectedNodeTransfers.length > 0 ? (
                <div className="transfers-sublist">
                  {selectedNodeTransfers.map((edge, idx) => (
                    <div key={idx} className="transfer-pill">
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontWeight: 600 }}>
                          ➔ Route {edge.toRouteNumber}
                        </span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span
                          className={`transfer-badge dist${edge.distanceLevel}`}
                        >
                          {edge.distanceLevel === 0
                            ? "Direct (0m)"
                            : edge.distanceLevel === 1
                            ? "Walk ~300m"
                            : "Walk ~600m"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                  No transfer intersections found within 2 rings.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
