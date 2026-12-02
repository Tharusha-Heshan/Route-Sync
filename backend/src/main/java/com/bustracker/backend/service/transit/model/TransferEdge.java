package com.bustracker.backend.service.transit.model;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TransferEdge {
    private String fromRouteId;
    private String fromRouteNumber;
    private String toRouteId;
    private String toRouteNumber;

    // 0 = SAME_HEX, 1 = NEIGHBOR_1 (~300m walk), 2 = NEIGHBOR_2 (~600m walk)
    private int distanceLevel;
    private String transferType;
    private int walkDistanceMeters;

    private String fromHex;
    private String toHex;

    private int fromIndex;
    private int toIndex;
}
