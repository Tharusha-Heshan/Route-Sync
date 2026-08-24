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

    private final List<Bus> activeBuses = new CopyOnWriteArrayList<>();

    private final Map<String, String> busOwnerMap = new ConcurrentHashMap<>();


    public BusSimulationService(BusWebSocketHandler webSocketHandler, ObjectMapper objectMapper) {
        this.webSocketHandler = webSocketHandler;
        this.objectMapper = objectMapper;
    }


    @Scheduled(fixedRate = 2000)
    public void runSimulation() {

        try {

            if (activeBuses.isEmpty()) {
                return;
            }


            // Broadcast every active bus to passengers
            String allBusesJson = objectMapper.writeValueAsString(activeBuses);

            webSocketHandler.broadcast(allBusesJson);


            // Group buses by owner
            Map<String, List<Bus>> busesByOwner = new ConcurrentHashMap<>();


            for (Bus bus : activeBuses) {

                String ownerUid = busOwnerMap.get(bus.getId());

                if (ownerUid != null) {

                    busesByOwner.computeIfAbsent(ownerUid, key -> new CopyOnWriteArrayList<>()).add(bus);
                }
            }


            // Send owner-specific bus data
            for (Map.Entry<String, List<Bus>> entry : busesByOwner.entrySet()) {

                String json = objectMapper.writeValueAsString(entry.getValue());

                webSocketHandler.broadcastToOwner(entry.getKey(), json);
            }

        } catch (Exception e) {

            System.err.println("Failed to broadcast bus updates: " + e.getMessage());
        }
    }


    public List<Bus> getActiveBuses() {
        return activeBuses;
    }


    public Bus registerLiveBus(String id, String plateNumber, String routeNumber, String ownerUid) {

        removeBus(id);


        Bus bus = new Bus();

        bus.setId(id);
        bus.setPlateNumber(plateNumber);
        bus.setRouteNumber(routeNumber);

        bus.setLatitude(0);
        bus.setLongitude(0);

        bus.setSpeed(0);
        bus.setHeading(0);

        bus.setStatus("ON_TIME");
        bus.setActive(true);


        activeBuses.add(bus);

        busOwnerMap.put(id, ownerUid);


        return bus;
    }


    public void updateLiveBusLocation(String busId, double lat, double lng, double speed, double heading) {

        for (Bus bus : activeBuses) {

            if (bus.getId().equals(busId)) {

                bus.setLatitude(lat);
                bus.setLongitude(lng);
                bus.setSpeed(speed);
                bus.setHeading(heading);

                break;
            }
        }
    }


    public void removeBus(String busId) {

        activeBuses.removeIf(bus -> bus.getId().equals(busId));

        busOwnerMap.remove(busId);
    }
}