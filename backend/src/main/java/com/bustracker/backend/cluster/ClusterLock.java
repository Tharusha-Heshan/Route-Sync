package com.bustracker.backend.cluster;

import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

/**
 * Redis locks shared by every backend instance, so work that must happen once (demo seeding, driving the
 * demo buses) runs on one instance only. A lock belongs to this instance's {@link #instanceId()} and expires
 * on its own if the instance dies without releasing it.
 */
@Component
public class ClusterLock {

    private static final DefaultRedisScript<Long> RENEW = new DefaultRedisScript<>(
            "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end",
            Long.class);

    private static final DefaultRedisScript<Long> RELEASE = new DefaultRedisScript<>(
            "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
            Long.class);

    private final StringRedisTemplate redis;
    private final String instanceId = UUID.randomUUID().toString();

    public ClusterLock(StringRedisTemplate redis) {
        this.redis = redis;
    }

    /** A random id for this running backend instance. */
    public String instanceId() {
        return instanceId;
    }

    /** True when this instance now holds the lock (newly taken or already held, in which case it is extended). */
    public boolean acquireOrRenew(String key, Duration ttl) {
        Boolean taken = redis.opsForValue().setIfAbsent(key, instanceId, ttl);
        if (Boolean.TRUE.equals(taken)) return true;
        Long renewed = redis.execute(RENEW, List.of(key), instanceId, String.valueOf(ttl.toMillis()));
        return renewed != null && renewed > 0;
    }

    /** Releases the lock if this instance still holds it. */
    public void release(String key) {
        redis.execute(RELEASE, List.of(key), instanceId);
    }
}
