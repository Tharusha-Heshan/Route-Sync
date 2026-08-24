package com.bustracker.backend.DTOs;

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


    @Data
    public static class RouteLocationRequest {
        private String placeId;
        private String placeName;
        private String formattedAddress;
        private String cityName;
        private double latitude;
        private double longitude;
    }
}