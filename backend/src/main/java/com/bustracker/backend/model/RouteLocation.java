package com.bustracker.backend.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.*;

@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class RouteLocation {

    @Column(name = "place_id")
    private String placeId;

    @Column(name = "place_name")
    private String placeName;

    @Column(name = "formatted_address")
    private String formattedAddress;

    @Column(name = "city_name")
    private String cityName;

    private double latitude;

    private double longitude;
}