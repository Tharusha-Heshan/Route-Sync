package com.bustracker.backend.security;

import com.bustracker.backend.entity.Bus;
import com.bustracker.backend.exception.ApiException;
import com.bustracker.backend.repository.BusRepository;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseToken;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Checks for owner endpoints: a valid Firebase ID token in "Authorization: Bearer ...", and that
 * the bus being changed belongs to that owner.
 */
@Service
public class OwnerAuthService {

    private final BusRepository busRepository;

    public OwnerAuthService(BusRepository busRepository) {
        this.busRepository = busRepository;
    }

    /** 401 when the header is missing, 403 when the token does not verify. */
    public FirebaseToken verify(String authorizationHeader) {
        if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Access Denied");
        }
        try {
            return FirebaseAuth.getInstance().verifyIdToken(authorizationHeader.substring(7));
        } catch (Exception e) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Authentication failed: " + e.getMessage());
        }
    }

    /** The owner's UID from a verified token. */
    public String requireOwnerUid(String authorizationHeader) {
        return verify(authorizationHeader).getUid();
    }

    /** 404 when the bus does not exist, 403 when it belongs to someone else. */
    public Bus requireOwnedBus(String busId, String ownerUid) {
        Bus bus = busRepository.findById(busId)
                .orElseThrow(() -> ApiException.notFound("Bus not found"));
        if (bus.getOwner() == null || !ownerUid.equals(bus.getOwner().getFirebaseUid())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Unauthorized");
        }
        return bus;
    }
}
