package com.bustracker.backend.service.graph;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class JourneyLeg {
    // "WALK" or "TRANSIT"
    private String legType;

    // Transit metadata (only when legType == "TRANSIT")
    private String busId;
    private String routeNumber;
    private String plateNumber;
    private String busType;
    private String color;
    private String travelDirection; // "FORWARD" or "REVERSE"
    private boolean hasLiveBus;

    // Start point
    private String fromName;
    private double fromLat;
    private double fromLng;

    // End point
    private String toName;
    private double toLat;
    private double toLng;

    // Metrics for this leg
    private int distanceMeters;
    private int durationMinutes;

    // H3 distance level for walks: 0 = 0m, 1 = ~300m, 2 = ~600m
    private int distanceLevel;

    // Road polyline for map rendering (encoded polyline)
    private String polyline;

    // Vertices indices along bus route polyline
    private int startPolylineIndex;
    private int endPolylineIndex;
}
