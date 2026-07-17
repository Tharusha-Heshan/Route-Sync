package com.bustracker.backend.DTOs;

import lombok.Data;

@Data
public class LocationUpdateRequest {
    private double latitude;
    private double longitude;
    private double speed;
    private double heading;
}