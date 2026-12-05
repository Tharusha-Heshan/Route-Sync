package com.bustracker.backend.service.transit;

import com.bustracker.backend.dto.response.JourneyLeg;
import com.bustracker.backend.dto.response.JourneyPlan;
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
 * Multi-leg journey planning over the transit graph: direct rides, one and two transfers,
 * de-duplicated into options with all bus-level variants attached for the client to time.
 */
@Service
public class JourneyPlannerService {

    private static final Logger log = LoggerFactory.getLogger(JourneyPlannerService.class);
    private static final int H3_RESOLUTION = TransitGraphService.H3_RESOLUTION;

    private final TransitGraphService graph;
    private final BusRepository busRepository;
    /** Live, read-only view of the graph's route nodes. */
    private final Map<String, RouteNode> nodes;
    private final H3Core h3;
    public JourneyPlannerService(TransitGraphService graph, BusRepository busRepository) {
        this.graph = graph;
        this.busRepository = busRepository;
        this.nodes = graph.nodesView();
        this.h3 = graph.h3();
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

        // 5. Drop options whose extra buses only replace a walk ("stay on the bus and walk" is as good)
        results = withoutNeedlessTransfers(results);

        // 6. When a direct bus exists, two-transfer options are not worth showing
        results = withoutTwoTransfersWhenDirect(results);

        // 7. Rank and Sort
        sortJourneyPlans(results, sortBy);

        return results;
    }

    private static final int MAX_PLAN_VARIANTS = 15;

    // An option that just stays on the bus and walks the rest beats one that adds buses for the last part, unless
    // the extra buses save a real amount of walking or time (each change also costs waiting at the stop).
    private static final int STAY_ON_EXTRA_WALK_M = 400;
    private static final int STAY_ON_MINUTES_PER_TRANSFER = 10;

    /**
     * Removes an option when another option rides the same first bus(es) and simply stops there (its route
     * sequence is a prefix of this one, e.g. "138" vs "138 -> 154"), walking at most STAY_ON_EXTRA_WALK_M more
     * and taking at most STAY_ON_MINUTES_PER_TRANSFER longer per change it avoids. Since the kept option uses the
     * same first buses, this never removes the only option a passenger can catch.
     */
    private static List<JourneyPlan> withoutNeedlessTransfers(List<JourneyPlan> plans) {
        List<JourneyPlan> kept = new ArrayList<>();
        for (JourneyPlan plan : plans) {
            List<String> routes = transitRoutes(plan);
            boolean needless = false;
            for (JourneyPlan shorter : plans) {
                if (shorter == plan) continue;
                List<String> shorterRoutes = transitRoutes(shorter);
                if (shorterRoutes.isEmpty() || shorterRoutes.size() >= routes.size()) continue;
                if (!routes.subList(0, shorterRoutes.size()).equals(shorterRoutes)) continue;
                int changesAvoided = routes.size() - shorterRoutes.size();
                if (shorter.getTotalWalkMeters() <= plan.getTotalWalkMeters() + STAY_ON_EXTRA_WALK_M
                        && shorter.getTotalDurationMinutes() <= plan.getTotalDurationMinutes() + STAY_ON_MINUTES_PER_TRANSFER * changesAvoided) {
                    needless = true;
                    break;
                }
            }
            if (!needless) kept.add(plan);
        }
        return kept;
    }

    /**
     * Drops options with two or more transfers when at least one direct (no-transfer) option exists.
     * Without a direct option, one- and two-transfer options are all kept.
     */
    private static List<JourneyPlan> withoutTwoTransfersWhenDirect(List<JourneyPlan> plans) {
        boolean hasDirect = plans.stream().anyMatch(p -> p.getTransfers() == 0);
        if (!hasDirect) return plans;
        List<JourneyPlan> kept = new ArrayList<>();
        for (JourneyPlan plan : plans) {
            if (plan.getTransfers() < 2) kept.add(plan);
        }
        return kept;
    }

    private static List<String> transitRoutes(JourneyPlan plan) {
        List<String> routes = new ArrayList<>();
        if (plan.getLegs() == null) return routes;
        for (JourneyLeg leg : plan.getLegs()) {
            if (!"WALK".equals(leg.getLegType())) routes.add(String.valueOf(leg.getRouteNumber()).toUpperCase());
        }
        return routes;
    }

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

