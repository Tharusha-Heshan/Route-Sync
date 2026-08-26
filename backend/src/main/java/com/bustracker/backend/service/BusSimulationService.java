package com.bustracker.backend.service;

import com.bustracker.backend.handler.BusWebSocketHandler;
import com.bustracker.backend.model.Bus;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

@Service
@EnableScheduling
public class BusSimulationService {

    private final BusWebSocketHandler webSocketHandler;
    private final ObjectMapper objectMapper;

    /*
     * Live bus data exists only in application memory.
     * It is NOT stored in PostgreSQL.
     */
    private final List<Bus> activeBuses = new CopyOnWriteArrayList<>();

    /*
     * Connects a live bus ID to its owner's Firebase UID.
     */
    private final Map<String, String> busOwnerMap = new ConcurrentHashMap<>();

    /*
     * Current live locations are kept separately from the Bus entity.
     *
     * Key   = bus ID
     * Value = current latitude / longitude
     */
    private final Map<String, LiveLocation> liveLocations = new ConcurrentHashMap<>();

    public BusSimulationService(
            BusWebSocketHandler webSocketHandler,
            ObjectMapper objectMapper
    ) {
        this.webSocketHandler = webSocketHandler;
        this.objectMapper = objectMapper;
    }

    /*
     * Broadcast live bus information every 2 seconds.
     */
    @Scheduled(fixedRate = 2000)
    public void runSimulation() {
        try {
            if (activeBuses.isEmpty()) {
                return;
            }

            List<Map<String, Object>> liveBusData = activeBuses.stream()
                    .map(bus -> {
                        LiveLocation loc = liveLocations.getOrDefault(
                                bus.getId(),
                                new LiveLocation(0, 0, 0, 0)
                        );
                        Map<String, Object> map = new java.util.HashMap<>();
                        map.put("id", bus.getId());
                        map.put("plateNumber", bus.getPlateNumber());
                        map.put("routeNumber", bus.getRouteNumber());
                        map.put("latitude", loc.latitude());
                        map.put("longitude", loc.longitude());
                        map.put("speed", loc.speed());
                        map.put("heading", loc.heading());
                        map.put("active", bus.isActive());
                        return map;
                    })
                    .toList();

            /*
             * Send all active buses to passenger clients.
             */
            String allBusesJson = objectMapper.writeValueAsString(liveBusData);

            webSocketHandler.broadcast(allBusesJson);

            /*
             * Group buses by owner.
             */
            Map<String, List<Map<String, Object>>> busesByOwner =
                    new ConcurrentHashMap<>();

            for (Bus bus : activeBuses) {
                String ownerUid = busOwnerMap.get(bus.getId());

                if (ownerUid != null) {
                    busesByOwner
                            .computeIfAbsent(
                                    ownerUid,
                                    key -> new CopyOnWriteArrayList<>()
                            )
                            .add(
                                    liveBusData.stream()
                                            .filter(data -> data.get("id").equals(bus.getId()))
                                            .findFirst()
                                            .orElse(null)
                            );
                }
            }

            /*
             * Send owner-specific live data.
             */
            for (Map.Entry<String, List<Map<String, Object>>> entry :
                    busesByOwner.entrySet()) {

                String json = objectMapper.writeValueAsString(entry.getValue());

                webSocketHandler.broadcastToOwner(
                        entry.getKey(),
                        json
                );
            }

        } catch (Exception e) {
            System.err.println(
                    "Failed to broadcast bus updates: " + e.getMessage()
            );
        }
    }

    /*
     * Return currently active buses.
     */
    public List<Bus> getActiveBuses() {
        return activeBuses;
    }

    /*
     * Add a bus to live memory.
     */
    public Bus registerLiveBus(
            String id,
            String plateNumber,
            String routeNumber,
            String ownerUid
    ) {
        removeBus(id);

        Bus bus = new Bus();

        bus.setId(id);
        bus.setPlateNumber(plateNumber);
        bus.setRouteNumber(routeNumber);
        bus.setActive(true);

        activeBuses.add(bus);
        busOwnerMap.put(id, ownerUid);

        /*
         * Start with an empty live position.
         * The owner's GPS will immediately update this.
         */
        liveLocations.put(
                id,
                new LiveLocation(0, 0, 0, 0)
        );

        return bus;
    }

    /*
     * Update the current live position of a bus.
     *
     * This data stays in application memory.
     */
    public void updateLiveBusLocation(
            String busId,
            double latitude,
            double longitude
    ) {
        updateLiveBusLocation(busId, latitude, longitude, 0.0, 0.0);
    }

    public void updateLiveBusLocation(
            String busId,
            double latitude,
            double longitude,
            double speed,
            double heading
    ) {
        if (!liveLocations.containsKey(busId)) {
            return;
        }

        liveLocations.put(
                busId,
                new LiveLocation(latitude, longitude, speed, heading)
        );
    }

    public LiveLocation getLiveLocation(String busId) {
        return liveLocations.get(busId);
    }

    /*
     * Remove a bus from live tracking.
     */
    public void removeBus(String busId) {
        activeBuses.removeIf(
                bus -> bus.getId().equals(busId)
        );

        busOwnerMap.remove(busId);
        liveLocations.remove(busId);
    }

    /*
     * Simple immutable representation of a live position.
     */
    public record LiveLocation(
            double latitude,
            double longitude,
            double speed,
            double heading
    ) {
    }
}