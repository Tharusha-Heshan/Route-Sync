package com.bustracker.backend.service.mock;

import com.bustracker.backend.model.Bus;
import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.service.BusSimulationService;
import com.bustracker.backend.service.mock.PolylineDecoder.LatLng;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class MockBusSimulationWorker {

    private static final Logger log = LoggerFactory.getLogger(MockBusSimulationWorker.class);

    private static final List<String> MOCK_BUS_IDS = List.of(
            "MOCK-BUS-138",
            "MOCK-BUS-176",
            "MOCK-BUS-154"
    );

    private final BusRepository busRepository;
    private final BusSimulationService simulationService;

    @Value("${app.mock-buses.simulation-enabled:true}")
    private boolean simulationEnabled;

    private static class MockBusState {
        String busId;
        List<LatLng> path;
        int currentIndex;
        boolean movingForward;
        double speedKmH;

        MockBusState(String busId, List<LatLng> path, int startIndex, boolean movingForward, double speedKmH) {
            this.busId = busId;
            this.path = path;
            this.currentIndex = startIndex;
            this.movingForward = movingForward;
            this.speedKmH = speedKmH;
        }
    }

    private final Map<String, MockBusState> mockStates = new ConcurrentHashMap<>();
    private boolean initialized = false;

    public MockBusSimulationWorker(BusRepository busRepository, BusSimulationService simulationService) {
        this.busRepository = busRepository;
        this.simulationService = simulationService;
    }

    @Scheduled(fixedRate = 2500, initialDelay = 4000)
    public void tickSimulation() {
        if (!simulationEnabled) {
            return;
        }

        if (!initialized) {
            initializeMockBuses();
        }

        for (MockBusState state : mockStates.values()) {
            if (state.path == null || state.path.isEmpty()) {
                continue;
            }

            int nextIndex;
            if (state.movingForward) {
                nextIndex = state.currentIndex + 1;
                if (nextIndex >= state.path.size()) {
                    state.movingForward = false;
                    nextIndex = Math.max(0, state.path.size() - 2);
                    updateBusDirection(state.busId, "REVERSE");
                }
            } else {
                nextIndex = state.currentIndex - 1;
                if (nextIndex < 0) {
                    state.movingForward = true;
                    nextIndex = Math.min(1, state.path.size() - 1);
                    updateBusDirection(state.busId, "FORWARD");
                }
            }

            LatLng currentPos = state.path.get(state.currentIndex);
            LatLng nextPos = state.path.get(nextIndex);

            double heading = PolylineDecoder.computeHeading(currentPos, nextPos);
            state.currentIndex = nextIndex;

            simulationService.updateLiveBusLocation(
                    state.busId,
                    nextPos.latitude(),
                    nextPos.longitude(),
                    state.speedKmH,
                    heading
            );
        }
    }

    private synchronized void initializeMockBuses() {
        for (String busId : MOCK_BUS_IDS) {
            var busOpt = busRepository.findById(busId);
            if (busOpt.isEmpty()) {
                continue;
            }

            Bus bus = busOpt.get();
            if (!bus.isActive()) {
                continue;
            }

            List<LatLng> decodedPath = PolylineDecoder.decode(bus.getRoutePolyline());
            if (decodedPath.isEmpty()) {
                continue;
            }

            // Stagger initial positions so buses don't all start at point 0
            int startIndex = 0;
            if ("MOCK-BUS-176".equals(busId)) {
                startIndex = decodedPath.size() / 3;
            } else if ("MOCK-BUS-154".equals(busId)) {
                startIndex = (decodedPath.size() * 2) / 3;
            }

            double initialSpeed = 35.0 + (Math.random() * 15.0); // 35-50 km/h
            mockStates.put(busId, new MockBusState(busId, decodedPath, startIndex, true, initialSpeed));

            String ownerUid = bus.getOwner() != null ? bus.getOwner().getFirebaseUid() : "mock-system";
            simulationService.registerLiveBus(bus, ownerUid);

            LatLng initialPoint = decodedPath.get(startIndex);
            simulationService.updateLiveBusLocation(busId, initialPoint.latitude(), initialPoint.longitude(), initialSpeed, 0);

            log.info("Initialized mock bus [{}] at index {}/{} on route {}",
                    bus.getPlateNumber(), startIndex, decodedPath.size(), bus.getRouteNumber());
        }

        if (!mockStates.isEmpty()) {
            initialized = true;
            log.info("Mock bus simulation active with {} buses", mockStates.size());
        }
    }

    private void updateBusDirection(String busId, String direction) {
        try {
            busRepository.findById(busId).ifPresent(bus -> {
                bus.setTravelDirection(direction);
                busRepository.save(bus);
            });
        } catch (Exception e) {
            log.warn("Failed to persist travel direction flip for {}: {}", busId, e.getMessage());
        }
    }

    public boolean isSimulationEnabled() {
        return simulationEnabled;
    }

    public void setSimulationEnabled(boolean enabled) {
        this.simulationEnabled = enabled;
    }

    public int getActiveMockCount() {
        return mockStates.size();
    }

    public synchronized void reloadMockBuses() {
        mockStates.clear();
        initialized = false;
        initializeMockBuses();
    }
}
