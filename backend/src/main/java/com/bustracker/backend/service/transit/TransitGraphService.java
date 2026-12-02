package com.bustracker.backend.service.transit;

import com.bustracker.backend.dto.response.DirectRouteOption;
import com.bustracker.backend.dto.response.JourneyLeg;
import com.bustracker.backend.dto.response.JourneyPlan;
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
    private static final int H3_RESOLUTION = 9;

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

    /**
     * Phase 1: Smart Direct Bus Route Matcher
     * Finds and ranks all direct bus routes that can take the passenger from origin to destination
     * within walking distance tiers (dist 0 = ~175m, dist 1 = ~350m, dist 2 = ~650m).
     */
    public List<DirectRouteOption> findDirectRoutes(double originLat, double originLng, double destLat, double destLng) {
        List<DirectRouteOption> matches = new ArrayList<>();
        if (h3 == null || nodes.isEmpty()) {
            return matches;
        }

        String originHex;
        String destHex;
        try {
            originHex = h3.latLngToCellAddress(originLat, originLng, H3_RESOLUTION);
            destHex = h3.latLngToCellAddress(destLat, destLng, H3_RESOLUTION);
        } catch (Exception e) {
            log.error("[TransitGraph] Invalid coordinates for direct journey search", e);
            return matches;
        }

        // 1. Build concentric rings for Origin (Pickup) and Destination (Drop-off)
        // Level 0: 0m, Level 1: ~300m, Level 2: ~600m
        Map<String, Integer> originRings = new HashMap<>();
        Map<String, Integer> destRings = new HashMap<>();

        try {
            List<List<String>> origRingsList = h3.gridDiskDistances(originHex, 2);
            for (int lvl = 0; lvl < origRingsList.size(); lvl++) {
                for (String hex : origRingsList.get(lvl)) {
                    originRings.putIfAbsent(hex, lvl);
                }
            }

            List<List<String>> destRingsList = h3.gridDiskDistances(destHex, 2);
            for (int lvl = 0; lvl < destRingsList.size(); lvl++) {
                for (String hex : destRingsList.get(lvl)) {
                    destRings.putIfAbsent(hex, lvl);
                }
            }
        } catch (Exception e) {
            log.error("[TransitGraph] Failed to generate grid disks for journey search", e);
            return matches;
        }

        // 2. Scan all routes in memory
        for (RouteNode node : nodes.values()) {
            List<String> routeCells = node.getH3Cells();
            if (routeCells == null || routeCells.isEmpty()) continue;

            // Collect all candidate matching cell indices for origin and destination
            List<Integer> originMatches = new ArrayList<>();
            List<Integer> destMatches = new ArrayList<>();

            for (int i = 0; i < routeCells.size(); i++) {
                String cell = routeCells.get(i);
                if (originRings.containsKey(cell)) {
                    originMatches.add(i);
                }
                if (destRings.containsKey(cell)) {
                    destMatches.add(i);
                }
            }

            if (originMatches.isEmpty() || destMatches.isEmpty()) {
                continue;
            }

            // Find best pair for FORWARD (p < d)
            int bestForwardP = -1, bestForwardD = -1, bestForwardWalk = Integer.MAX_VALUE;
            int bestFwdPLvl = 99, bestFwdDLvl = 99;
            String bestFwdPHex = null, bestFwdDHex = null;

            for (int p : originMatches) {
                String pHex = routeCells.get(p);
                int pLvl = originRings.get(pHex);
                for (int d : destMatches) {
                    if (p < d) {
                        String dHex = routeCells.get(d);
                        int dLvl = destRings.get(dHex);
                        int score = pLvl * 300 + dLvl * 300 + (d - p);
                        if (score < bestForwardWalk) {
                            bestForwardWalk = score;
                            bestForwardP = p;
                            bestForwardD = d;
                            bestFwdPLvl = pLvl;
                            bestFwdDLvl = dLvl;
                            bestFwdPHex = pHex;
                            bestFwdDHex = dHex;
                        }
                    }
                }
            }

            // Find best pair for REVERSE (p > d) (return trips)
            int bestReverseP = -1, bestReverseD = -1, bestReverseWalk = Integer.MAX_VALUE;
            int bestRevPLvl = 99, bestRevDLvl = 99;
            String bestRevPHex = null, bestRevDHex = null;

            for (int p : originMatches) {
                String pHex = routeCells.get(p);
                int pLvl = originRings.get(pHex);
                for (int d : destMatches) {
                    if (p > d) {
                        String dHex = routeCells.get(d);
                        int dLvl = destRings.get(dHex);
                        int score = pLvl * 300 + dLvl * 300 + (p - d);
                        if (score < bestReverseWalk) {
                            bestReverseWalk = score;
                            bestReverseP = p;
                            bestReverseD = d;
                            bestRevPLvl = pLvl;
                            bestRevDLvl = dLvl;
                            bestRevPHex = pHex;
                            bestRevDHex = dHex;
                        }
                    }
                }
            }

            boolean hasForward = bestForwardP != -1 && bestForwardD != -1;
            boolean hasReverse = bestReverseP != -1 && bestReverseD != -1;

            if (!hasForward && !hasReverse) {
                continue;
            }

            // Strictly follow the vehicle's assigned travelDirection
            String busDir = node.getTravelDirection() != null ? node.getTravelDirection() : "FORWARD";
            boolean isReverse = "REVERSE".equalsIgnoreCase(busDir);

            int bestP, bestD, pLvl, dLvl;
            String matchedPickupHex, matchedDropoffHex;

            if (isReverse) {
                if (!hasReverse) continue;
                bestP = bestReverseP;
                bestD = bestReverseD;
                pLvl = bestRevPLvl;
                dLvl = bestRevDLvl;
                matchedPickupHex = bestRevPHex;
                matchedDropoffHex = bestRevDHex;
            } else {
                if (!hasForward) continue;
                bestP = bestForwardP;
                bestD = bestForwardD;
                pLvl = bestFwdPLvl;
                dLvl = bestFwdDLvl;
                matchedPickupHex = bestFwdPHex;
                matchedDropoffHex = bestFwdDHex;
            }

            // 3. Resolve exact asphalt Road Projection details from polyline
            Bus busEntity = busRepository.findById(node.getBusId()).orElse(null);
            List<PolylineDecoder.LatLng> polyPoints = node.getPolylinePoints();
            if (polyPoints == null || polyPoints.isEmpty()) {
                if (busEntity != null) {
                    polyPoints = resolvePolylinePoints(busEntity);
                }
            }

            int bestBoardIndex = -1;
            int bestAlightIndex = -1;
            double boardLat = originLat;
            double boardLng = originLng;
            double alightLat = destLat;
            double alightLng = destLng;
            int pickupWalkMeters = 0;
            int dropoffWalkMeters = 0;

            if (polyPoints != null && !polyPoints.isEmpty()) {
                // Constrain boarding vertex search to matched pickup hex or fallback globally
                List<Integer> candBoard = getVerticesInOrNearHex(polyPoints, matchedPickupHex);
                double minBoardDist = Double.MAX_VALUE;
                if (!candBoard.isEmpty()) {
                    for (int i : candBoard) {
                        PolylineDecoder.LatLng pt = polyPoints.get(i);
                        double dist = haversineMeters(originLat, originLng, pt.latitude(), pt.longitude());
                        if (dist < minBoardDist) {
                            minBoardDist = dist;
                            bestBoardIndex = i;
                        }
                    }
                } else {
                    for (int i = 0; i < polyPoints.size(); i++) {
                        PolylineDecoder.LatLng pt = polyPoints.get(i);
                        double dist = haversineMeters(originLat, originLng, pt.latitude(), pt.longitude());
                        if (dist < minBoardDist) {
                            minBoardDist = dist;
                            bestBoardIndex = i;
                        }
                    }
                }

                // Constrain alight vertex search to matched dropoff hex and ensure downstream
                List<Integer> candAlight = getVerticesInOrNearHex(polyPoints, matchedDropoffHex);
                double minAlightDist = Double.MAX_VALUE;
                if (!candAlight.isEmpty()) {
                    for (int i : candAlight) {
                        if (bestBoardIndex >= 0 && !isDownstreamVertex(busDir, bestBoardIndex, i)) continue;
                        PolylineDecoder.LatLng pt = polyPoints.get(i);
                        double dist = haversineMeters(destLat, destLng, pt.latitude(), pt.longitude());
                        if (dist < minAlightDist) {
                            minAlightDist = dist;
                            bestAlightIndex = i;
                        }
                    }
                }
                if (bestAlightIndex < 0 && bestBoardIndex >= 0) {
                    bestAlightIndex = findClosestDownstreamVertex(polyPoints, bestBoardIndex, busDir, destLat, destLng, matchedDropoffHex);
                    if (bestAlightIndex >= 0) {
                        PolylineDecoder.LatLng pt = polyPoints.get(bestAlightIndex);
                        minAlightDist = haversineMeters(destLat, destLng, pt.latitude(), pt.longitude());
                    }
                }

                if (bestBoardIndex >= 0 && bestAlightIndex >= 0) {
                    if (isRestrictedExpresswayVertex(polyPoints, bestBoardIndex, busDir) ||
                        isRestrictedExpresswayVertex(polyPoints, bestAlightIndex, busDir)) {
                        continue; // Cannot board or alight on expressway mainline
                    }

                    PolylineDecoder.LatLng bPt = polyPoints.get(bestBoardIndex);
                    PolylineDecoder.LatLng aPt = polyPoints.get(bestAlightIndex);
                    boardLat = bPt.latitude();
                    boardLng = bPt.longitude();
                    pickupWalkMeters = (int) Math.round(minBoardDist);
                    alightLat = aPt.latitude();
                    alightLng = aPt.longitude();
                    dropoffWalkMeters = (int) Math.round(minAlightDist);
                } else {
                    continue; // Incompatible with downstream travel direction
                }
            } else {
                // Fallback to hex centroids if polyline is not available
                try {
                    com.uber.h3core.util.LatLng pCoord = h3.cellToLatLng(matchedPickupHex);
                    boardLat = pCoord.lat;
                    boardLng = pCoord.lng;

                    com.uber.h3core.util.LatLng dCoord = h3.cellToLatLng(matchedDropoffHex);
                    alightLat = dCoord.lat;
                    alightLng = dCoord.lng;
                } catch (Exception ignored) {}
                pickupWalkMeters = (int) Math.round(haversineMeters(originLat, originLng, boardLat, boardLng));
                dropoffWalkMeters = (int) Math.round(haversineMeters(alightLat, alightLng, destLat, destLng));
                bestBoardIndex = bestP;
                bestAlightIndex = bestD;
            }

            // Invariant: bestBoardIndex and bestAlightIndex must move downstream along the bus's active direction
            if (!isDownstreamVertex(busDir, bestBoardIndex, bestAlightIndex)) {
                continue;
            }

            int totalWalk = pickupWalkMeters + dropoffWalkMeters;
            int rideStops = Math.abs(bestD - bestP);

            // Compute ride distance in km along the road polyline
            double rideKm = 0.0;
            if (polyPoints != null && polyPoints.size() > 1 && bestBoardIndex >= 0 && bestAlightIndex >= 0) {
                int startIdx = Math.min(bestBoardIndex, bestAlightIndex);
                int endIdx = Math.max(bestBoardIndex, bestAlightIndex);
                double segmentMeters = 0.0;
                for (int k = startIdx; k < endIdx; k++) {
                    segmentMeters += haversineMeters(
                            polyPoints.get(k).latitude(), polyPoints.get(k).longitude(),
                            polyPoints.get(k + 1).latitude(), polyPoints.get(k + 1).longitude()
                    );
                }
                rideKm = Math.round((segmentMeters / 1000.0) * 10.0) / 10.0;
            }

            // Direction strictly corresponds to the vehicle's assigned travelDirection
            String travelDirection = busDir;
            String originCity = "REVERSE".equalsIgnoreCase(travelDirection) ? node.getDestinationCity() : node.getOriginCity();
            String destinationCity = "REVERSE".equalsIgnoreCase(travelDirection) ? node.getOriginCity() : node.getDestinationCity();

            String boardName = findRoadPointName(busEntity, boardLat, boardLng, node.getRouteNumber(), "Boarding Point");
            String alightName = findRoadPointName(busEntity, alightLat, alightLng, node.getRouteNumber(), "Drop-off Point");

            String polyline = (busEntity != null) ? busEntity.getRoutePolyline() : null;
            int totalPoints = (polyPoints != null) ? polyPoints.size() : node.getTotalHexagons();

            DirectRouteOption option = DirectRouteOption.builder()
                    .busId(node.getBusId())
                    .routeNumber(node.getRouteNumber())
                    .plateNumber(node.getPlateNumber())
                    .busType(node.getBusType())
                    .originCity(originCity)
                    .destinationCity(destinationCity)
                    .color(node.getColor())
                    .boardStopName(boardName)
                    .boardStopLat(boardLat)
                    .boardStopLng(boardLng)
                    .pickupWalkMeters(pickupWalkMeters)
                    .pickupDistanceLevel(pLvl)
                    .pickupHex(matchedPickupHex)
                    .alightStopName(alightName)
                    .alightStopLat(alightLat)
                    .alightStopLng(alightLng)
                    .dropoffWalkMeters(dropoffWalkMeters)
                    .dropoffDistanceLevel(dLvl)
                    .dropoffHex(matchedDropoffHex)
                    .totalWalkMeters(totalWalk)
                    .totalRideStops(rideStops)
                    .hasLiveBus(node.isActive())
                    .travelDirection(travelDirection)
                    .boardPolylineIndex(bestBoardIndex)
                    .alightPolylineIndex(bestAlightIndex)
                    .totalPolylinePoints(totalPoints)
                    .rideDistanceKm(rideKm)
                    .routePolyline(polyline)
                    .build();

            matches.add(option);
        }

        // 4. Rank options: Lowest total walk distance first, preferring active live buses
        matches.sort((a, b) -> {
            int scoreA = a.getTotalWalkMeters() + (a.isHasLiveBus() ? 0 : 400);
            int scoreB = b.getTotalWalkMeters() + (b.isHasLiveBus() ? 0 : 400);
            return Integer.compare(scoreA, scoreB);
        });

        return matches;
    }

    /**
     * Single Rich Directed Transit Graph Journey Planner.
     * Unifies 0-transfer (direct), 1-transfer, and multi-transfer journeys into a single
     * directed graph search respecting the active vehicle's travelDirection.
     */
    public List<JourneyPlan> findJourneyPlans(double originLat, double originLng, double destLat, double destLng, String sortBy) {
        List<JourneyPlan> results = new ArrayList<>();
        if (h3 == null || nodes.isEmpty()) {
            return results;
        }

        String originHex;
        String destHex;
        try {
            originHex = h3.latLngToCellAddress(originLat, originLng, H3_RESOLUTION);
            destHex = h3.latLngToCellAddress(destLat, destLng, H3_RESOLUTION);
        } catch (Exception e) {
            log.error("[TransitGraph] Invalid coordinates for journey search: {},{} -> {},{}", originLat, originLng, destLat, destLng);
            return results;
        }

        // 1. Concentric H3 Rings for Pickup and Dropoff (Level 0: 0m, Level 1: ~300m, Level 2: ~600m)
        Map<String, Integer> originRings = getDiskLevels(originHex, 2);
        Map<String, Integer> destRings = getDiskLevels(destHex, 2);

        // 2. Identify candidate routes passing near Origin and Destination
        Map<String, List<Integer>> originMatchesByRoute = new HashMap<>();
        Map<String, List<Integer>> destMatchesByRoute = new HashMap<>();

        for (RouteNode node : nodes.values()) {
            List<String> cells = node.getH3Cells();
            if (cells == null || cells.isEmpty()) continue;

            for (int i = 0; i < cells.size(); i++) {
                String c = cells.get(i);
                if (originRings.containsKey(c)) {
                    originMatchesByRoute.computeIfAbsent(node.getBusId(), k -> new ArrayList<>()).add(i);
                }
                if (destRings.containsKey(c)) {
                    destMatchesByRoute.computeIfAbsent(node.getBusId(), k -> new ArrayList<>()).add(i);
                }
            }
        }

        List<JourneyPlan> allPlans = new ArrayList<>();

        // 3. Launch single directed graph search from each candidate origin bus
        for (Map.Entry<String, List<Integer>> entry : originMatchesByRoute.entrySet()) {
            String startBusId = entry.getKey();
            RouteNode startNode = nodes.get(startBusId);
            if (startNode == null) continue;

            List<PolylineDecoder.LatLng> poly = resolvePolylinePointsForNode(startNode);
            if (poly == null || poly.isEmpty()) continue;

            // Pick best boarding index on this bus (closest walking tier that has downstream capacity)
            int bestBoardHexIdx = -1;
            int minWalkScore = Integer.MAX_VALUE;
            String dir = startNode.getTravelDirection();
            int totalCells = startNode.getH3Cells().size();

            for (int pIdx : entry.getValue()) {
                // Must have at least 1 downstream hex or vertex remaining in active direction
                if ("REVERSE".equalsIgnoreCase(dir) ? pIdx <= 0 : pIdx >= totalCells - 1) {
                    continue;
                }
                String hex = startNode.getH3Cells().get(pIdx);
                int ringLvl = originRings.getOrDefault(hex, 2);
                if (ringLvl < minWalkScore) {
                    minWalkScore = ringLvl;
                    bestBoardHexIdx = pIdx;
                }
            }

            if (bestBoardHexIdx < 0) continue;

            // Constrain boarding vertex to vertices within/near bestBoardHexIdx
            String bestBoardHex = startNode.getH3Cells().get(bestBoardHexIdx);
            List<Integer> candBoardVertices = getVerticesInOrNearHex(poly, bestBoardHex);
            int boardVertex = -1;
            double minDist = Double.MAX_VALUE;

            if (!candBoardVertices.isEmpty()) {
                for (int v : candBoardVertices) {
                    if ("REVERSE".equalsIgnoreCase(dir) ? v <= 0 : v >= poly.size() - 1) continue;
                    if (isRestrictedExpresswayVertex(poly, v, dir)) continue; // Cannot board on expressway
                    PolylineDecoder.LatLng pt = poly.get(v);
                    double d = haversineMeters(originLat, originLng, pt.latitude(), pt.longitude());
                    if (d < minDist) {
                        minDist = d;
                        boardVertex = v;
                    }
                }
            }

            // Fallback: If no vertex in hex has capacity, search globally but ensure downstream room and not on expressway
            if (boardVertex < 0) {
                int globalClosest = findClosestVertex(poly, originLat, originLng);
                if (globalClosest >= 0 && ("REVERSE".equalsIgnoreCase(dir) ? globalClosest > 0 : globalClosest < poly.size() - 1)) {
                    if (!isRestrictedExpresswayVertex(poly, globalClosest, dir)) {
                        boardVertex = globalClosest;
                    }
                }
            }

            if (boardVertex < 0) continue;

            Set<String> visited = new HashSet<>();
            visited.add(startBusId);

            searchDirectedTransitPaths(
                    startNode, bestBoardHexIdx, boardVertex,
                    new ArrayList<>(), visited,
                    originLat, originLng, destLat, destLng,
                    destRings, destMatchesByRoute,
                    allPlans, 2 // MAX_TRANSFERS = 2
            );
        }

        // 4. Group plans by route sequence (e.g. Route 100 or Route 100->Route 138).
        // Several buses can run the same routes: keep each bus combination as an alternative so the
        // client can pick the earliest one the passenger can actually catch.
        Map<String, Map<String, JourneyPlan>> variantsByTitle = new LinkedHashMap<>();
        for (JourneyPlan plan : allPlans) {
            Map<String, JourneyPlan> variants = variantsByTitle.computeIfAbsent(plan.getTitle(), k -> new LinkedHashMap<>());
            variants.merge(plan.getVariantKey(), plan, (existing, candidate) -> isBetterPlan(candidate, existing) ? candidate : existing);
        }

        for (Map<String, JourneyPlan> variants : variantsByTitle.values()) {
            JourneyPlan representative = null;
            for (JourneyPlan v : variants.values()) {
                if (representative == null || isBetterPlan(v, representative)) representative = v;
            }
            if (representative == null) continue;

            List<JourneyPlan> alternatives = new ArrayList<>(variants.values());
            alternatives.sort(Comparator
                    .comparingInt(JourneyPlan::getTotalWalkMeters)
                    .thenComparingInt(JourneyPlan::getTotalDurationMinutes));
            if (alternatives.size() > MAX_PLAN_VARIANTS) {
                alternatives = new ArrayList<>(alternatives.subList(0, MAX_PLAN_VARIANTS));
                if (!alternatives.contains(representative)) alternatives.set(MAX_PLAN_VARIANTS - 1, representative);
            }

            // Variants are sent without their own alternatives; the representative carries the list.
            List<JourneyPlan> copies = new ArrayList<>();
            for (JourneyPlan v : alternatives) {
                copies.add(v.toBuilder().alternatives(null).build());
            }
            representative.setAlternatives(copies);
            results.add(representative);
        }

        // 5. Rank and Sort
        sortJourneyPlans(results, sortBy);

        return results;
    }

    private static final int MAX_PLAN_VARIANTS = 15;

    /** Same preference the old de-duplication used: clearly less walking, else similar walking and shorter. */
    private static boolean isBetterPlan(JourneyPlan candidate, JourneyPlan existing) {
        return candidate.getTotalWalkMeters() < existing.getTotalWalkMeters() - 50 ||
                (Math.abs(candidate.getTotalWalkMeters() - existing.getTotalWalkMeters()) <= 50 &&
                        candidate.getTotalDurationMinutes() < existing.getTotalDurationMinutes());
    }

    private static class TransferCandidate {
        final RouteNode fromNode;
        final RouteNode toNode;
        final int fromHexIdx;
        final int toHexIdx;
        final int fromVertex;
        final int toVertex;
        final int distanceLevel;
        final int walkDistanceMeters;
        final PolylineDecoder.LatLng fromCoord;
        final PolylineDecoder.LatLng toCoord;

        TransferCandidate(
                RouteNode fromNode, RouteNode toNode,
                int fromHexIdx, int toHexIdx,
                int fromVertex, int toVertex,
                int distanceLevel, int walkDistanceMeters,
                PolylineDecoder.LatLng fromCoord, PolylineDecoder.LatLng toCoord
        ) {
            this.fromNode = fromNode;
            this.toNode = toNode;
            this.fromHexIdx = fromHexIdx;
            this.toHexIdx = toHexIdx;
            this.fromVertex = fromVertex;
            this.toVertex = toVertex;
            this.distanceLevel = distanceLevel;
            this.walkDistanceMeters = walkDistanceMeters;
            this.fromCoord = fromCoord;
            this.toCoord = toCoord;
        }
    }

    private static class TransitHopSpec {
        final RouteNode fromNode;
        final int boardVertex;
        final int boardHexIdx;
        final int alightVertex;
        final int alightHexIdx;
        final TransferCandidate transfer;

        TransitHopSpec(
                RouteNode fromNode,
                int boardVertex, int boardHexIdx,
                int alightVertex, int alightHexIdx,
                TransferCandidate transfer
        ) {
            this.fromNode = fromNode;
            this.boardVertex = boardVertex;
            this.boardHexIdx = boardHexIdx;
            this.alightVertex = alightVertex;
            this.alightHexIdx = alightHexIdx;
            this.transfer = transfer;
        }
    }

    private boolean isDownstream(String travelDirection, int fromIdx, int toIdx) {
        if ("REVERSE".equalsIgnoreCase(travelDirection)) {
            return toIdx < fromIdx;
        }
        return toIdx > fromIdx;
    }

    private boolean isDownstreamVertex(String travelDirection, int fromVertex, int toVertex) {
        if ("REVERSE".equalsIgnoreCase(travelDirection)) {
            return toVertex < fromVertex;
        }
        return toVertex > fromVertex;
    }

    private int findClosestDownstreamVertex(List<PolylineDecoder.LatLng> poly, int startVertex, String travelDirection, double targetLat, double targetLng) {
        return findClosestDownstreamVertex(poly, startVertex, travelDirection, targetLat, targetLng, null);
    }

    private int findClosestDownstreamVertex(List<PolylineDecoder.LatLng> poly, int startVertex, String travelDirection, double targetLat, double targetLng, String targetHex) {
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
     * Finds the best downstream transfer between fromNode and toNode along fromNode's travel path.
     * Evaluates distance level 0 (same hex), level 1 (neighbor ring 1), and level 2 (neighbor ring 2).
     */
    private TransferCandidate findBestDownstreamTransfer(
            RouteNode fromNode,
            RouteNode toNode,
            int currentBoardHexIdx,
            int currentBoardVertex
    ) {
        if (h3 == null || fromNode.getH3Cells() == null || toNode.getH3Cells() == null) return null;
        List<PolylineDecoder.LatLng> polyFrom = resolvePolylinePointsForNode(fromNode);
        List<PolylineDecoder.LatLng> polyTo = resolvePolylinePointsForNode(toNode);
        if (polyFrom == null || polyFrom.isEmpty() || polyTo == null || polyTo.isEmpty()) return null;

        List<String> fromCells = fromNode.getH3Cells();
        List<String> toCells = toNode.getH3Cells();

        Map<String, List<Integer>> toCellIndexMap = new HashMap<>();
        for (int idx = 0; idx < toCells.size(); idx++) {
            toCellIndexMap.computeIfAbsent(toCells.get(idx), k -> new ArrayList<>()).add(idx);
        }

        String fromDir = fromNode.getTravelDirection();
        String toDir = toNode.getTravelDirection();

        List<Integer> downstreamFromIndices = new ArrayList<>();
        if ("REVERSE".equalsIgnoreCase(fromDir)) {
            for (int i = currentBoardHexIdx - 1; i >= 0; i--) {
                downstreamFromIndices.add(i);
            }
        } else {
            for (int i = currentBoardHexIdx + 1; i < fromCells.size(); i++) {
                downstreamFromIndices.add(i);
            }
        }

        if (downstreamFromIndices.isEmpty()) return null;

        TransferCandidate bestCandidate = null;
        int bestScore = Integer.MAX_VALUE;

        for (int step = 0; step < downstreamFromIndices.size(); step++) {
            int fromIdx = downstreamFromIndices.get(step);
            String fromHex = fromCells.get(fromIdx);

            // Level 0: Same Hexagon
            if (toCellIndexMap.containsKey(fromHex)) {
                for (int toIdx : toCellIndexMap.get(fromHex)) {
                    TransferCandidate cand = evaluateTransferCandidate(
                            fromNode, toNode, polyFrom, polyTo,
                            fromIdx, toIdx, fromHex, fromHex,
                            0, currentBoardVertex, fromDir, toDir, step
                    );
                    if (cand != null) {
                        int score = cand.distanceLevel * 1000 + cand.walkDistanceMeters + step * 2;
                        if (score < bestScore) {
                            bestScore = score;
                            bestCandidate = cand;
                        }
                    }
                }
            }

            // Level 1: Neighbor Ring 1 (~300m walk)
            if (bestCandidate == null || bestCandidate.distanceLevel > 0) {
                try {
                    List<String> ring1 = h3.gridDisk(fromHex, 1);
                    for (String neighbor : ring1) {
                        if (neighbor.equals(fromHex)) continue;
                        if (toCellIndexMap.containsKey(neighbor)) {
                            for (int toIdx : toCellIndexMap.get(neighbor)) {
                                TransferCandidate cand = evaluateTransferCandidate(
                                        fromNode, toNode, polyFrom, polyTo,
                                        fromIdx, toIdx, fromHex, neighbor,
                                        1, currentBoardVertex, fromDir, toDir, step
                                );
                                if (cand != null) {
                                    int score = cand.distanceLevel * 1000 + cand.walkDistanceMeters + step * 2;
                                    if (score < bestScore) {
                                        bestScore = score;
                                        bestCandidate = cand;
                                    }
                                }
                            }
                        }
                    }
                } catch (Exception ignored) {}
            }

            // Level 2: Neighbor Ring 2 (~600m walk)
            if (bestCandidate == null || bestCandidate.distanceLevel > 1) {
                try {
                    List<String> ring2 = h3.gridDisk(fromHex, 2);
                    for (String neighbor : ring2) {
                        if (toCellIndexMap.containsKey(neighbor)) {
                            for (int toIdx : toCellIndexMap.get(neighbor)) {
                                TransferCandidate cand = evaluateTransferCandidate(
                                        fromNode, toNode, polyFrom, polyTo,
                                        fromIdx, toIdx, fromHex, neighbor,
                                        2, currentBoardVertex, fromDir, toDir, step
                                );
                                if (cand != null) {
                                    int score = cand.distanceLevel * 1000 + cand.walkDistanceMeters + step * 2;
                                    if (score < bestScore) {
                                        bestScore = score;
                                        bestCandidate = cand;
                                    }
                                }
                            }
                        }
                    }
                } catch (Exception ignored) {}
            }

            if (bestCandidate != null && bestCandidate.distanceLevel == 0 && bestCandidate.walkDistanceMeters < 100) {
                break;
            }
        }

        return bestCandidate;
    }

    private TransferCandidate evaluateTransferCandidate(
            RouteNode fromNode, RouteNode toNode,
            List<PolylineDecoder.LatLng> polyFrom, List<PolylineDecoder.LatLng> polyTo,
            int fromHexIdx, int toHexIdx,
            String fromHex, String toHex,
            int distanceLevel,
            int currentBoardVertex,
            String fromDir, String toDir,
            int step
    ) {
        boolean toIsRev = "REVERSE".equalsIgnoreCase(toDir);
        if (toIsRev) {
            if (toHexIdx <= 0) return null;
        } else {
            if (toHexIdx >= toNode.getH3Cells().size() - 1) return null;
        }

        // Closest vertex pair where both buses can actually stop (not on an expressway / ramp)
        // and the alighting vertex is downstream of where the passenger boarded.
        // Choosing among stoppable vertices only matters where two routes share an expressway exit:
        // their nearest points are on the ramp, but stoppable points just off it are still walkable.
        boolean fromIsRev = "REVERSE".equalsIgnoreCase(fromDir);
        List<Integer> candFrom = getVerticesInOrNearHex(polyFrom, fromHex);
        List<Integer> candTo = getVerticesInOrNearHex(polyTo, toHex);
        int fromVertex = -1;
        int toVertex = -1;
        double minPairDist = Double.MAX_VALUE;
        for (int v : candFrom) {
            if (fromIsRev ? v >= currentBoardVertex : v <= currentBoardVertex) continue;
            if (isRestrictedExpresswayVertex(polyFrom, v, fromDir)) continue;
            PolylineDecoder.LatLng a = polyFrom.get(v);
            for (int w : candTo) {
                if (toIsRev ? w <= 0 : w >= polyTo.size() - 1) continue;
                if (isRestrictedExpresswayVertex(polyTo, w, toDir)) continue;
                PolylineDecoder.LatLng b = polyTo.get(w);
                double d = haversineMeters(a.latitude(), a.longitude(), b.latitude(), b.longitude());
                if (d < minPairDist) {
                    minPairDist = d;
                    fromVertex = v;
                    toVertex = w;
                }
            }
        }
        if (fromVertex < 0 || toVertex < 0) return null;

        PolylineDecoder.LatLng coordFrom = polyFrom.get(fromVertex);
        PolylineDecoder.LatLng coordTo = polyTo.get(toVertex);

        int walkMeters = (int) Math.round(haversineMeters(coordFrom.latitude(), coordFrom.longitude(), coordTo.latitude(), coordTo.longitude()));

        if (walkMeters > 750) return null;

        return new TransferCandidate(
                fromNode, toNode,
                fromHexIdx, toHexIdx,
                fromVertex, toVertex,
                distanceLevel, walkMeters,
                coordFrom, coordTo
        );
    }

    /**
     * Unified directed graph path search for 0, 1, and 2 transfers.
     */
    private void searchDirectedTransitPaths(
            RouteNode currentNode,
            int currentBoardHexIdx,
            int currentBoardVertex,
            List<TransitHopSpec> currentHops,
            Set<String> visited,
            double originLat, double originLng,
            double destLat, double destLng,
            Map<String, Integer> destRings,
            Map<String, List<Integer>> destMatchesByRoute,
            List<JourneyPlan> allPlans,
            int maxTransfersRemaining
    ) {
        List<PolylineDecoder.LatLng> currentPoly = resolvePolylinePointsForNode(currentNode);
        if (currentPoly == null || currentPoly.isEmpty()) return;

        // Step A: Check if currentNode can deliver to destination
        List<Integer> destIndices = destMatchesByRoute.get(currentNode.getBusId());
        if (destIndices != null && !destIndices.isEmpty()) {
            String dir = currentNode.getTravelDirection();
            int bestAlightHexIdx = -1;
            int bestAlightVertex = -1;
            double minDropoffWalk = Double.MAX_VALUE;

            for (int dHexIdx : destIndices) {
                if (isDownstream(dir, currentBoardHexIdx, dHexIdx)) {
                    String dHex = currentNode.getH3Cells().get(dHexIdx);
                    int aVertex = findClosestDownstreamVertex(currentPoly, currentBoardVertex, dir, destLat, destLng, dHex);
                    if (aVertex >= 0 && isDownstreamVertex(dir, currentBoardVertex, aVertex)) {
                        if (isRestrictedExpresswayVertex(currentPoly, aVertex, dir)) {
                            continue; // Forbidden to drop off on expressway mainline
                        }
                        PolylineDecoder.LatLng aCoord = currentPoly.get(aVertex);
                        double w = haversineMeters(aCoord.latitude(), aCoord.longitude(), destLat, destLng);
                        if (w < minDropoffWalk && w <= 800.0) {
                            minDropoffWalk = w;
                            bestAlightHexIdx = dHexIdx;
                            bestAlightVertex = aVertex;
                        }
                    }
                }
            }

            if (bestAlightVertex >= 0) {
                if (isHopSequenceSpatialProgressValid(currentHops, currentNode, currentBoardVertex, bestAlightVertex, destLat, destLng)
                        && !hasRedundantEarlierRide(currentHops, currentNode, currentBoardVertex, bestAlightVertex, originLat, originLng)) {
                    JourneyPlan plan = buildUnifiedJourneyPlan(
                            currentHops,
                            currentNode,
                            currentBoardVertex, currentBoardHexIdx,
                            bestAlightVertex, bestAlightHexIdx,
                            originLat, originLng,
                            destLat, destLng
                    );
                    if (plan != null) {
                        allPlans.add(plan);
                    }
                }
            }
        }

        // Step B: Explore transfers if transfers remaining
        if (maxTransfersRemaining > 0) {
            for (RouteNode nextNode : nodes.values()) {
                if (visited.contains(nextNode.getBusId())) continue;
                if (nextNode.getRouteNumber().equalsIgnoreCase(currentNode.getRouteNumber())) continue;

                TransferCandidate transfer = findBestDownstreamTransfer(
                        currentNode, nextNode, currentBoardHexIdx, currentBoardVertex
                );
                if (transfer == null) continue;

                PolylineDecoder.LatLng curBoardCoord = currentPoly.get(currentBoardVertex);
                double distCurToDest = haversineMeters(curBoardCoord.latitude(), curBoardCoord.longitude(), destLat, destLng);
                double distTransToDest = haversineMeters(transfer.toCoord.latitude(), transfer.toCoord.longitude(), destLat, destLng);
                if (distTransToDest > distCurToDest + 600.0) {
                    continue;
                }

                List<PolylineDecoder.LatLng> thisHopRide = slicePolyline(currentPoly, currentBoardVertex, transfer.fromVertex);
                boolean overlap = false;
                for (TransitHopSpec prev : currentHops) {
                    List<PolylineDecoder.LatLng> prevPoly = resolvePolylinePointsForNode(prev.fromNode);
                    List<PolylineDecoder.LatLng> prevRide = slicePolyline(prevPoly, prev.boardVertex, prev.alightVertex);
                    if (hasOppositeCorridorOverlap(prevRide, thisHopRide, 300.0)) {
                        overlap = true;
                        break;
                    }
                }
                if (overlap) continue;

                TransitHopSpec hop = new TransitHopSpec(
                        currentNode, currentBoardVertex, currentBoardHexIdx,
                        transfer.fromVertex, transfer.fromHexIdx, transfer
                );
                currentHops.add(hop);
                visited.add(nextNode.getBusId());

                searchDirectedTransitPaths(
                        nextNode,
                        transfer.toHexIdx,
                        transfer.toVertex,
                        currentHops,
                        visited,
                        originLat, originLng,
                        destLat, destLng,
                        destRings,
                        destMatchesByRoute,
                        allPlans,
                        maxTransfersRemaining - 1
                );

                visited.remove(nextNode.getBusId());
                currentHops.remove(currentHops.size() - 1);
            }
        }
    }

    // A later bus that passes this close to where the passenger already was (downstream of where they board it)
    // makes the earlier rides pointless: they could have boarded that bus right there.
    private static final double REDUNDANT_RIDE_ORIGIN_MIN_M = 400.0;
    private static final double REDUNDANT_RIDE_ORIGIN_MAX_M = 600.0;
    private static final double REDUNDANT_RIDE_STOP_M = 300.0;

    /**
     * True when some bus in the chain could have been boarded directly from an earlier point of the
     * journey, so the rides before it only double back to catch it. Example on a road A-B-C: from B,
     * "bus2 B->A, then bus1 A->C" is redundant because bus1 itself passes B on its way to C.
     *
     * Only the part of the later bus's ride after its boarding point and before its alighting point is
     * checked: if it passes the earlier point before the transfer, catching it via the transfer can be
     * a real chase and is left alone.
     */
    private boolean hasRedundantEarlierRide(
            List<TransitHopSpec> previousHops,
            RouteNode finalNode, int finalBoardVertex, int finalAlightVertex,
            double originLat, double originLng
    ) {
        if (previousHops.isEmpty()) return false;

        int legCount = previousHops.size() + 1;
        List<RouteNode> legNodes = new ArrayList<>(legCount);
        int[] boards = new int[legCount];
        int[] alights = new int[legCount];
        for (int i = 0; i < previousHops.size(); i++) {
            TransitHopSpec hop = previousHops.get(i);
            legNodes.add(hop.fromNode);
            boards[i] = hop.boardVertex;
            alights[i] = hop.alightVertex;
        }
        legNodes.add(finalNode);
        boards[legCount - 1] = finalBoardVertex;
        alights[legCount - 1] = finalAlightVertex;

        List<List<PolylineDecoder.LatLng>> polys = new ArrayList<>(legCount);
        for (RouteNode node : legNodes) {
            List<PolylineDecoder.LatLng> poly = resolvePolylinePointsForNode(node);
            if (poly == null || poly.isEmpty()) return false;
            polys.add(poly);
        }

        // Boarding point of each leg: where the passenger stood waiting for that bus.
        List<PolylineDecoder.LatLng> boardCoords = new ArrayList<>(legCount);
        for (int i = 0; i < legCount; i++) {
            int b = boards[i];
            if (b < 0 || b >= polys.get(i).size()) return false;
            boardCoords.add(polys.get(i).get(b));
        }

        // Walking a bit further than the plan already does to its first stop is fine to skip a bus ride.
        PolylineDecoder.LatLng firstBoard = boardCoords.get(0);
        double pickupWalk = haversineMeters(originLat, originLng, firstBoard.latitude(), firstBoard.longitude());
        double originLimit = Math.min(REDUNDANT_RIDE_ORIGIN_MAX_M, Math.max(REDUNDANT_RIDE_ORIGIN_MIN_M, pickupWalk + 150.0));

        for (int j = 1; j < legCount; j++) {
            List<PolylineDecoder.LatLng> poly = polys.get(j);
            String dir = legNodes.get(j).getTravelDirection();

            if (ridePassesNear(poly, dir, boards[j], alights[j], originLat, originLng, originLimit)) {
                return true;
            }
            for (int k = 0; k < j; k++) {
                PolylineDecoder.LatLng p = boardCoords.get(k);
                if (ridePassesNear(poly, dir, boards[j], alights[j], p.latitude(), p.longitude(), REDUNDANT_RIDE_STOP_M)) {
                    return true;
                }
            }
        }
        return false;
    }

    /** Whether the ride strictly after boardVertex and before alightVertex passes a boardable point within maxMeters. */
    private boolean ridePassesNear(List<PolylineDecoder.LatLng> poly, String dir, int boardVertex, int alightVertex,
                                   double lat, double lng, double maxMeters) {
        if (!isDownstreamVertex(dir, boardVertex, alightVertex)) return false;
        int step = "REVERSE".equalsIgnoreCase(dir) ? -1 : 1;
        for (int v = boardVertex + step; v != alightVertex && v >= 0 && v < poly.size(); v += step) {
            PolylineDecoder.LatLng pt = poly.get(v);
            if (haversineMeters(lat, lng, pt.latitude(), pt.longitude()) <= maxMeters
                    && !isRestrictedExpresswayVertex(poly, v, dir)) {
                return true;
            }
        }
        return false;
    }

    private boolean isHopSequenceSpatialProgressValid(
            List<TransitHopSpec> previousHops,
            RouteNode finalNode,
            int finalBoardVertex,
            int finalAlightVertex,
            double destLat, double destLng
    ) {
        List<PolylineDecoder.LatLng> finalPoly = resolvePolylinePointsForNode(finalNode);
        if (finalPoly == null || finalPoly.isEmpty()) return false;
        PolylineDecoder.LatLng finalAlightCoord = finalPoly.get(finalAlightVertex);
        PolylineDecoder.LatLng finalBoardCoord = finalPoly.get(finalBoardVertex);

        double dFinalBoard = haversineMeters(finalBoardCoord.latitude(), finalBoardCoord.longitude(), destLat, destLng);
        double dFinalAlight = haversineMeters(finalAlightCoord.latitude(), finalAlightCoord.longitude(), destLat, destLng);

        if (dFinalAlight > dFinalBoard + 400.0) {
            return false;
        }

        if (!previousHops.isEmpty()) {
            TransitHopSpec lastHop = previousHops.get(previousHops.size() - 1);
            List<PolylineDecoder.LatLng> prevPoly = resolvePolylinePointsForNode(lastHop.fromNode);
            if (prevPoly != null && !prevPoly.isEmpty()) {
                PolylineDecoder.LatLng prevBoardCoord = prevPoly.get(lastHop.boardVertex);
                double dPrevBoard = haversineMeters(prevBoardCoord.latitude(), prevBoardCoord.longitude(), destLat, destLng);
                if (dFinalBoard > dPrevBoard + 400.0) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * Builds a unified JourneyPlan for 0-transfer, 1-transfer, or multi-transfer routes.
     */
    private JourneyPlan buildUnifiedJourneyPlan(
            List<TransitHopSpec> previousHops,
            RouteNode finalNode,
            int finalBoardVertex,
            int finalBoardHexIdx,
            int finalAlightVertex,
            int finalAlightHexIdx,
            double originLat, double originLng,
            double destLat, double destLng
    ) {
        RouteNode firstNode = previousHops.isEmpty() ? finalNode : previousHops.get(0).fromNode;
        int firstBoardVertex = previousHops.isEmpty() ? finalBoardVertex : previousHops.get(0).boardVertex;

        List<PolylineDecoder.LatLng> firstPoly = resolvePolylinePointsForNode(firstNode);
        if (firstPoly == null || firstPoly.isEmpty() || firstBoardVertex < 0 || firstBoardVertex >= firstPoly.size()) {
            return null;
        }

        PolylineDecoder.LatLng firstBoardCoord = firstPoly.get(firstBoardVertex);
        Bus firstBusEntity = busRepository.findById(firstNode.getBusId()).orElse(null);
        String firstBoardStopName = findRoadPointName(firstBusEntity, firstBoardCoord.latitude(), firstBoardCoord.longitude(), firstNode.getRouteNumber(), "Boarding Stop");

        List<JourneyLeg> legs = new ArrayList<>();

        // Leg 1: Walk from Origin to first bus boarding stop
        int pickupWalkMeters = (int) Math.round(haversineMeters(originLat, originLng, firstBoardCoord.latitude(), firstBoardCoord.longitude()));
        legs.add(JourneyLeg.builder()
                .legType("WALK")
                .fromName("Your Pickup Location")
                .fromLat(originLat)
                .fromLng(originLng)
                .toName(firstBoardStopName)
                .toLat(firstBoardCoord.latitude())
                .toLng(firstBoardCoord.longitude())
                .distanceMeters(pickupWalkMeters)
                .durationMinutes((int) Math.ceil(pickupWalkMeters / 80.0))
                .build());

        double totalTransitMeters = 0.0;
        int totalTransitMinutes = 0;
        int totalTransferWalkMeters = 0;

        // Intermediate Hops
        for (int i = 0; i < previousHops.size(); i++) {
            TransitHopSpec hop = previousHops.get(i);
            if (!isDownstreamVertex(hop.fromNode.getTravelDirection(), hop.boardVertex, hop.alightVertex)) {
                return null;
            }
            List<PolylineDecoder.LatLng> hopPoly = resolvePolylinePointsForNode(hop.fromNode);
            if (hopPoly == null || hopPoly.isEmpty()) return null;

            List<PolylineDecoder.LatLng> rideSlice = slicePolyline(hopPoly, hop.boardVertex, hop.alightVertex);
            if (rideSlice.isEmpty()) return null;

            double rideMeters = computePolylineDistanceMeters(rideSlice);
            int rideMinutes = Math.max(2, (int) Math.round((rideMeters / 1000.0) * 3.0));
            totalTransitMeters += rideMeters;
            totalTransitMinutes += rideMinutes;

            Bus busEntity = busRepository.findById(hop.fromNode.getBusId()).orElse(null);
            PolylineDecoder.LatLng hopBoardCoord = hopPoly.get(hop.boardVertex);
            PolylineDecoder.LatLng hopAlightCoord = hopPoly.get(hop.alightVertex);

            String bName = (i == 0) ? firstBoardStopName : findRoadPointName(busEntity, hopBoardCoord.latitude(), hopBoardCoord.longitude(), hop.fromNode.getRouteNumber(), "Boarding Stop");
            String aName = findRoadPointName(busEntity, hopAlightCoord.latitude(), hopAlightCoord.longitude(), hop.fromNode.getRouteNumber(), "Transfer Interchange");

            legs.add(JourneyLeg.builder()
                    .legType("TRANSIT")
                    .busId(hop.fromNode.getBusId())
                    .routeNumber(hop.fromNode.getRouteNumber())
                    .plateNumber(hop.fromNode.getPlateNumber())
                    .busType(hop.fromNode.getBusType())
                    .color(hop.fromNode.getColor())
                    .travelDirection(hop.fromNode.getTravelDirection())
                    .hasLiveBus(hop.fromNode.isActive())
                    .fromName(bName)
                    .fromLat(hopBoardCoord.latitude())
                    .fromLng(hopBoardCoord.longitude())
                    .toName(aName)
                    .toLat(hopAlightCoord.latitude())
                    .toLng(hopAlightCoord.longitude())
                    .distanceMeters((int) Math.round(rideMeters))
                    .durationMinutes(rideMinutes)
                    .polyline(PolylineDecoder.encode(rideSlice))
                    .startPolylineIndex(hop.boardVertex)
                    .endPolylineIndex(hop.alightVertex)
                    .nextDepartureTime(busEntity != null ? busEntity.getNextDepartureTime() : null)
                    .nextTripDirection(busEntity != null ? busEntity.getNextTripDirection() : null)
                    .metersFromRouteStart(metersFromRouteStart(hopPoly, hop.fromNode.getTravelDirection(), hop.boardVertex))
                    .build());

            TransferCandidate transfer = hop.transfer;
            int tWalk = transfer.walkDistanceMeters;
            totalTransferWalkMeters += tWalk;

            RouteNode nextNode = (i + 1 < previousHops.size()) ? previousHops.get(i + 1).fromNode : finalNode;
            Bus nextBusEntity = busRepository.findById(nextNode.getBusId()).orElse(null);
            String nextBoardStopName = findRoadPointName(nextBusEntity, transfer.toCoord.latitude(), transfer.toCoord.longitude(), nextNode.getRouteNumber(), "Transfer Boarding");

            legs.add(JourneyLeg.builder()
                    .legType("WALK")
                    .fromName(aName)
                    .fromLat(transfer.fromCoord.latitude())
                    .fromLng(transfer.fromCoord.longitude())
                    .toName(nextBoardStopName)
                    .toLat(transfer.toCoord.latitude())
                    .toLng(transfer.toCoord.longitude())
                    .distanceMeters(tWalk)
                    .durationMinutes(Math.max(1, (int) Math.ceil(tWalk / 80.0)))
                    .build());
        }

        // Final Transit Leg on finalNode
        if (!isDownstreamVertex(finalNode.getTravelDirection(), finalBoardVertex, finalAlightVertex)) {
            return null;
        }
        List<PolylineDecoder.LatLng> finalPoly = resolvePolylinePointsForNode(finalNode);
        if (finalPoly == null || finalPoly.isEmpty() || finalBoardVertex < 0 || finalAlightVertex < 0) {
            return null;
        }
        List<PolylineDecoder.LatLng> finalRideSlice = slicePolyline(finalPoly, finalBoardVertex, finalAlightVertex);
        if (finalRideSlice.isEmpty()) return null;

        double finalRideMeters = computePolylineDistanceMeters(finalRideSlice);
        int finalRideMinutes = Math.max(2, (int) Math.round((finalRideMeters / 1000.0) * 3.0));
        totalTransitMeters += finalRideMeters;
        totalTransitMinutes += finalRideMinutes;

        Bus finalBusEntity = busRepository.findById(finalNode.getBusId()).orElse(null);
        PolylineDecoder.LatLng finalBoardCoord = finalPoly.get(finalBoardVertex);
        PolylineDecoder.LatLng finalAlightCoord = finalPoly.get(finalAlightVertex);

        String finalBoardName = previousHops.isEmpty()
                ? firstBoardStopName
                : findRoadPointName(finalBusEntity, finalBoardCoord.latitude(), finalBoardCoord.longitude(), finalNode.getRouteNumber(), "Transfer Boarding");
        String finalAlightName = findRoadPointName(finalBusEntity, finalAlightCoord.latitude(), finalAlightCoord.longitude(), finalNode.getRouteNumber(), "Drop-off Stop");

        legs.add(JourneyLeg.builder()
                .legType("TRANSIT")
                .busId(finalNode.getBusId())
                .routeNumber(finalNode.getRouteNumber())
                .plateNumber(finalNode.getPlateNumber())
                .busType(finalNode.getBusType())
                .color(finalNode.getColor())
                .travelDirection(finalNode.getTravelDirection())
                .hasLiveBus(finalNode.isActive())
                .fromName(finalBoardName)
                .fromLat(finalBoardCoord.latitude())
                .fromLng(finalBoardCoord.longitude())
                .toName(finalAlightName)
                .toLat(finalAlightCoord.latitude())
                .toLng(finalAlightCoord.longitude())
                .distanceMeters((int) Math.round(finalRideMeters))
                .durationMinutes(finalRideMinutes)
                .polyline(PolylineDecoder.encode(finalRideSlice))
                .startPolylineIndex(finalBoardVertex)
                .endPolylineIndex(finalAlightVertex)
                .nextDepartureTime(finalBusEntity != null ? finalBusEntity.getNextDepartureTime() : null)
                .nextTripDirection(finalBusEntity != null ? finalBusEntity.getNextTripDirection() : null)
                .metersFromRouteStart(metersFromRouteStart(finalPoly, finalNode.getTravelDirection(), finalBoardVertex))
                .build());

        // Final Walk Leg to Destination
        int dropoffWalkMeters = (int) Math.round(haversineMeters(finalAlightCoord.latitude(), finalAlightCoord.longitude(), destLat, destLng));
        legs.add(JourneyLeg.builder()
                .legType("WALK")
                .fromName(finalAlightName)
                .fromLat(finalAlightCoord.latitude())
                .fromLng(finalAlightCoord.longitude())
                .toName("Your Destination")
                .toLat(destLat)
                .toLng(destLng)
                .distanceMeters(dropoffWalkMeters)
                .durationMinutes((int) Math.ceil(dropoffWalkMeters / 80.0))
                .build());

        int totalWalkMeters = pickupWalkMeters + totalTransferWalkMeters + dropoffWalkMeters;
        int totalDurationMinutes = ((int) Math.ceil((pickupWalkMeters + dropoffWalkMeters) / 80.0))
                + ((int) Math.ceil(totalTransferWalkMeters / 80.0))
                + totalTransitMinutes;
        double totalKm = Math.round((totalTransitMeters / 1000.0) * 10.0) / 10.0;

        int transfers = previousHops.size();
        boolean hasLiveBus = finalNode.isActive() || previousHops.stream().anyMatch(h -> h.fromNode.isActive());

        String id;
        String title;
        String summary;

        if (transfers == 0) {
            id = "PLAN-" + finalNode.getRouteNumber() + "-" + finalNode.getTravelDirection();
            title = "Direct: Route " + finalNode.getRouteNumber();
            summary = "Direct bus from " + firstBoardStopName + " to " + finalAlightName;
        } else if (transfers == 1) {
            RouteNode hop0 = previousHops.get(0).fromNode;
            id = "PLAN-" + hop0.getRouteNumber() + "-to-" + finalNode.getRouteNumber();
            title = "Route " + hop0.getRouteNumber() + " ➔ Route " + finalNode.getRouteNumber();
            summary = "1 transfer (" + totalTransferWalkMeters + "m walk)";
        } else {
            StringBuilder sb = new StringBuilder();
            sb.append("PLAN");
            for (TransitHopSpec h : previousHops) {
                sb.append("-").append(h.fromNode.getRouteNumber());
            }
            sb.append("-").append(finalNode.getRouteNumber());
            id = sb.toString();

            StringBuilder titleSb = new StringBuilder();
            for (TransitHopSpec h : previousHops) {
                titleSb.append("Route ").append(h.fromNode.getRouteNumber()).append(" ➔ ");
            }
            titleSb.append("Route ").append(finalNode.getRouteNumber());
            title = titleSb.toString();

            summary = transfers + " transfers (" + totalTransferWalkMeters + "m walk)";
        }

        String variantKey = legs.stream()
                .filter(l -> "TRANSIT".equals(l.getLegType()))
                .map(JourneyLeg::getBusId)
                .collect(java.util.stream.Collectors.joining(">"));

        return JourneyPlan.builder()
                .id(id)
                .variantKey(variantKey)
                .title(title)
                .summary(summary)
                .transfers(transfers)
                .totalWalkMeters(totalWalkMeters)
                .totalTransitKm(totalKm)
                .totalDurationMinutes(totalDurationMinutes)
                .hasLiveBus(hasLiveBus)
                .primaryRouteNumber(firstNode.getRouteNumber())
                .primaryColor(firstNode.getColor())
                .legs(legs)
                .build();
    }

    /**
     * Inside the transfer hexagon(s), finds the closest 2 points (one on Route A, one on Route B)
     * so that the transfer occurs at the exact physical intersection of the two routes.
     */
    private int[] findClosestVertexPair(
            List<PolylineDecoder.LatLng> polyA,
            List<PolylineDecoder.LatLng> polyB,
            String hexA,
            String hexB
    ) {
        List<Integer> candA = getVerticesInOrNearHex(polyA, hexA);
        List<Integer> candB = getVerticesInOrNearHex(polyB, hexB);

        if (candA.isEmpty() || candB.isEmpty()) {
            return new int[]{-1, -1};
        }

        int bestIdxA = candA.get(0);
        int bestIdxB = candB.get(0);
        double minPairDist = Double.MAX_VALUE;

        for (int i : candA) {
            PolylineDecoder.LatLng ptA = polyA.get(i);
            for (int j : candB) {
                PolylineDecoder.LatLng ptB = polyB.get(j);
                double d = haversineMeters(ptA.latitude(), ptA.longitude(), ptB.latitude(), ptB.longitude());
                if (d < minPairDist) {
                    minPairDist = d;
                    bestIdxA = i;
                    bestIdxB = j;
                }
            }
        }

        return new int[]{bestIdxA, bestIdxB};
    }

    /**
     * Vertex indices of the route inside the hex (or near its centre if no vertex falls inside).
     * Cached per polyline: the planner asks this for the same route/hex pairs many times per search.
     * The returned list is shared and must not be modified.
     */
    private List<Integer> getVerticesInOrNearHex(List<PolylineDecoder.LatLng> poly, String hex) {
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



    /**
     * Slices polyline points between start and end index (handling both forward and reverse).
     */
    private List<PolylineDecoder.LatLng> slicePolyline(List<PolylineDecoder.LatLng> fullPoly, int startIndex, int endIndex) {
        if (fullPoly == null || fullPoly.isEmpty()) return Collections.emptyList();
        int s = Math.max(0, Math.min(startIndex, fullPoly.size() - 1));
        int e = Math.max(0, Math.min(endIndex, fullPoly.size() - 1));

        List<PolylineDecoder.LatLng> slice = new ArrayList<>();
        if (s <= e) {
            for (int i = s; i <= e; i++) slice.add(fullPoly.get(i));
        } else {
            for (int i = s; i >= e; i--) slice.add(fullPoly.get(i));
        }
        return slice;
    }

    /**
     * Finds vertex index closest to target coordinate.
     */
    private int findClosestVertex(List<PolylineDecoder.LatLng> points, double targetLat, double targetLng) {
        if (points == null || points.isEmpty()) return -1;
        double minDist = Double.MAX_VALUE;
        int bestIdx = 0;
        for (int i = 0; i < points.size(); i++) {
            double d = haversineMeters(targetLat, targetLng, points.get(i).latitude(), points.get(i).longitude());
            if (d < minDist) {
                minDist = d;
                bestIdx = i;
            }
        }
        return bestIdx;
    }

    /**
     * Computes road distance along a polyline slice.
     */
    /**
     * Road distance from where the bus starts its trip to the given vertex, following the travel
     * direction (REVERSE buses start at the last stored vertex).
     */
    private int metersFromRouteStart(List<PolylineDecoder.LatLng> poly, String travelDirection, int vertex) {
        if (poly == null || poly.size() < 2 || vertex < 0) return 0;
        int startIndex = "REVERSE".equalsIgnoreCase(travelDirection) ? poly.size() - 1 : 0;
        return (int) Math.round(computePolylineDistanceMeters(slicePolyline(poly, startIndex, vertex)));
    }

    private double computePolylineDistanceMeters(List<PolylineDecoder.LatLng> points) {
        if (points == null || points.size() < 2) return 0.0;
        double total = 0.0;
        for (int i = 0; i < points.size() - 1; i++) {
            total += haversineMeters(points.get(i).latitude(), points.get(i).longitude(),
                    points.get(i + 1).latitude(), points.get(i + 1).longitude());
        }
        return total;
    }

    /**
     * Validates that transit legs make consistent spatial progress towards the destination,
     * rejecting boomerang journeys where a transfer point moves the passenger significantly farther away.
     */
    private boolean isSpatialProgressValid(
            double boardLat, double boardLng,
            double transALat, double transALng,
            double transBLat, double transBLng,
            double alightLat, double alightLng,
            double destLat, double destLng
    ) {
        double dBoard = haversineMeters(boardLat, boardLng, destLat, destLng);
        double dTransA = haversineMeters(transALat, transALng, destLat, destLng);
        double dTransB = haversineMeters(transBLat, transBLng, destLat, destLng);
        double dAlight = haversineMeters(alightLat, alightLng, destLat, destLng);

        // Transfer point must not be substantially farther from destination than boarding point (400m tolerance)
        if (dTransA > dBoard + 400.0 || dTransB > dBoard + 400.0) {
            return false;
        }

        // Dropoff must be closer to destination than transfer point (400m tolerance)
        if (dAlight > dTransB + 400.0) {
            return false;
        }

        return true;
    }

    /**
     * Validates spatial progress for 2-transfer journeys.
     */
    private boolean isTwoTransferSpatialProgressValid(
            double boardLatA, double boardLngA,
            double transLat1A, double transLng1A,
            double transLat1B, double transLng1B,
            double transLat2B, double transLng2B,
            double transLat2C, double transLng2C,
            double alightLatC, double alightLngC,
            double destLat, double destLng
    ) {
        double dBoard = haversineMeters(boardLatA, boardLngA, destLat, destLng);
        double dTrans1A = haversineMeters(transLat1A, transLng1A, destLat, destLng);
        double dTrans1B = haversineMeters(transLat1B, transLng1B, destLat, destLng);
        double dTrans2B = haversineMeters(transLat2B, transLng2B, destLat, destLng);
        double dTrans2C = haversineMeters(transLat2C, transLng2C, destLat, destLng);
        double dAlight = haversineMeters(alightLatC, alightLngC, destLat, destLng);

        if (dTrans1A > dBoard + 400.0 || dTrans1B > dBoard + 400.0) return false;
        if (dTrans2B > dTrans1B + 400.0 || dTrans2C > dTrans1B + 400.0) return false;
        if (dAlight > dTrans2C + 400.0) return false;

        return true;
    }

    /**
     * Checks if a polyline re-visits a point later in its progression (excluding the initial departure segment).
     */
    private boolean polylineRevisitsPointLater(List<PolylineDecoder.LatLng> poly, double lat, double lng, double thresholdMeters, double minDistanceIntoSliceMeters) {
        if (poly == null || poly.size() < 2) return false;
        double accumulated = 0.0;
        for (int i = 0; i < poly.size() - 1; i++) {
            accumulated += haversineMeters(poly.get(i).latitude(), poly.get(i).longitude(),
                    poly.get(i + 1).latitude(), poly.get(i + 1).longitude());
            if (accumulated >= minDistanceIntoSliceMeters) {
                double d = haversineMeters(poly.get(i + 1).latitude(), poly.get(i + 1).longitude(), lat, lng);
                if (d <= thresholdMeters) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Checks if two polyline slices overlap along the same road corridor in OPPOSITE travel directions.
     */
    private boolean hasOppositeCorridorOverlap(List<PolylineDecoder.LatLng> slice1, List<PolylineDecoder.LatLng> slice2, double minOverlapMeters) {
        if (slice1 == null || slice2 == null || slice1.size() < 2 || slice2.size() < 2) return false;

        int firstI = -1, firstJ = -1;
        int lastI = -1, lastJ = -1;
        int matchCount = 0;

        // Cheap degree-box pre-filter before haversine: a point more than ~100 m away in latitude
        // or longitude can't be within the 90 m buffer. Keeps results identical, skips most trig.
        final double latTol = 0.0009; // ~100 m
        double minLat = Double.MAX_VALUE, maxLat = -Double.MAX_VALUE, minLng = Double.MAX_VALUE, maxLng = -Double.MAX_VALUE;
        for (PolylineDecoder.LatLng p : slice2) {
            minLat = Math.min(minLat, p.latitude());
            maxLat = Math.max(maxLat, p.latitude());
            minLng = Math.min(minLng, p.longitude());
            maxLng = Math.max(maxLng, p.longitude());
        }
        double maxAbsLat = Math.max(Math.abs(minLat), Math.abs(maxLat));
        final double lngTol = latTol / Math.max(0.01, Math.cos(Math.toRadians(Math.min(89.0, maxAbsLat + 1.0))));

        for (int i = 0; i < slice1.size(); i++) {
            PolylineDecoder.LatLng pt1 = slice1.get(i);
            int bestJ = -1;
            double minDist = 90.0; // 90m buffer for dual carriageways / opposite lane separation

            double lat1 = pt1.latitude();
            double lng1 = pt1.longitude();
            if (lat1 < minLat - latTol || lat1 > maxLat + latTol || lng1 < minLng - lngTol || lng1 > maxLng + lngTol) {
                continue; // nowhere near slice2 at all
            }

            for (int j = 0; j < slice2.size(); j++) {
                PolylineDecoder.LatLng pt2 = slice2.get(j);
                if (Math.abs(pt2.latitude() - lat1) > latTol || Math.abs(pt2.longitude() - lng1) > lngTol) continue;
                double d = haversineMeters(lat1, lng1, pt2.latitude(), pt2.longitude());
                if (d < minDist) {
                    minDist = d;
                    bestJ = j;
                }
            }

            if (bestJ != -1) {
                matchCount++;
                if (firstI == -1) {
                    firstI = i;
                    firstJ = bestJ;
                }
                lastI = i;
                lastJ = bestJ;
            }
        }

        // If multiple matches found and progression in slice2 is reversed relative to slice1
        if (matchCount >= 3 && firstI != -1 && lastI > firstI && firstJ > lastJ) {
            double overlapDist = computePolylineDistanceMeters(slice1.subList(firstI, lastI + 1));
            return overlapDist >= minOverlapMeters;
        }

        return false;
    }

    private List<PolylineDecoder.LatLng> resolvePolylinePointsForNode(RouteNode node) {
        if (node.getPolylinePoints() != null && !node.getPolylinePoints().isEmpty()) {
            return node.getPolylinePoints();
        }
        Bus busEntity = busRepository.findById(node.getBusId()).orElse(null);
        return resolvePolylinePoints(busEntity);
    }

    private Map<String, Integer> getDiskLevels(String centerHex, int maxRing) {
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

    /**
     * Passenger sorting options:
     * - "MIN_TRANSFERS": Fewest transfers first, then lowest walk distance.
     * - "MIN_WALK": Lowest total walking distance first.
     * - "FASTEST": Lowest total duration first.
     * - "RECOMMENDED": Balanced score favoring 0-transfers, live buses, and low friction.
     */
    private void sortJourneyPlans(List<JourneyPlan> plans, String sortBy) {
        if (sortBy == null || sortBy.isBlank()) sortBy = "RECOMMENDED";
        final String mode = sortBy.trim().toUpperCase();

        plans.sort((a, b) -> {
            switch (mode) {
                case "MIN_TRANSFERS": {
                    int cmp = Integer.compare(a.getTransfers(), b.getTransfers());
                    if (cmp != 0) return cmp;
                    cmp = Integer.compare(a.getTotalWalkMeters(), b.getTotalWalkMeters());
                    if (cmp != 0) return cmp;
                    return Integer.compare(a.getTotalDurationMinutes(), b.getTotalDurationMinutes());
                }
                case "MIN_WALK": {
                    int cmp = Integer.compare(a.getTotalWalkMeters(), b.getTotalWalkMeters());
                    if (cmp != 0) return cmp;
                    cmp = Integer.compare(a.getTransfers(), b.getTransfers());
                    if (cmp != 0) return cmp;
                    return Integer.compare(a.getTotalDurationMinutes(), b.getTotalDurationMinutes());
                }
                case "FASTEST": {
                    int cmp = Integer.compare(a.getTotalDurationMinutes(), b.getTotalDurationMinutes());
                    if (cmp != 0) return cmp;
                    cmp = Integer.compare(a.getTransfers(), b.getTransfers());
                    if (cmp != 0) return cmp;
                    return Integer.compare(a.getTotalWalkMeters(), b.getTotalWalkMeters());
                }
                case "RECOMMENDED":
                default: {
                    double scoreA = (a.getTransfers() * 18.0) + a.getTotalDurationMinutes() + (a.getTotalWalkMeters() / 80.0) - (a.isHasLiveBus() ? 5.0 : 0.0);
                    double scoreB = (b.getTransfers() * 18.0) + b.getTotalDurationMinutes() + (b.getTotalWalkMeters() / 80.0) - (b.isHasLiveBus() ? 5.0 : 0.0);
                    return Double.compare(scoreA, scoreB);
                }
            }
        });
    }

    /**
     * Resolves human-friendly road point name:
     * If near a known origin/destination/waypoint landmark (<1500m), formats as "Near [City] (Route [No])".
     * Otherwise, formats transparently as "Route [No] [PointType]" without inventing fictitious intermediate stops.
     */
    private String findRoadPointName(Bus bus, double lat, double lng, String routeNumber, String pointType) {
        if (bus == null) {
            return "Route " + (routeNumber != null ? routeNumber : "") + " " + pointType;
        }

        String bestName = null;
        double minDistance = Double.MAX_VALUE;

        if (bus.getOriginLocation() != null) {
            double d = haversineMeters(lat, lng, bus.getOriginLocation().getLatitude(), bus.getOriginLocation().getLongitude());
            if (d < minDistance) {
                minDistance = d;
                String city = bus.getOriginLocation().getCityName();
                String place = bus.getOriginLocation().getPlaceName();
                bestName = (city != null && !city.isBlank()) ? city : place;
            }
        }

        if (bus.getDestinationLocation() != null) {
            double d = haversineMeters(lat, lng, bus.getDestinationLocation().getLatitude(), bus.getDestinationLocation().getLongitude());
            if (d < minDistance) {
                minDistance = d;
                String city = bus.getDestinationLocation().getCityName();
                String place = bus.getDestinationLocation().getPlaceName();
                bestName = (city != null && !city.isBlank()) ? city : place;
            }
        }

        if (bus.getWaypoints() != null) {
            for (RouteWaypoint wp : bus.getWaypoints()) {
                if (wp.getLocation() != null) {
                    double d = haversineMeters(lat, lng, wp.getLocation().getLatitude(), wp.getLocation().getLongitude());
                    if (d < minDistance) {
                        minDistance = d;
                        String city = wp.getLocation().getCityName();
                        String place = wp.getLocation().getPlaceName();
                        bestName = (city != null && !city.isBlank()) ? city : place;
                    }
                }
            }
        }

        if (bestName != null && minDistance < 1500) {
            return "Near " + bestName + " (Route " + (routeNumber != null ? routeNumber : "") + ")";
        }

        return "Route " + (routeNumber != null ? routeNumber : "") + " " + pointType;
    }

    private double haversineMeters(double lat1, double lng1, double lat2, double lng2) {
        final double R = 6371000;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLng = Math.toRadians(lng2 - lng1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) *
                        Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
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
    private boolean isRestrictedExpresswayVertex(List<PolylineDecoder.LatLng> polyPoints, int vertexIndex, String travelDirection) {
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
}
