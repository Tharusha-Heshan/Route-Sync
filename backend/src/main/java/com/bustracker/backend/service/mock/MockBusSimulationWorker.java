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
        List<Bus> allBuses = busRepository.findAll();
        for (Bus bus : allBuses) {
            if (bus.getId() != null && bus.getId().startsWith("MOCK-BUS-")) {
                registerMockBusInSimulation(bus);
            }
        }

        if (!mockStates.isEmpty()) {
            initialized = true;
            log.info("Mock bus simulation active with {} buses", mockStates.size());
        }
    }

    public synchronized void registerMockBusInSimulation(Bus bus) {
        if (bus == null || !bus.isActive()) {
            return;
        }

        List<LatLng> decodedPath = PolylineDecoder.decode(bus.getRoutePolyline());
        if (decodedPath.isEmpty()) {
            return;
        }

        int startIndex = 0;
        if (decodedPath.size() > 5) {
            startIndex = Math.abs(bus.getId().hashCode()) % decodedPath.size();
        }

        double initialSpeed = 35.0 + (Math.random() * 15.0); // 35-50 km/h
        boolean isForward = !"REVERSE".equalsIgnoreCase(bus.getTravelDirection());
        mockStates.put(bus.getId(), new MockBusState(bus.getId(), decodedPath, startIndex, isForward, initialSpeed));

        String ownerUid = bus.getOwner() != null ? bus.getOwner().getFirebaseUid() : "mock-system";
        simulationService.registerLiveBus(bus, ownerUid);

        LatLng initialPoint = decodedPath.get(startIndex);
        simulationService.updateLiveBusLocation(bus.getId(), initialPoint.latitude(), initialPoint.longitude(), initialSpeed, 0);

        log.info("Registered & driving mock bus [{}] at index {}/{} on route {}",
                bus.getPlateNumber(), startIndex, decodedPath.size(), bus.getRouteNumber());
    }

    public synchronized void unregisterMockBus(String busId) {
        if (busId == null) return;
        mockStates.remove(busId);
        simulationService.removeBus(busId);
        log.info("Unregistered mock bus [{}] from simulation", busId);
    }

    private void updateBusDirection(String busId, String direction) {
        // Direction is transient simulation state - no need to persist it.
        // Persisting caused a race where a tick could re-save a just-deleted bus.
        log.trace("Bus [{}] direction flipped to {}", busId, direction);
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
