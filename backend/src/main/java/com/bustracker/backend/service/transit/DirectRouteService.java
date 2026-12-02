package com.bustracker.backend.service.transit;

import com.bustracker.backend.dto.response.DirectRouteOption;
import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.service.transit.model.RouteNode;
import com.bustracker.backend.util.PolylineDecoder;
import com.uber.h3core.H3Core;
import java.util.*;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import static com.bustracker.backend.service.transit.RouteGeometry.*;

/**
 * Single-bus options between two points (no transfers): which buses pass near both the
 * pickup and the drop-off, in the right direction, and where to board and alight.
 */
@Service
public class DirectRouteService {

    private static final Logger log = LoggerFactory.getLogger(DirectRouteService.class);
    private static final int H3_RESOLUTION = TransitGraphService.H3_RESOLUTION;

    private final TransitGraphService graph;
    private final BusRepository busRepository;
    /** Live, read-only view of the graph's route nodes. */
    private final Map<String, RouteNode> nodes;
    private final H3Core h3;
    public DirectRouteService(TransitGraphService graph, BusRepository busRepository) {
        this.graph = graph;
        this.busRepository = busRepository;
        this.nodes = graph.nodesView();
        this.h3 = graph.h3();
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

    // ---- Graph access ----

    private List<Integer> getVerticesInOrNearHex(List<PolylineDecoder.LatLng> poly, String hex) {
        return graph.getVerticesInOrNearHex(poly, hex);
    }

    private boolean isRestrictedExpresswayVertex(List<PolylineDecoder.LatLng> polyPoints, int vertexIndex, String travelDirection) {
        return graph.isRestrictedExpresswayVertex(polyPoints, vertexIndex, travelDirection);
    }

    private List<PolylineDecoder.LatLng> resolvePolylinePoints(Bus bus) {
        return graph.resolvePolylinePoints(bus);
    }

    private int findClosestDownstreamVertex(List<PolylineDecoder.LatLng> poly, int startVertex, String travelDirection, double targetLat, double targetLng) {
        return graph.findClosestDownstreamVertex(poly, startVertex, travelDirection, targetLat, targetLng);
    }

    private int findClosestDownstreamVertex(List<PolylineDecoder.LatLng> poly, int startVertex, String travelDirection, double targetLat, double targetLng, String targetHex) {
        return graph.findClosestDownstreamVertex(poly, startVertex, travelDirection, targetLat, targetLng, targetHex);
    }
}
