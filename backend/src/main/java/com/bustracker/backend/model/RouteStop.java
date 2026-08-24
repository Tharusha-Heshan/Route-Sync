package com.bustracker.backend.model;

import jakarta.persistence.*;
import lombok.*;

@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class RouteStop {

    @Embedded
    @AttributeOverrides({
            @AttributeOverride(
                    name = "placeId",
                    column = @Column(name = "place_id")
            ),
            @AttributeOverride(
                    name = "placeName",
                    column = @Column(name = "place_name")
            ),
            @AttributeOverride(
                    name = "formattedAddress",
                    column = @Column(name = "formatted_address")
            ),
            @AttributeOverride(
                    name = "cityName",
                    column = @Column(name = "city_name")
            ),
            @AttributeOverride(
                    name = "latitude",
                    column = @Column(name = "latitude")
            ),
            @AttributeOverride(
                    name = "longitude",
                    column = @Column(name = "longitude")
            )
    })
    private RouteLocation location;

    @Column(name = "order_index", nullable = false)
    private int orderIndex;
}