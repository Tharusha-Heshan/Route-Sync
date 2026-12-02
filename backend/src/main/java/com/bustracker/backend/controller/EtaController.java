package com.bustracker.backend.controller;

import com.bustracker.backend.security.RateLimiter;
import com.bustracker.backend.service.bus.TrafficEtaService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** Traffic-aware arrival estimates, computed on the server so browsers never call Google Routes. */
@RestController
@RequestMapping("/api/eta")
@CrossOrigin(origins = "*")
public class EtaController {

    private static final int REQUESTS_PER_MINUTE = 60;

    private final TrafficEtaService trafficEtaService;
    private final RateLimiter rateLimiter;

    public EtaController(TrafficEtaService trafficEtaService, RateLimiter rateLimiter) {
        this.trafficEtaService = trafficEtaService;
        this.rateLimiter = rateLimiter;
    }

    /** 200 {"minutes": n} with traffic, or 204 when no estimate is available (the app keeps its own). */
    @GetMapping("/traffic")
    public ResponseEntity<?> trafficEta(@RequestParam String busId,
                                        @RequestParam double stopLat,
                                        @RequestParam double stopLng,
                                        HttpServletRequest request) {
        rateLimiter.check("eta:" + request.getRemoteAddr(), REQUESTS_PER_MINUTE, 60_000L);
        Double minutes = trafficEtaService.minutesToStop(busId, stopLat, stopLng);
        return minutes == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(Map.of("minutes", minutes));
    }
}