        // Step A: Check if currentNode can deliver to destination (H3 cells near it, or a stop within walking distance)
        String dir = currentNode.getTravelDirection();
        int walkableStop = walkableStopTowardsDestination(currentPoly, dir, currentBoardVertex, destLat, destLng);
        List<Integer> destIndices = destMatchesByRoute.getOrDefault(currentNode.getBusId(), Collections.emptyList());
        if (!destIndices.isEmpty() || walkableStop >= 0) {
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
                        if (w < minDropoffWalk && w <= MAX_FINAL_WALK_M) {
                            minDropoffWalk = w;
                            bestAlightHexIdx = dHexIdx;
                            bestAlightVertex = aVertex;
                        }
                    }
                }
            }

            if (bestAlightVertex < 0) {
                // The destination cells don't touch this route, but it still passes within walking distance.
                bestAlightVertex = walkableStop;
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
                if (routeAlreadyRidden(currentHops, nextNode)) continue; // e.g. 100 -> 176 -> 100

                TransferCandidate transfer = findBestDownstreamTransfer(
                        currentNode, nextNode, currentBoardHexIdx, currentBoardVertex
                );
                if (transfer == null) continue;

                // Staying on this bus already brings the passenger within walking distance of the destination by
                // the time they would change: the next bus would only cover a walkable stretch, so skip it.
                if (walkableStop >= 0 && reachesWalkingRangeBy(currentPoly, dir, currentBoardVertex, transfer.fromVertex, destLat, destLng)) {
                    continue;
                }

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

    /** Longest walk from the last bus stop to the destination that a plan may end with. */
    private static final double MAX_FINAL_WALK_M = 800.0;

    /**
     * Closest point after boardVertex (in travel direction, to the end of the route) where the bus can stop,
     * if it is within MAX_FINAL_WALK_M of the destination; otherwise -1.
     */
    private int walkableStopTowardsDestination(List<PolylineDecoder.LatLng> poly, String dir, int boardVertex,
                                               double destLat, double destLng) {
        int step = "REVERSE".equalsIgnoreCase(dir) ? -1 : 1;
        int best = -1;
        double bestMeters = MAX_FINAL_WALK_M;
        for (int v = boardVertex + step; v >= 0 && v < poly.size(); v += step) {
            PolylineDecoder.LatLng pt = poly.get(v);
            double d = haversineMeters(destLat, destLng, pt.latitude(), pt.longitude());
            if (d <= bestMeters && !isRestrictedExpresswayVertex(poly, v, dir)) {
                bestMeters = d;
                best = v;
            }
        }
        return best;
    }

    /** Whether the ride from boardVertex up to and including alightVertex passes a stop within walking distance of the destination. */
    private boolean reachesWalkingRangeBy(List<PolylineDecoder.LatLng> poly, String dir, int boardVertex, int alightVertex,
                                          double destLat, double destLng) {
        if (alightVertex < 0 || alightVertex >= poly.size()) return false;
        PolylineDecoder.LatLng alight = poly.get(alightVertex);
        if (haversineMeters(destLat, destLng, alight.latitude(), alight.longitude()) <= MAX_FINAL_WALK_M
                && !isRestrictedExpresswayVertex(poly, alightVertex, dir)) {
            return true;
        }
        return ridePassesNear(poly, dir, boardVertex, alightVertex, destLat, destLng, MAX_FINAL_WALK_M);
    }

    /** A journey never rides the same route twice; coming back to it means the detour was pointless. */
    private static boolean routeAlreadyRidden(List<TransitHopSpec> hops, RouteNode next) {
        for (TransitHopSpec hop : hops) {
            if (hop.fromNode.getRouteNumber().equalsIgnoreCase(next.getRouteNumber())) return true;
        }
        return false;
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

    // ---- Graph access ----

    private List<Integer> getVerticesInOrNearHex(List<PolylineDecoder.LatLng> poly, String hex) {
        return graph.getVerticesInOrNearHex(poly, hex);
    }

    private boolean isRestrictedExpresswayVertex(List<PolylineDecoder.LatLng> polyPoints, int vertexIndex, String travelDirection) {
        return graph.isRestrictedExpresswayVertex(polyPoints, vertexIndex, travelDirection);
    }

    private List<PolylineDecoder.LatLng> resolvePolylinePointsForNode(RouteNode node) {
        return graph.resolvePolylinePointsForNode(node);
    }

    private Map<String, Integer> getDiskLevels(String centerHex, int maxRing) {
        return graph.getDiskLevels(centerHex, maxRing);
    }

    private int findClosestDownstreamVertex(List<PolylineDecoder.LatLng> poly, int startVertex, String travelDirection, double targetLat, double targetLng) {
        return graph.findClosestDownstreamVertex(poly, startVertex, travelDirection, targetLat, targetLng);
    }

    private int findClosestDownstreamVertex(List<PolylineDecoder.LatLng> poly, int startVertex, String travelDirection, double targetLat, double targetLng, String targetHex) {
        return graph.findClosestDownstreamVertex(poly, startVertex, travelDirection, targetLat, targetLng, targetHex);
    }
}
