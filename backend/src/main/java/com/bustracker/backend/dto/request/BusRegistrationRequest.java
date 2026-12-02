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
    // The road path and H3 cells are computed by the server from the stops; clients can't send them.


    @Data
    public static class RouteLocationRequest {
        private String placeId;
        private String placeName;
        private String cityName;
        private double latitude;
        private double longitude;
    }
}