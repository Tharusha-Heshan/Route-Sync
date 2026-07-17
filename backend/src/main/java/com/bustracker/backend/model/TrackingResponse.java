package com.bustracker.backend.model;

import lombok.*;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class TrackingResponse {
    private Bus closestBus;
    private double distanceKm;
    private double etaMinutes;
}