package com.bustracker.backend.service.mock;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/dev/mock-buses")
@CrossOrigin(origins = "*")
public class MockBusController {

    private final MockBusSimulationWorker simulationWorker;
    private final MockBusSeeder seeder;

    public MockBusController(MockBusSimulationWorker simulationWorker, MockBusSeeder seeder) {
        this.simulationWorker = simulationWorker;
        this.seeder = seeder;
    }

    @GetMapping("/status")
    public ResponseEntity<Map<String, Object>> getStatus() {
        return ResponseEntity.ok(Map.of(
                "simulationEnabled", simulationWorker.isSimulationEnabled(),
                "activeMockBuses", simulationWorker.getActiveMockCount()
        ));
    }

    @PostMapping("/toggle")
    public ResponseEntity<Map<String, Object>> toggleSimulation(@RequestParam(required = false) Boolean enabled) {
        boolean nextState = enabled != null ? enabled : !simulationWorker.isSimulationEnabled();
        simulationWorker.setSimulationEnabled(nextState);
        return ResponseEntity.ok(Map.of(
                "simulationEnabled", simulationWorker.isSimulationEnabled(),
                "activeMockBuses", simulationWorker.getActiveMockCount()
        ));
    }

    @PostMapping("/reseed")
    public ResponseEntity<Map<String, String>> reseed() {
        seeder.run();
        simulationWorker.reloadMockBuses();
        return ResponseEntity.ok(Map.of("status", "reseeding and reload completed"));
    }
}
