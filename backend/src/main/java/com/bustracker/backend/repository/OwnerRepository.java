package com.bustracker.backend.repository;

import com.bustracker.backend.entity.Owner;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface OwnerRepository extends JpaRepository<Owner, String> {
    // Basic CRUD operations are handled automatically!
}
