package com.bustracker.backend.DTOs;

import lombok.Data;
import java.util.List;

@Data
public class BusRegistrationRequest {
    private String plateNumber;
    private String routeNumber;
    private String originCity;
    private String destinationCity;
    private List<String> stops;
}