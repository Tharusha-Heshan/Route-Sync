package com.bustracker.backend.security;

import com.bustracker.backend.exception.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * Fixed-window request limits per caller (owner UID or client IP), counted in Redis so the limit holds
 * across every backend instance. Protects endpoints that spend paid Google quota. If Redis can't be
 * reached the request is let through (and logged) rather than failing the user.
 */
@Component
public class RateLimiter {

    private static final Logger log = LoggerFactory.getLogger(RateLimiter.class);

    private final StringRedisTemplate redis;

    public RateLimiter(StringRedisTemplate redis) {
        this.redis = redis;
    }

    /** Throws 429 when {@code key} has already made {@code limit} calls in the current window. */
    public void check(String key, int limit, long windowMs) {
        long window = System.currentTimeMillis() / windowMs;
        String redisKey = "rl:" + key + ":" + window;
        Long count;
        try {
            count = redis.opsForValue().increment(redisKey);
            if (count != null && count == 1) {
                redis.expire(redisKey, Duration.ofMillis(windowMs));
            }
        } catch (Exception e) {
            log.warn("Rate limit check skipped, Redis unavailable: {}", e.getMessage());
            return;
        }
        if (count != null && count > limit) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many requests. Try again in a little while.");
        }
    }
}
