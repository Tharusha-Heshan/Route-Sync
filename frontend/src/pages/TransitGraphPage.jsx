import React, { useEffect, useRef, useState, useCallback } from "react";
import AppTopbar from "@/components/layout/AppTopbar";
import { COLORS, FONT_STACK, MONO_STACK } from "@/lib/theme";
import { RefreshCw } from "lucide-react";
import "./TransitGraphPage.css";
import { getTransitGraph } from "@/api/graph";

export default function TransitGraphPage() {
  const canvasRef = useRef(null);

  const [graphData, setGraphData] = useState({ nodes: [], edges: [] });
  const [loading, setLoading] = useState(true);
  const [selectedNode, setSelectedNode] = useState(null);
  const [hoveredNode, setHoveredNode] = useState(null);

  // Fetch graph from backend
  const fetchGraph = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getTransitGraph();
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
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.parentElement.clientWidth;
    const height = canvas.parentElement.clientHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const positions = getNodePositions(graphData.nodes, width, height);

    // Walk distance is drawn as line style: same cell solid, one ring dashed, two rings dotted.
    const EDGE_STYLE = {
      0: { dash: [], width: 2 },
      1: { dash: [6, 4], width: 1.5 },
      2: { dash: [2, 4], width: 1.5 },
    };

    // 1. Edges
    graphData.edges.forEach((edge) => {
      const fromPos = positions.get(edge.fromRouteId);
      const toPos = positions.get(edge.toRouteId);
      if (!fromPos || !toPos) return;

      const isRelated =
        selectedNode &&
        (selectedNode.busId === edge.fromRouteId || selectedNode.busId === edge.toRouteId);
      const style = EDGE_STYLE[edge.distanceLevel] || EDGE_STYLE[2];

      const midX = (fromPos.x + toPos.x) / 2;
      const midY = (fromPos.y + toPos.y) / 2;
      const normalX = -(toPos.y - fromPos.y) * 0.12;
      const normalY = (toPos.x - fromPos.x) * 0.12;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(fromPos.x, fromPos.y);
      ctx.quadraticCurveTo(midX + normalX, midY + normalY, toPos.x, toPos.y);
      ctx.setLineDash(style.dash);
      ctx.lineCap = "round";
      ctx.strokeStyle = isRelated ? COLORS.accentStrong : selectedNode ? "rgba(43, 45, 66, 0.14)" : "rgba(43, 45, 66, 0.32)";
      ctx.lineWidth = isRelated ? style.width + 1 : style.width;
      ctx.stroke();
      ctx.restore();
    });

    // 2. Nodes drawn as route plates
    const roundRect = (x, y, w, h, r) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };

    graphData.nodes.forEach((node) => {
      const pos = positions.get(node.busId);
      if (!pos) return;

      const isSelected = selectedNode?.busId === node.busId;
      const isHovered = hoveredNode?.busId === node.busId;
      const label = String(node.routeNumber || "Bus");

      ctx.save();
      ctx.font = `500 14px ${MONO_STACK}`;
      const w = Math.max(48, ctx.measureText(label).width + 20);
      const h = 30;

      if (isSelected || isHovered) {
        roundRect(pos.x - w / 2 - 4, pos.y - h / 2 - 4, w + 8, h + 8, 8);
        ctx.fillStyle = isSelected ? "rgba(255, 159, 28, 0.22)" : "rgba(43, 45, 66, 0.08)";
        ctx.fill();
      }

      roundRect(pos.x - w / 2, pos.y - h / 2, w, h, 5);
      ctx.fillStyle = isSelected ? COLORS.accent : COLORS.ink;
      ctx.fill();

      ctx.fillStyle = isSelected ? COLORS.ink : COLORS.paper;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, pos.x, pos.y + 1);

      ctx.font = `400 12px ${FONT_STACK}`;
      ctx.fillStyle = isSelected ? COLORS.ink : COLORS.inkSecondary;
      ctx.fillText(`${node.originCity} → ${node.destinationCity}`, pos.x, pos.y + h / 2 + 16);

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
      canvas.clientWidth,
      canvas.clientHeight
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
    <div className="graph-shell">
      <AppTopbar title="Route graph">
        <button type="button" onClick={fetchGraph} className="ui-btn ui-btn--secondary ui-btn--sm">
          <RefreshCw size={14} className={loading ? "is-spinning" : ""} />
          Refresh
        </button>
      </AppTopbar>

      <div className="graph-body">
        <main className="graph-canvas-wrap">
          <canvas ref={canvasRef} onClick={handleCanvasClick} className="graph-canvas" />

          <div className="graph-overlay graph-overlay--stats ui-floating">
            <div className="graph-stat">
              <span className="ui-stat-label">Routes</span>
              <span className="graph-stat-value ui-num">{graphData.nodes?.length || 0}</span>
            </div>
            <div className="graph-stat">
              <span className="ui-stat-label">Transfers</span>
              <span className="graph-stat-value ui-num">{graphData.edges?.length || 0}</span>
            </div>
            <div className="graph-stat">
              <span className="ui-stat-label">H3 resolution</span>
              <span className="graph-stat-value ui-num">
                9 <small>· 175 m cells</small>
              </span>
            </div>
          </div>

          <div className="graph-overlay graph-overlay--legend ui-floating">
            <div className="ui-eyebrow">Walk between routes</div>
            <ul className="graph-legend">
              <li>
                <span className="graph-line is-d0" />
                Same cell, no walk
              </li>
              <li>
                <span className="graph-line is-d1" />
                Next cell, about 300 m
              </li>
              <li>
                <span className="graph-line is-d2" />
                Two cells, about 600 m
              </li>
            </ul>
          </div>

          {!loading && graphData.nodes.length === 0 && (
            <div className="graph-empty ui-empty">
              <strong>No routes in the graph yet</strong>
              <span>Register a bus or seed mock buses, then refresh</span>
            </div>
          )}
        </main>

        <aside className="graph-side">
          <div className="graph-side-section">
            <h2 className="ui-section-title">
              Routes <span className="ui-muted ui-num">{graphData.nodes.length}</span>
            </h2>
            <ul className="graph-route-list">
              {graphData.nodes.map((node) => {
                const isSelected = selectedNode?.busId === node.busId;
                return (
                  <li key={node.busId}>
                    <button
                      type="button"
                      onClick={() => setSelectedNode(node)}
                      className={`graph-route ${isSelected ? "is-selected" : ""}`}
                    >
                      <span className="ui-plate">{node.routeNumber}</span>
                      <span className="graph-route-text">
                        <span>
                          {node.originCity} → {node.destinationCity}
                        </span>
                        <span className="ui-mono ui-muted">{node.totalHexagons} cells</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {selectedNode && (
            <div className="graph-side-section">
              <h2 className="ui-section-title">
                Transfers from <span className="ui-plate ui-plate--sm">{selectedNode.routeNumber}</span>
              </h2>

              {selectedNodeTransfers.length > 0 ? (
                <ul className="graph-transfer-list">
                  {selectedNodeTransfers.map((edge, idx) => (
                    <li key={idx} className="graph-transfer">
                      <span className="ui-plate ui-plate--sm">{edge.toRouteNumber}</span>
                      <span className="graph-transfer-walk">
                        <span className={`graph-line is-d${edge.distanceLevel}`} />
                        {edge.distanceLevel === 0 ? "No walk" : edge.distanceLevel === 1 ? "About 300 m" : "About 600 m"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ui-section-hint">No other route comes within two cells of this one</p>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
