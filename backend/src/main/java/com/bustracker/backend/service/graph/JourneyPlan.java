package com.bustracker.backend.service.graph;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder(toBuilder = true)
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

    // Bus ids of the transit legs joined by ">", identifies this bus combination
    private String variantKey;

    // Every bus combination for the same route sequence (null on the variants themselves).
    // The client picks the earliest reachable one from live positions and schedules.
    private List<JourneyPlan> alternatives;
}
