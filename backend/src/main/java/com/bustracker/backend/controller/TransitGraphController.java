package com.bustracker.backend.controller;

import com.bustracker.backend.service.transit.TransitGraphService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/graph")
@CrossOrigin(origins = "*")
public class TransitGraphController {

    private final TransitGraphService transitGraphService;

    public TransitGraphController(TransitGraphService transitGraphService) {
        this.transitGraphService = transitGraphService;
    }

    @GetMapping
    public ResponseEntity<Map<String, Object>> getGraph() {
        return ResponseEntity.ok(transitGraphService.getGraphData());
    }

    @PostMapping("/rebuild")
    public ResponseEntity<Map<String, Object>> rebuildGraph() {
        transitGraphService.rebuildGraph();
        return ResponseEntity.ok(transitGraphService.getGraphData());
    }
}
