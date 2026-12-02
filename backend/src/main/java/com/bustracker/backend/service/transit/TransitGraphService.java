package com.bustracker.backend.service.transit;

import static com.bustracker.backend.service.transit.RouteGeometry.*;

import com.bustracker.backend.service.transit.model.RouteNode;
import com.bustracker.backend.service.transit.model.TransferEdge;

import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.entity.RouteWaypoint;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.util.PolylineDecoder;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.uber.h3core.H3Core;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class TransitGraphService {

    private static final Logger log = LoggerFactory.getLogger(TransitGraphService.class);
    public static final int H3_RESOLUTION = 9;

    private final BusRepository busRepository;
    private final ExpresswayIndex expresswayIndex;

    // Per-route "bus cannot stop here" flags (stored polyline order), keyed by the polyline list instance.
    private final Map<List<PolylineDecoder.LatLng>, boolean[]> noStopCache =
            Collections.synchronizedMap(new IdentityHashMap<>());
    // Per-route hex -> "every route vertex in this hex is a no-stop point", keyed by the polyline list instance.
    private final Map<List<PolylineDecoder.LatLng>, Map<String, Boolean>> restrictedHexCache =
            Collections.synchronizedMap(new IdentityHashMap<>());
    // Per-route hex -> vertex indices in (or near) that hex, keyed by the polyline list instance.
    private final Map<List<PolylineDecoder.LatLng>, Map<String, List<Integer>>> verticesNearHexCache =
            Collections.synchronizedMap(new IdentityHashMap<>());
    // Per-route H3 cell of every vertex, keyed by the polyline list instance.
    private final Map<List<PolylineDecoder.LatLng>, String[]> vertexCellCache =
            Collections.synchronizedMap(new IdentityHashMap<>());
    // Hex centroid -> on an expressway (depends only on the hex, so shared across routes).
    private final Map<String, Boolean> hexCentroidExpresswayCache = new ConcurrentHashMap<>();
    private final ObjectMapper objectMapper;
    private H3Core h3;

    // In-Memory Graph structures
    private final Map<String, RouteNode> nodes = new ConcurrentHashMap<>();
    private final Map<String, List<TransferEdge>> adjacencyList = new ConcurrentHashMap<>();

    // Inverted Index: Hexagon ID -> Map of (busId -> stopIndex)
    private final Map<String, Map<String, Integer>> hexToRouteIndex = new ConcurrentHashMap<>();

    private final String[] ROUTE_COLORS = {
            "#3b82f6", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#06b6d4", "#f97316"
    };

    public TransitGraphService(BusRepository busRepository, ExpresswayIndex expresswayIndex) {
        this.busRepository = busRepository;
        this.expresswayIndex = expresswayIndex;
        this.objectMapper = new ObjectMapper();
        try {
            this.h3 = H3Core.newInstance();
        } catch (IOException e) {
            log.error("Failed to initialize Uber H3Core", e);
        }
    }

    @PostConstruct
    public synchronized void initGraphFromDatabase() {
        log.info("[TransitGraph] Initializing Transit Graph from database...");
        long start = System.currentTimeMillis();
        List<Bus> allBuses = busRepository.findAll();
        // Index every route first, then build edges once (not once per bus).
        for (Bus bus : allBuses) {
            indexBusRoute(bus);
        }
        recomputeEdges();
        log.info("[TransitGraph] Built in {} ms.", System.currentTimeMillis() - start);
        log.info("[TransitGraph] Graph initialized with {} route nodes and {} transfer edges.",
                nodes.size(), getTotalEdgesCount());
    }

    public synchronized void addOrUpdateBusRoute(Bus bus) {
        RouteNode node = indexBusRoute(bus);
        if (node == null) return;

        // 3. Rebuild edges for this bus against all other nodes
        recomputeEdges();
        log.info("[TransitGraph] Added route {} ({}) with {} H3 cells, direction={}. Total edges now: {}",
                bus.getRouteNumber(), bus.getId(), node.getTotalHexagons(), node.getTravelDirection(), getTotalEdgesCount());
    }

    /** Adds/replaces the route node and its hex index entries. Does not rebuild edges. */
    private RouteNode indexBusRoute(Bus bus) {
        if (bus == null || bus.getId() == null) return null;

        List<String> cells = resolveH3Cells(bus);
        if (cells == null || cells.isEmpty()) {
            log.warn("[TransitGraph] No H3 cells could be resolved for bus: {}", bus.getId());
            return null;
        }

        // Save back into bus entity if missing
        if (bus.getH3Cells() == null || bus.getH3Cells().isBlank()) {
            try {
                bus.setH3Cells(objectMapper.writeValueAsString(cells));
                busRepository.save(bus);
            } catch (Exception e) {
                log.warn("[TransitGraph] Could not serialize h3Cells for bus {}: {}", bus.getId(), e.getMessage());
            }
        }

        // Ensure bus has valid travelDirection in DB
        if (bus.getTravelDirection() == null || bus.getTravelDirection().isBlank()) {
            bus.setTravelDirection("FORWARD");
            try {
                busRepository.save(bus);
            } catch (Exception ignored) {}
        }

        // 1. Remove previous entries for this bus if re-registering
        removeBusFromIndex(bus.getId());
        RouteNode previous = nodes.get(bus.getId());
        if (previous != null && previous.getPolylinePoints() != null) {
            noStopCache.remove(previous.getPolylinePoints());
            restrictedHexCache.remove(previous.getPolylinePoints());
            verticesNearHexCache.remove(previous.getPolylinePoints());
            vertexCellCache.remove(previous.getPolylinePoints());
        }

        int colorIdx = Math.abs(bus.getId().hashCode()) % ROUTE_COLORS.length;
        List<PolylineDecoder.LatLng> polyPoints = resolvePolylinePoints(bus);

        RouteNode node = RouteNode.builder()
                .busId(bus.getId())
                .routeNumber(bus.getRouteNumber() != null ? bus.getRouteNumber() : "Unknown")
                .plateNumber(bus.getPlateNumber())
                .busType(bus.getBusType())
                .originCity(bus.getOriginLocation() != null ? bus.getOriginLocation().getCityName() : "Origin")
                .destinationCity(bus.getDestinationLocation() != null ? bus.getDestinationLocation().getCityName() : "Destination")
                .color(ROUTE_COLORS[colorIdx])
                .totalHexagons(cells.size())
                .h3Cells(cells)
                .polylinePoints(polyPoints)
                .active(bus.isActive())
                .travelDirection(bus.getTravelDirection() != null ? bus.getTravelDirection() : "FORWARD")
                .build();

        nodes.put(bus.getId(), node);

        // 2. Index hexagons
        for (int i = 0; i < cells.size(); i++) {
            String hex = cells.get(i);
            hexToRouteIndex.computeIfAbsent(hex, k -> new ConcurrentHashMap<>()).put(bus.getId(), i);
        }
        return node;
    }

    public synchronized void rebuildGraph() {
        log.info("[TransitGraph] Rebuilding entire graph from database...");
        nodes.clear();
        hexToRouteIndex.clear();
        adjacencyList.clear();
        noStopCache.clear();
        restrictedHexCache.clear();
        verticesNearHexCache.clear();
        vertexCellCache.clear();
        initGraphFromDatabase();
    }

    public synchronized void removeBus(String busId) {
        if (busId == null) return;
        RouteNode removed = nodes.remove(busId);
        if (removed != null && removed.getPolylinePoints() != null) {
            noStopCache.remove(removed.getPolylinePoints());
            restrictedHexCache.remove(removed.getPolylinePoints());
            verticesNearHexCache.remove(removed.getPolylinePoints());
            vertexCellCache.remove(removed.getPolylinePoints());
        }
        removeBusFromIndex(busId);
        recomputeEdges();
    }

    private void removeBusFromIndex(String busId) {
        for (Map<String, Integer> routeMap : hexToRouteIndex.values()) {
            routeMap.remove(busId);
        }
        adjacencyList.remove(busId);
        for (List<TransferEdge> edges : adjacencyList.values()) {
            edges.removeIf(edge -> busId.equals(edge.getToRouteId()) || busId.equals(edge.getFromRouteId()));
        }
    }

    /**
     * Compute edges between all pairs of nodes based on distance levels 0, 1, 2.
     */
    private void recomputeEdges() {
        adjacencyList.clear();

        List<RouteNode> allNodes = new ArrayList<>(nodes.values());

        for (int i = 0; i < allNodes.size(); i++) {
            for (int j = 0; j < allNodes.size(); j++) {
                if (i == j) continue;

                RouteNode fromNode = allNodes.get(i);
                RouteNode toNode = allNodes.get(j);

                TransferEdge bestEdge = findBestTransfer(fromNode, toNode);
                if (bestEdge != null) {
                    adjacencyList.computeIfAbsent(fromNode.getBusId(), k -> new ArrayList<>()).add(bestEdge);
                }
            }
        }
    }

    /**
     * Finds the best transfer connection from Route A to Route B.
     * Checks dist = 0 first. If none, checks dist = 1. If none, checks dist = 2.
     */
    private TransferEdge findBestTransfer(RouteNode fromNode, RouteNode toNode) {
        if (h3 == null || fromNode.getH3Cells() == null || toNode.getH3Cells() == null) {
            return null;
        }

        Map<String, Integer> toCellIndexMap = new HashMap<>();
        for (int idx = 0; idx < toNode.getH3Cells().size(); idx++) {
            toCellIndexMap.put(toNode.getH3Cells().get(idx), idx);
        }

        // --- Check Level 0: Same Hexagon (0m walk) ---
        for (int fromIdx = 0; fromIdx < fromNode.getH3Cells().size(); fromIdx++) {
            String fromHex = fromNode.getH3Cells().get(fromIdx);
            if (isRestrictedExpresswayHex(fromNode, fromHex)) continue;

            if (toCellIndexMap.containsKey(fromHex)) {
                int toIdx = toCellIndexMap.get(fromHex);
                return TransferEdge.builder()
                        .fromRouteId(fromNode.getBusId())
                        .fromRouteNumber(fromNode.getRouteNumber())
                        .toRouteId(toNode.getBusId())
                        .toRouteNumber(toNode.getRouteNumber())
                        .distanceLevel(0)
                        .transferType("SAME_HEX")
                        .walkDistanceMeters(0)
                        .fromHex(fromHex)
                        .toHex(fromHex)
                        .fromIndex(fromIdx)
                        .toIndex(toIdx)
                        .build();
            }
        }

        // --- Check Level 1: Neighbor Ring 1 (~300m walk) ---
        for (int fromIdx = 0; fromIdx < fromNode.getH3Cells().size(); fromIdx++) {
            String fromHex = fromNode.getH3Cells().get(fromIdx);
            if (isRestrictedExpresswayHex(fromNode, fromHex)) continue;

            try {
                List<String> ring1 = h3.gridDisk(fromHex, 1);
                for (String neighbor : ring1) {
                    if (isRestrictedExpresswayHex(toNode, neighbor)) continue;
                    if (toCellIndexMap.containsKey(neighbor)) {
                        int toIdx = toCellIndexMap.get(neighbor);
                        return TransferEdge.builder()
                                .fromRouteId(fromNode.getBusId())
                                .fromRouteNumber(fromNode.getRouteNumber())
                                .toRouteId(toNode.getBusId())
                                .toRouteNumber(toNode.getRouteNumber())
                                .distanceLevel(1)
                                .transferType("NEIGHBOR_1")
                                .walkDistanceMeters(300)
                                .fromHex(fromHex)
                                .toHex(neighbor)
                                .fromIndex(fromIdx)
                                .toIndex(toIdx)
                                .build();
                    }
                }
            } catch (Exception ignored) {}
        }

        // --- Check Level 2: Neighbor Ring 2 (~600m walk) ---
        for (int fromIdx = 0; fromIdx < fromNode.getH3Cells().size(); fromIdx++) {
            String fromHex = fromNode.getH3Cells().get(fromIdx);
            if (isRestrictedExpresswayHex(fromNode, fromHex)) continue;

            try {
                List<String> ring2 = h3.gridDisk(fromHex, 2);
                for (String neighbor : ring2) {
                    if (isRestrictedExpresswayHex(toNode, neighbor)) continue;
                    if (toCellIndexMap.containsKey(neighbor)) {
                        int toIdx = toCellIndexMap.get(neighbor);
                        return TransferEdge.builder()
                                .fromRouteId(fromNode.getBusId())
                                .fromRouteNumber(fromNode.getRouteNumber())
                                .toRouteId(toNode.getBusId())
                                .toRouteNumber(toNode.getRouteNumber())
                                .distanceLevel(2)
                                .transferType("NEIGHBOR_2")
                                .walkDistanceMeters(600)
                                .fromHex(fromHex)
                                .toHex(neighbor)
                                .fromIndex(fromIdx)
                                .toIndex(toIdx)
                                .build();
                    }
                }
            } catch (Exception ignored) {}
        }

        return null;
    }

    /**
     * Resolves decoded Polyline LatLng points from bus entity:
     * 1. Decoded from routePolyline
     * 2. Fallback: origin, waypoints, destination
     */
    public List<PolylineDecoder.LatLng> resolvePolylinePoints(Bus bus) {
        if (bus == null) return Collections.emptyList();
        List<PolylineDecoder.LatLng> coords = new ArrayList<>();

        if (bus.getRoutePolyline() != null && !bus.getRoutePolyline().isBlank()) {
            String poly = bus.getRoutePolyline().trim();
            if (poly.startsWith("[") && poly.endsWith("]")) {
                try {
                    List<Map<String, Object>> pts = objectMapper.readValue(poly, new TypeReference<>() {});
                    for (Map<String, Object> p : pts) {
                        double lat = ((Number) p.getOrDefault("latitude", p.get("lat"))).doubleValue();
                        double lng = ((Number) p.getOrDefault("longitude", p.get("lng"))).doubleValue();
                        coords.add(new PolylineDecoder.LatLng(lat, lng));
                    }
                } catch (Exception ignored) {}
            } else {
                coords = PolylineDecoder.decode(poly);
            }
        }

        // Fallback to origin, destination & waypoints
        if (coords.isEmpty()) {
            if (bus.getOriginLocation() != null) {
                coords.add(new PolylineDecoder.LatLng(bus.getOriginLocation().getLatitude(), bus.getOriginLocation().getLongitude()));
            }
            if (bus.getWaypoints() != null) {
                for (RouteWaypoint wp : bus.getWaypoints()) {
                    if (wp.getLocation() != null) {
                        coords.add(new PolylineDecoder.LatLng(wp.getLocation().getLatitude(), wp.getLocation().getLongitude()));
                    }
                }
            }
            if (bus.getDestinationLocation() != null) {
                coords.add(new PolylineDecoder.LatLng(bus.getDestinationLocation().getLatitude(), bus.getDestinationLocation().getLongitude()));
            }
        }

        return coords;
    }

    /** H3 res-9 cells along an encoded road polyline, in route order (server-side, never from clients). */
    public List<String> computeH3Cells(String encodedPolyline) {
        if (encodedPolyline == null || encodedPolyline.isBlank()) return Collections.emptyList();
        return resolveH3Cells(new Bus(), PolylineDecoder.decode(encodedPolyline));
    }

    private List<String> resolveH3Cells(Bus bus) {
        return resolveH3Cells(bus, resolvePolylinePoints(bus));
    }

    private List<String> resolveH3Cells(Bus bus, List<PolylineDecoder.LatLng> coords) {
        if (bus.getH3Cells() != null && !bus.getH3Cells().isBlank()) {
            try {
                return objectMapper.readValue(bus.getH3Cells(), new TypeReference<List<String>>() {});
            } catch (Exception e) {
                log.warn("[TransitGraph] Could not parse existing h3Cells for bus {}: {}", bus.getId(), e.getMessage());
            }
        }

        if (h3 == null || coords == null) return Collections.emptyList();

        Set<String> cellSet = new LinkedHashSet<>();
        for (PolylineDecoder.LatLng pt : coords) {
            try {
                String cell = h3.latLngToCellAddress(pt.latitude(), pt.longitude(), H3_RESOLUTION);
                cellSet.add(cell);
            } catch (Exception ignored) {}
        }

        return new ArrayList<>(cellSet);
    }

    public Map<String, Object> getGraphData() {
        Map<String, Object> data = new HashMap<>();

        List<RouteNode> nodeList = new ArrayList<>(nodes.values());
        List<TransferEdge> allEdges = new ArrayList<>();
        for (List<TransferEdge> edges : adjacencyList.values()) {
            allEdges.addAll(edges);
        }

        data.put("nodes", nodeList);
        data.put("edges", allEdges);
        data.put("totalNodes", nodeList.size());
        data.put("totalEdges", allEdges.size());

        return data;
    }

    public int findClosestDownstreamVertex(List<PolylineDecoder.LatLng> poly, int startVertex, String travelDirection, double targetLat, double targetLng) {
        return findClosestDownstreamVertex(poly, startVertex, travelDirection, targetLat, targetLng, null);
    }

    public int findClosestDownstreamVertex(List<PolylineDecoder.LatLng> poly, int startVertex, String travelDirection, double targetLat, double targetLng, String targetHex) {
        if (poly == null || poly.isEmpty()) return -1;
        boolean isRev = "REVERSE".equalsIgnoreCase(travelDirection);

        // If target hex is specified, first search within candidate vertices in/near that target hexagon
        if (targetHex != null) {
            List<Integer> cand = getVerticesInOrNearHex(poly, targetHex);
            if (!cand.isEmpty()) {
                int bestHexV = -1;
                double minHexD = Double.MAX_VALUE;
                for (int v : cand) {
                    if (isRev ? v < startVertex : v > startVertex) {
                        double d = haversineMeters(targetLat, targetLng, poly.get(v).latitude(), poly.get(v).longitude());
                        if (d < minHexD) {
                            minHexD = d;
                            bestHexV = v;
                        }
                    }
                }
                if (bestHexV >= 0) {
                    return bestHexV;
                }
            }
        }

        int globalClosest = findClosestVertex(poly, targetLat, targetLng);
        if (globalClosest >= 0 && (isRev ? globalClosest < startVertex : globalClosest > startVertex)) {
            return globalClosest;
        }

        int best = -1;
        double minDist = Double.MAX_VALUE;
        if (isRev) {
            for (int i = startVertex - 1; i >= 0; i--) {
                double d = haversineMeters(targetLat, targetLng, poly.get(i).latitude(), poly.get(i).longitude());
                if (d < minDist) {
                    minDist = d;
                    best = i;
                }
            }
        } else {
            for (int i = startVertex + 1; i < poly.size(); i++) {
                double d = haversineMeters(targetLat, targetLng, poly.get(i).latitude(), poly.get(i).longitude());
                if (d < minDist) {
                    minDist = d;
                    best = i;
                }
            }
        }
        return best;
    }

    /**
     * Vertex indices of the route inside the hex (or near its centre if no vertex falls inside).
     * Cached per polyline: the planner asks this for the same route/hex pairs many times per search.
     * The returned list is shared and must not be modified.
     */
    public List<Integer> getVerticesInOrNearHex(List<PolylineDecoder.LatLng> poly, String hex) {
        if (poly == null || poly.isEmpty() || hex == null) return Collections.emptyList();
        Map<String, List<Integer>> perRoute = verticesNearHexCache.get(poly);
        if (perRoute == null) {
            if (verticesNearHexCache.size() > 1000) verticesNearHexCache.clear();
            perRoute = new ConcurrentHashMap<>();
            verticesNearHexCache.put(poly, perRoute);
        }
        List<Integer> cached = perRoute.get(hex);
        if (cached != null) return cached;
        List<Integer> computed = Collections.unmodifiableList(computeVerticesInOrNearHex(poly, hex));
        perRoute.put(hex, computed);
        return computed;
    }

    /** H3 cell of every vertex of the polyline (null where conversion failed), computed once per polyline. */
    private String[] vertexCells(List<PolylineDecoder.LatLng> poly) {
        String[] cells = vertexCellCache.get(poly);
        if (cells != null) return cells;
        if (vertexCellCache.size() > 1000) vertexCellCache.clear();
        cells = new String[poly.size()];
        for (int i = 0; i < poly.size(); i++) {
            PolylineDecoder.LatLng pt = poly.get(i);
            try {
                cells[i] = h3.latLngToCellAddress(pt.latitude(), pt.longitude(), H3_RESOLUTION);
            } catch (Exception ignored) {}
        }
        vertexCellCache.put(poly, cells);
        return cells;
    }

    private List<Integer> computeVerticesInOrNearHex(List<PolylineDecoder.LatLng> poly, String hex) {
        List<Integer> cand = new ArrayList<>();

        com.uber.h3core.util.LatLng hexCentroid = null;
        try {
            hexCentroid = h3.cellToLatLng(hex);
        } catch (Exception ignored) {}

        String[] cells = vertexCells(poly);
        for (int i = 0; i < cells.length; i++) {
            if (hex.equals(cells[i])) {
                cand.add(i);
            }
        }

        // Fallback: if polyline vertices skipped across hexagon boundaries, pick vertices within 250m of centroid
        if (cand.isEmpty() && hexCentroid != null) {
            double minDist = Double.MAX_VALUE;
            int best = -1;
            for (int i = 0; i < poly.size(); i++) {
                double d = haversineMeters(poly.get(i).latitude(), poly.get(i).longitude(), hexCentroid.lat, hexCentroid.lng);
                if (d < 250) {
                    cand.add(i);
                }
                if (d < minDist) {
                    minDist = d;
                    best = i;
                }
            }
            if (cand.isEmpty() && best != -1 && minDist < 500) {
                cand.add(best);
            }
        }

        return cand;
    }

    public List<PolylineDecoder.LatLng> resolvePolylinePointsForNode(RouteNode node) {
        if (node.getPolylinePoints() != null && !node.getPolylinePoints().isEmpty()) {
            return node.getPolylinePoints();
        }
        Bus busEntity = busRepository.findById(node.getBusId()).orElse(null);
        return resolvePolylinePoints(busEntity);
    }

    public Map<String, Integer> getDiskLevels(String centerHex, int maxRing) {
        Map<String, Integer> ringMap = new HashMap<>();
        try {
            List<List<String>> rings = h3.gridDiskDistances(centerHex, maxRing);
            for (int lvl = 0; lvl < rings.size(); lvl++) {
                for (String hex : rings.get(lvl)) {
                    ringMap.putIfAbsent(hex, lvl);
                }
            }
        } catch (Exception e) {
            log.warn("[TransitGraph] Error generating gridDiskDistances: {}", e.getMessage());
        }
        return ringMap;
    }

    private int getTotalEdgesCount() {
        int count = 0;
        for (List<TransferEdge> edges : adjacencyList.values()) {
            count += edges.size();
        }
        return count;
    }

    // =========================================================================
    // EXPRESSWAYS: BUSES CANNOT STOP BETWEEN ENTERING AND LEAVING
    // Geometry and rules live in ExpresswayIndex (OpenStreetMap motorway data).
    // =========================================================================

    /** No-stop flags for a route, cached per polyline instance. Stored (forward) order. */
    private boolean[] noStopFlags(List<PolylineDecoder.LatLng> polyPoints) {
        if (polyPoints == null) return new boolean[0];
        // Node polylines are long-lived; ad-hoc decoded copies are not, so keep the cache bounded.
        if (noStopCache.size() > 1000) noStopCache.clear();
        return noStopCache.computeIfAbsent(polyPoints, expresswayIndex::noStopFlags);
    }

    /**
     * True when a bus cannot pick up or drop off at this vertex because it is on an expressway
     * or ramp (including official exits the bus drives straight past).
     */
    public boolean isRestrictedExpresswayVertex(List<PolylineDecoder.LatLng> polyPoints, int vertexIndex, String travelDirection) {
        if (polyPoints == null || vertexIndex < 0 || vertexIndex >= polyPoints.size()) {
            return false;
        }
        return noStopFlags(polyPoints)[vertexIndex];
    }

    /**
     * True when every point of this route inside the hexagon is a no-stop point.
     * If the route has no vertex inside the hex, fall back to the hex centre.
     */
    private boolean isRestrictedExpresswayHex(RouteNode node, String hex) {
        if (hex == null || h3 == null || node == null) return false;
        List<PolylineDecoder.LatLng> poly = node.getPolylinePoints();
        try {
            if (poly != null && !poly.isEmpty()) {
                Boolean restricted = restrictedHexMap(poly).get(hex);
                if (restricted != null) return restricted;
            }
            return hexCentroidExpresswayCache.computeIfAbsent(hex, h -> {
                com.uber.h3core.util.LatLng centroid = h3.cellToLatLng(h);
                return expresswayIndex.isOnExpressway(centroid.lat, centroid.lng);
            });
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * hex -> true when every vertex of the route inside that hex is a no-stop point.
     * Computed once per polyline so lookups don't re-run H3 over the whole route.
     */
    private Map<String, Boolean> restrictedHexMap(List<PolylineDecoder.LatLng> poly) {
        Map<String, Boolean> cached = restrictedHexCache.get(poly);
        if (cached != null) return cached;
        if (restrictedHexCache.size() > 1000) restrictedHexCache.clear();

        boolean[] flags = noStopFlags(poly);
        Map<String, Boolean> map = new HashMap<>();
        String[] cells = vertexCells(poly);
        for (int i = 0; i < cells.length; i++) {
            String cell = cells[i];
            if (cell == null) continue;
            boolean noStop = i < flags.length && flags[i];
            map.merge(cell, noStop, Boolean::logicalAnd);
        }
        restrictedHexCache.put(poly, map);
        return map;
    }

    /**
     * Inclusive [start, end] vertex ranges of a bus's stored route polyline where it cannot stop.
     * Indices refer to the stored (FORWARD) polyline order.
     */
    public List<int[]> getNoStopRanges(String busId) {
        RouteNode node = busId == null ? null : nodes.get(busId);
        if (node == null || node.getPolylinePoints() == null) return Collections.emptyList();
        return ExpresswayIndex.toRanges(noStopFlags(node.getPolylinePoints()));
    }

    /** Number of points in the polyline the ranges refer to, so clients can check they decoded the same path. */
    public int getRoutePointCount(String busId) {
        RouteNode node = busId == null ? null : nodes.get(busId);
        return node == null || node.getPolylinePoints() == null ? 0 : node.getPolylinePoints().size();
    }

    /** Live, read-only view of the route nodes, for the planners. */
    public Map<String, RouteNode> nodesView() {
        return java.util.Collections.unmodifiableMap(nodes);
    }

    public H3Core h3() {
        return h3;
    }
}
