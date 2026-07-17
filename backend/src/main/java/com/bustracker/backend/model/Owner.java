package com.bustracker.backend.model;

import jakarta.persistence.*;
import lombok.*;

@Entity
@Table(name = "owners")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class Owner {


    @Id
    private String firebaseUid;


    @Column(nullable = false, unique = true)
    private String email;


    @OneToOne(
            mappedBy = "owner",
            cascade = CascadeType.ALL,
            fetch = FetchType.LAZY
    )
    private Bus bus;


    public Owner(String firebaseUid, String email) {
        this.firebaseUid = firebaseUid;
        this.email = email;
    }
}