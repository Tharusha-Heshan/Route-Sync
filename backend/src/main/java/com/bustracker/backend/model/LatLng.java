package com.bustracker.backend.model;

import jakarta.persistence.Embeddable;

@Embeddable
public record LatLng(
        double latitude,
        double longitude
) {}