package com.bustracker.backend.service.graph;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class JourneyPlan {
    private String id;
    private String title;
    private String summary;
    private int transfers;
    private int totalWalkMeters;
    private double totalTransitKm;
    private int totalDurationMinutes;
    private boolean hasLiveBus;
    private List<JourneyLeg> legs;

    // Direct helper accessors for 0-transfer compatibility with UI
    private String primaryRouteNumber;
    private String primaryColor;
}
