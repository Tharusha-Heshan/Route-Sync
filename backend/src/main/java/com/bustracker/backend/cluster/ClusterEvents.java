package com.bustracker.backend.cluster;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Tells the other backend instances that a bus route changed, over Redis pub/sub, so each keeps its own
 * in-memory transit graph in step. Inside a transaction the message goes out after commit, so the receivers
 * read the new row from the database.
 */
@Component
public class ClusterEvents {

    public static final String ROUTES_CHANNEL = "routesync:routes";

    public enum RouteOp { UPSERT, REMOVE }

    public record RouteEvent(RouteOp op, String busId, String origin) {}

    private static final Logger log = LoggerFactory.getLogger(ClusterEvents.class);

    private final StringRedisTemplate redis;
    private final ClusterLock clusterLock;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public ClusterEvents(StringRedisTemplate redis, ClusterLock clusterLock) {
        this.redis = redis;
        this.clusterLock = clusterLock;
    }

    public void routeChanged(RouteOp op, String busId) {
        if (busId == null) return;
        Runnable send = () -> {
            try {
                redis.convertAndSend(ROUTES_CHANNEL,
                        objectMapper.writeValueAsString(new RouteEvent(op, busId, clusterLock.instanceId())));
            } catch (Exception e) {
                log.warn("Could not publish route event for {}: {}", busId, e.getMessage());
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    send.run();
                }
            });
        } else {
            send.run();
        }
    }

    RouteEvent parse(String json) throws Exception {
        return objectMapper.readValue(json, RouteEvent.class);
    }

    boolean isOwn(RouteEvent event) {
        return clusterLock.instanceId().equals(event.origin());
    }
}
