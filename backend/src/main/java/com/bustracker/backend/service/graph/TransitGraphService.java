package com.bustracker.backend.service.graph;

import com.bustracker.backend.model.Bus;
import com.bustracker.backend.model.RouteWaypoint;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.service.mock.PolylineDecoder;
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

    public TransitGraphService(BusRepository busRepository) {
        this.busRepository = busRepository;
        this.objectMapper = new ObjectMapper();
        try {
            this.h3 = H3Core.newInstance();
        } catch (IOException e) {
            log.error("Failed to initialize Uber H3Core", e);
        }
    }

    @PostConstruct
    public void initGraphFromDatabase() {
        log.info("[TransitGraph] Initializing Transit Graph from database...");
        List<Bus> allBuses = busRepository.findAll();
        for (Bus bus : allBuses) {
            addOrUpdateBusRoute(bus);
        }
        log.info("[TransitGraph] Graph initialized with {} route nodes and {} transfer edges.",
                nodes.size(), getTotalEdgesCount());
    }

    public synchronized void addOrUpdateBusRoute(Bus bus) {
        if (bus == null || bus.getId() == null) return;

        List<String> cells = resolveH3Cells(bus);
        if (cells == null || cells.isEmpty()) {
            log.warn("[TransitGraph] No H3 cells could be resolved for bus: {}", bus.getId());
            return;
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

        // 1. Remove previous entries for this bus if re-registering
        removeBusFromIndex(bus.getId());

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
                .build();

        nodes.put(bus.getId(), node);

        // 2. Index hexagons
        for (int i = 0; i < cells.size(); i++) {
            String hex = cells.get(i);
            hexToRouteIndex.computeIfAbsent(hex, k -> new ConcurrentHashMap<>()).put(bus.getId(), i);
        }

        // 3. Rebuild edges for this bus against all other nodes
        recomputeEdges();
        log.info("[TransitGraph] Added route {} ({}) with {} H3 cells. Total edges now: {}",
                bus.getRouteNumber(), bus.getId(), cells.size(), getTotalEdgesCount());
    }

    public synchronized void removeBus(String busId) {
        if (busId == null) return;
        nodes.remove(busId);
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
            try {
                List<String> ring1 = h3.gridDisk(fromHex, 1);
                for (String neighbor : ring1) {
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
            try {
                List<String> ring2 = h3.gridDisk(fromHex, 2);
                for (String neighbor : ring2) {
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
    private List<PolylineDecoder.LatLng> resolvePolylinePoints(Bus bus) {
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

            // Select direction with minimal walking
            boolean isReverse;
            int bestP, bestD, pLvl, dLvl;
            String matchedPickupHex, matchedDropoffHex;

            if (hasForward && hasReverse) {
                if (bestForwardWalk <= bestReverseWalk) {
                    bestP = bestForwardP;
                    bestD = bestForwardD;
                    pLvl = bestFwdPLvl;
                    dLvl = bestFwdDLvl;
                    matchedPickupHex = bestFwdPHex;
                    matchedDropoffHex = bestFwdDHex;
                    isReverse = false;
                } else {
                    bestP = bestReverseP;
                    bestD = bestReverseD;
                    pLvl = bestRevPLvl;
                    dLvl = bestRevDLvl;
                    matchedPickupHex = bestRevPHex;
                    matchedDropoffHex = bestRevDHex;
                    isReverse = true;
                }
            } else if (hasForward) {
                bestP = bestForwardP;
                bestD = bestForwardD;
                pLvl = bestFwdPLvl;
                dLvl = bestFwdDLvl;
                matchedPickupHex = bestFwdPHex;
                matchedDropoffHex = bestFwdDHex;
                isReverse = false;
            } else {
                bestP = bestReverseP;
                bestD = bestReverseD;
                pLvl = bestRevPLvl;
                dLvl = bestRevDLvl;
                matchedPickupHex = bestRevPHex;
                matchedDropoffHex = bestRevDHex;
                isReverse = true;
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
                // Find closest polyline vertex to origin pin
                double minBoardDist = Double.MAX_VALUE;
                for (int i = 0; i < polyPoints.size(); i++) {
                    PolylineDecoder.LatLng pt = polyPoints.get(i);
                    double dist = haversineMeters(originLat, originLng, pt.latitude(), pt.longitude());
                    if (dist < minBoardDist) {
                        minBoardDist = dist;
                        bestBoardIndex = i;
                    }
                }

                // Find closest polyline vertex to destination pin
                double minAlightDist = Double.MAX_VALUE;
                for (int i = 0; i < polyPoints.size(); i++) {
                    PolylineDecoder.LatLng pt = polyPoints.get(i);
                    double dist = haversineMeters(destLat, destLng, pt.latitude(), pt.longitude());
                    if (dist < minAlightDist) {
                        minAlightDist = dist;
                        bestAlightIndex = i;
                    }
                }

                if (bestBoardIndex >= 0) {
                    boardLat = polyPoints.get(bestBoardIndex).latitude();
                    boardLng = polyPoints.get(bestBoardIndex).longitude();
                    pickupWalkMeters = (int) Math.round(minBoardDist);
                }
                if (bestAlightIndex >= 0) {
                    alightLat = polyPoints.get(bestAlightIndex).latitude();
                    alightLng = polyPoints.get(bestAlightIndex).longitude();
                    dropoffWalkMeters = (int) Math.round(minAlightDist);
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

            // Direction based on polyline index progression: forward if board <= alight, reverse if return trip
            String travelDirection = (bestBoardIndex <= bestAlightIndex) ? "FORWARD" : "REVERSE";
            String originCity = "REVERSE".equals(travelDirection) ? node.getDestinationCity() : node.getOriginCity();
            String destinationCity = "REVERSE".equals(travelDirection) ? node.getOriginCity() : node.getDestinationCity();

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
}
