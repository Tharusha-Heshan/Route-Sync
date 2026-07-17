package com.bustracker.backend.controller;

import com.bustracker.backend.model.TrackingResponse;
import com.bustracker.backend.service.TrackingService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/tracking")
@CrossOrigin(origins = "*")
public class TrackingController {
    private final TrackingService trackingService;

    public TrackingController(TrackingService trackingService) {
        this.trackingService = trackingService;
    }

    @GetMapping("/closest")
    public TrackingResponse getClosestBus(
            @RequestParam double lat,
            @RequestParam double lng,
            @RequestParam String routeId) {
        return trackingService.findClosestBus(lat, lng, routeId);
    }
}
