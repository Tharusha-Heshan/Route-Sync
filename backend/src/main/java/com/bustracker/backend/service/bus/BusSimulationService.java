package com.bustracker.backend.service.bus;

import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.entity.RouteWaypoint;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.websocket.BusWebSocketHandler;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Lazy;
import org.springframework.data.redis.core.HashOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Live bus tracking state, kept in Redis (not PostgreSQL) so every backend instance sees the same buses:
 * <ul>
 *   <li>{@value #BUSES_KEY}: hash busId -> JSON snapshot of what passengers see about the bus (route, stops,
 *       direction, next trip) plus its owner's UID. Written when a bus starts sharing or its route changes.</li>
 *   <li>{@value #LOCATIONS_KEY}: hash busId -> "lat,lng,speed,heading", written on every GPS fix.</li>
 *   <li>{@value #VERSION_KEY}: bumped on every snapshot change, so instances re-read the snapshots only then.</li>
 * </ul>
 * Every instance runs its own 2 s tick and pushes the shared state to the WebSocket clients connected to it,
 * so a passenger sees an owner's fix whichever instance each of them reaches.
 */
@Service
public class BusSimulationService {

    private static final Logger log = LoggerFactory.getLogger(BusSimulationService.class);

    static final String BUSES_KEY = "live:buses";
    static final String LOCATIONS_KEY = "live:locations";
    static final String VERSION_KEY = "live:version";
    private static final String OWNER_FIELD = "ownerUid";

    private final BusWebSocketHandler webSocketHandler;
    private final ObjectMapper objectMapper;
    private final BusRepository busRepository;
    private final StringRedisTemplate redis;
    private final HashOperations<String, String, String> hashes;

    // Local copy of the snapshots, refreshed when VERSION_KEY changes.
    private volatile String cachedVersion = null;
    private volatile Map<String, Map<String, Object>> cachedBuses = Map.of();

    public BusSimulationService(
            BusWebSocketHandler webSocketHandler,
            ObjectMapper objectMapper,
            @Lazy BusRepository busRepository,
            StringRedisTemplate redis
    ) {
        this.webSocketHandler = webSocketHandler;
        this.objectMapper = objectMapper;
        this.busRepository = busRepository;
        this.redis = redis;
        this.hashes = redis.opsForHash();
    }

    /**
     * Brings Redis in line with the database: every bus marked active is live (keeping the position it already
     * has, since another instance may be tracking it), and live buses no longer active are dropped.
     */
    @PostConstruct
    public void initActiveBuses() {
        try {
            Set<String> activeIds = new HashSet<>();
            for (Bus bus : busRepository.findByActiveTrue()) {
                activeIds.add(bus.getId());
                String ownerUid = bus.getOwner() != null ? bus.getOwner().getFirebaseUid() : null;
                hashes.put(BUSES_KEY, bus.getId(), snapshotJson(bus, ownerUid));
                hashes.putIfAbsent(LOCATIONS_KEY, bus.getId(), originLocation(bus).encode());
            }
            for (String liveId : hashes.keys(BUSES_KEY)) {
                if (!activeIds.contains(liveId)) {
                    hashes.delete(BUSES_KEY, liveId);
                    hashes.delete(LOCATIONS_KEY, liveId);
                }
            }
            bumpVersion();
        } catch (Exception e) {
            log.error("Failed to initialize live buses from the database: {}", e.getMessage());
        }
    }

    /*
     * Push live bus information to this instance's WebSocket clients every 2 seconds.
     */
    @Scheduled(fixedRate = 2000)
    public void runSimulation() {
        if (!webSocketHandler.hasSessions()) return;
        try {
            Map<String, Map<String, Object>> buses = liveBuses();
            if (buses.isEmpty()) {
                webSocketHandler.broadcast("[]");
                return;
            }
            Map<String, String> locations = hashes.entries(LOCATIONS_KEY);

            List<Map<String, Object>> allBuses = new ArrayList<>();
            Map<String, List<Map<String, Object>>> busesByOwner = new HashMap<>();
            for (Map.Entry<String, Map<String, Object>> entry : buses.entrySet()) {
                LiveLocation loc = LiveLocation.decode(locations.get(entry.getKey()));
                Map<String, Object> data = new LinkedHashMap<>(entry.getValue());
                Object ownerUid = data.remove(OWNER_FIELD);
                data.put("latitude", loc.latitude());
                data.put("longitude", loc.longitude());
                data.put("speed", loc.speed());
                data.put("heading", loc.heading());
                allBuses.add(data);
                if (ownerUid != null) {
                    busesByOwner.computeIfAbsent(ownerUid.toString(), k -> new ArrayList<>()).add(data);
                }
            }

            // All live buses to passengers, and each owner's own buses to that owner's dashboard.
            webSocketHandler.broadcast(objectMapper.writeValueAsString(allBuses));
            for (Map.Entry<String, List<Map<String, Object>>> entry : busesByOwner.entrySet()) {
                webSocketHandler.broadcastToOwner(entry.getKey(), objectMapper.writeValueAsString(entry.getValue()));
            }
        } catch (Exception e) {
            log.warn("Failed to broadcast bus updates: {}", e.getMessage());
        }
    }

    /*
     * Put a bus on live tracking (or refresh it), starting at its origin. Callers that want to keep the
     * current position restore it with updateLiveBusLocation.
     */
    public Bus registerLiveBus(Bus bus, String ownerUid) {
        return registerLiveBus(bus, ownerUid, originLocation(bus));
    }

    /** Put a bus on live tracking (or refresh it) at the given position. */
    public Bus registerLiveBus(Bus bus, String ownerUid, LiveLocation start) {
        bus.setActive(true);
        hashes.put(BUSES_KEY, bus.getId(), snapshotJson(bus, ownerUid));
        hashes.put(LOCATIONS_KEY, bus.getId(), start.encode());
        bumpVersion();

        // Immediate broadcast so this instance's clients receive the new bus instantly
        runSimulation();
        return bus;
    }

    public void updateLiveBusLocation(String busId, double latitude, double longitude) {
        updateLiveBusLocation(busId, latitude, longitude, 0.0, 0.0);
    }

    /** Updates the position of a live bus; ignored when the bus isn't live. */
    public void updateLiveBusLocation(String busId, double latitude, double longitude, double speed, double heading) {
        if (!hashes.hasKey(BUSES_KEY, busId)) {
            return;
        }
        hashes.put(LOCATIONS_KEY, busId, new LiveLocation(latitude, longitude, speed, heading).encode());
    }

    /** Swaps in an updated copy of a live bus (e.g. a new travel direction) without moving it. */
    public void refreshLiveBus(Bus bus) {
        String current = hashes.get(BUSES_KEY, bus.getId());
        if (current == null) return;
        Object ownerUid = parseSnapshot(current).get(OWNER_FIELD);
        hashes.put(BUSES_KEY, bus.getId(), snapshotJson(bus, ownerUid != null ? ownerUid.toString() : null));
        bumpVersion();
    }

    /** Current position of a live bus, or null when it isn't live. */
    public LiveLocation getLiveLocation(String busId) {
        String value = hashes.get(LOCATIONS_KEY, busId);
        return value == null ? null : LiveLocation.decode(value);
    }

    /*
     * Remove a bus from live tracking.
     */
    public void removeBus(String busId) {
        hashes.delete(BUSES_KEY, busId);
        hashes.delete(LOCATIONS_KEY, busId);
        bumpVersion();

        // Immediate broadcast so this instance's clients see the removal instantly
        runSimulation();
    }

    // ---------------------------------------------------------------------------------------------

    private void bumpVersion() {
        redis.opsForValue().increment(VERSION_KEY);
    }

    /** Snapshots of all live buses by id (sorted, for a stable order), re-read only when they changed. */
    private Map<String, Map<String, Object>> liveBuses() {
        String version = redis.opsForValue().get(VERSION_KEY);
        if (version != null && version.equals(cachedVersion)) {
            return cachedBuses;
        }
        Map<String, Map<String, Object>> buses = new TreeMap<>();
        hashes.entries(BUSES_KEY).forEach((id, json) -> buses.put(id, parseSnapshot(json)));
        cachedBuses = Collections.unmodifiableMap(buses);
        cachedVersion = version;
        return cachedBuses;
    }

    private Map<String, Object> parseSnapshot(String json) {
        try {
            return objectMapper.readValue(json, new TypeReference<LinkedHashMap<String, Object>>() {});
        } catch (Exception e) {
            log.warn("Unreadable live bus snapshot: {}", e.getMessage());
            return new LinkedHashMap<>();
        }
    }

    /** What passengers see about a bus, in its current direction of travel, plus the owner's UID. */
    private String snapshotJson(Bus bus, String ownerUid) {
        boolean isReverse = "REVERSE".equalsIgnoreCase(bus.getTravelDirection());
        var originLoc = isReverse ? bus.getDestinationLocation() : bus.getOriginLocation();
        var destLoc = isReverse ? bus.getOriginLocation() : bus.getDestinationLocation();

        List<RouteWaypoint> currentWaypoints = bus.getWaypoints() == null
                ? Collections.emptyList()
                : new ArrayList<>(bus.getWaypoints());
        if (isReverse) Collections.reverse(currentWaypoints);

        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", bus.getId());
        map.put("plateNumber", bus.getPlateNumber());
        map.put("routeNumber", bus.getRouteNumber());
        map.put("busType", bus.getBusType() != null ? bus.getBusType() : "Standard");
        map.put("mock", bus.isMock()); // simulated demo bus: the app labels it so visitors don't take it for a real one
        map.put("originCity", originLoc != null ? originLoc.getCityName() : null);
        map.put("destinationCity", destLoc != null ? destLoc.getCityName() : null);
        map.put("originLocation", originLoc);
        map.put("destinationLocation", destLoc);
        map.put("waypoints", currentWaypoints);
        map.put("active", true);
        map.put("travelDirection", bus.getTravelDirection() != null ? bus.getTravelDirection() : "FORWARD");
        map.put("nextDepartureTime", bus.getNextDepartureTime());
        map.put("nextTripDirection", bus.getNextTripDirection());
        map.put("routePolyline", bus.getRoutePolyline());
        map.put(OWNER_FIELD, ownerUid);
        try {
            return objectMapper.writeValueAsString(map);
        } catch (Exception e) {
            throw new IllegalStateException("Could not serialize live bus " + bus.getId(), e);
        }
    }

    private static LiveLocation originLocation(Bus bus) {
        return bus.getOriginLocation() != null
                ? new LiveLocation(bus.getOriginLocation().getLatitude(), bus.getOriginLocation().getLongitude(), 0, 0)
                : new LiveLocation(0, 0, 0, 0);
    }

    public record LiveLocation(
            double latitude,
            double longitude,
            double speed,
            double heading
    ) {
        String encode() {
            return latitude + "," + longitude + "," + speed + "," + heading;
        }

        static LiveLocation decode(String value) {
            if (value == null) return new LiveLocation(0, 0, 0, 0);
            String[] p = value.split(",");
            try {
                return new LiveLocation(Double.parseDouble(p[0]), Double.parseDouble(p[1]),
                        Double.parseDouble(p[2]), Double.parseDouble(p[3]));
            } catch (RuntimeException e) {
                return new LiveLocation(0, 0, 0, 0);
            }
        }
    }
}
