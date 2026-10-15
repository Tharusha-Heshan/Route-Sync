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
     * Resolves H3 cells from bus entity:
     * 1. Already stored in bus.getH3Cells()
     * 2. Decoded from routePolyline
     * 3. Fallback: stop coordinates
     */
    private List<String> resolveH3Cells(Bus bus) {
        if (bus.getH3Cells() != null && !bus.getH3Cells().isBlank()) {
            try {
                return objectMapper.readValue(bus.getH3Cells(), new TypeReference<List<String>>() {});
            } catch (Exception e) {
                log.warn("[TransitGraph] Could not parse existing h3Cells for bus {}: {}", bus.getId(), e.getMessage());
            }
        }

        if (h3 == null) return Collections.emptyList();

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

    private int getTotalEdgesCount() {
        int count = 0;
        for (List<TransferEdge> edges : adjacencyList.values()) {
            count += edges.size();
        }
        return count;
    }
}
