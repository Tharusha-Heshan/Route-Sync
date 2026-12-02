package com.bustracker.backend.controller;

import com.bustracker.backend.dto.response.DirectRouteOption;
import com.bustracker.backend.dto.response.JourneyPlan;
import com.bustracker.backend.service.transit.DirectRouteService;
import com.bustracker.backend.service.transit.JourneyPlannerService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/journey")
@CrossOrigin(origins = "*")
public class JourneyController {

    private final DirectRouteService directRouteService;
    private final JourneyPlannerService journeyPlannerService;

    public JourneyController(DirectRouteService directRouteService, JourneyPlannerService journeyPlannerService) {
        this.directRouteService = directRouteService;
        this.journeyPlannerService = journeyPlannerService;
    }

    /**
     * Phase 1: Smart Direct Bus Route Matching
     * GET /api/journey/direct?originLat=...&originLng=...&destLat=...&destLng=...
     */
    @GetMapping("/direct")
    public ResponseEntity<List<DirectRouteOption>> getDirectRoutes(
            @RequestParam double originLat,
            @RequestParam double originLng,
            @RequestParam double destLat,
            @RequestParam double destLng
    ) {
        List<DirectRouteOption> matches = directRouteService.findDirectRoutes(originLat, originLng, destLat, destLng);
        return ResponseEntity.ok(matches);
    }

    /**
     * Unified Multi-Transit Journey Planner (0, 1, 2 transfers)
     * GET /api/journey/plan?originLat=...&originLng=...&destLat=...&destLng=...&sortBy=RECOMMENDED|MIN_TRANSFERS|MIN_WALK|FASTEST
     */
    @GetMapping("/plan")
    public ResponseEntity<List<JourneyPlan>> getJourneyPlans(
            @RequestParam double originLat,
            @RequestParam double originLng,
            @RequestParam double destLat,
            @RequestParam double destLng,
            @RequestParam(required = false, defaultValue = "RECOMMENDED") String sortBy
    ) {
        List<JourneyPlan> plans = journeyPlannerService.findJourneyPlans(originLat, originLng, destLat, destLng, sortBy);
        return ResponseEntity.ok(plans);
    }
}
