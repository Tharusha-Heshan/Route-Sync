package com.bustracker.backend.service.graph;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DirectRouteOption {
    private String busId;
    private String routeNumber;
    private String plateNumber;
    private String busType;
    private String originCity;
    private String destinationCity;
    private String color;

    // Boarding details
    private String boardStopName;
    private double boardStopLat;
    private double boardStopLng;
    private int pickupWalkMeters;
    private int pickupDistanceLevel; // 0 = 0m, 1 = ~300m, 2 = ~600m
    private String pickupHex;

    // Alighting / Drop-off details
    private String alightStopName;
    private double alightStopLat;
    private double alightStopLng;
    private int dropoffWalkMeters;
    private int dropoffDistanceLevel;
    private String dropoffHex;

    // Overall metrics
    private int totalWalkMeters;
    private int totalRideStops;
    private boolean hasLiveBus;

    // Direction ("FORWARD" or "REVERSE")
    private String travelDirection;

    // Dev mode / diagnostic inspection metrics
    private int boardPolylineIndex;
    private int alightPolylineIndex;
    private int totalPolylinePoints;
    private double rideDistanceKm;

    // Route polyline for immediate frontend rendering
    private String routePolyline;
}
