package com.bustracker.backend.dto.request;

import lombok.Data;

import java.util.List;

@Data
public class BusRegistrationRequest {
    private String plateNumber;
    private String routeNumber;
    private String busType;
    private String originCity;
    private String destinationCity;
    private RouteLocationRequest originLocation;
    private RouteLocationRequest destinationLocation;
    private List<RouteLocationRequest> middleStops;
    private String routePolyline;
    private List<String> h3Cells;


    @Data
    public static class RouteLocationRequest {
        private String placeId;
        private String placeName;
        private String cityName;
        private double latitude;
        private double longitude;
    }
}