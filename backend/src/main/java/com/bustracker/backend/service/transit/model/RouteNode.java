package com.bustracker.backend.service.transit.model;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RouteNode {
    private String busId;
    private String routeNumber;
    private String plateNumber;
    private String busType;
    private String originCity;
    private String destinationCity;
    private String color;
    private int totalHexagons;
    private List<String> h3Cells;
    private List<com.bustracker.backend.util.PolylineDecoder.LatLng> polylinePoints;
    private boolean active;
    @Builder.Default
    private String travelDirection = "FORWARD";
}
