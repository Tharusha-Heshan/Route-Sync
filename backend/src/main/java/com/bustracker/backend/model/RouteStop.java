package com.bustracker.backend.model;

import jakarta.persistence.Embeddable;
import lombok.*;

@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor

@Data
public class RouteStop {
    private String city;
    private double latitude;
    private double longitude;
    private int orderIndex;
}
