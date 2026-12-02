package com.bustracker.backend.security;

import com.bustracker.backend.exception.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Fixed-window request limits per caller (owner UID or client IP), kept in memory.
 * Protects endpoints that spend paid Google quota.
 */
@Component
public class RateLimiter {

    private static final class Window {
        long startMs;
        int count;
    }

    private final Map<String, Window> windows = new ConcurrentHashMap<>();

    /** Throws 429 when {@code key} has already made {@code limit} calls in the current window. */
    public void check(String key, int limit, long windowMs) {
        long now = System.currentTimeMillis();
        Window w = windows.computeIfAbsent(key, k -> new Window());
        synchronized (w) {
            if (now - w.startMs >= windowMs) {
                w.startMs = now;
                w.count = 0;
            }
            if (w.count >= limit) {
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many requests. Try again in a little while.");
            }
            w.count++;
        }
        if (windows.size() > 50_000) {
            windows.entrySet().removeIf(e -> now - e.getValue().startMs > windowMs);
        }
    }
}
