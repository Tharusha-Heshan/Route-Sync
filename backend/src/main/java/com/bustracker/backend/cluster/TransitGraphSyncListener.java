package com.bustracker.backend.cluster;

import com.bustracker.backend.repository.BusRepository;
import com.bustracker.backend.service.transit.TransitGraphService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.connection.Message;
import org.springframework.data.redis.connection.MessageListener;
import org.springframework.data.redis.listener.ChannelTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;

/** Applies route changes made on other backend instances to this instance's transit graph. */
@Component
public class TransitGraphSyncListener implements MessageListener {

    private static final Logger log = LoggerFactory.getLogger(TransitGraphSyncListener.class);

    private final ClusterEvents clusterEvents;
    private final TransitGraphService transitGraphService;
    private final BusRepository busRepository;

    public TransitGraphSyncListener(ClusterEvents clusterEvents, TransitGraphService transitGraphService,
                                    BusRepository busRepository, RedisMessageListenerContainer container) {
        this.clusterEvents = clusterEvents;
        this.transitGraphService = transitGraphService;
        this.busRepository = busRepository;
        container.addMessageListener(this, new ChannelTopic(ClusterEvents.ROUTES_CHANNEL));
    }

    @Override
    public void onMessage(Message message, byte[] pattern) {
        try {
            ClusterEvents.RouteEvent event = clusterEvents.parse(new String(message.getBody(), StandardCharsets.UTF_8));
            if (clusterEvents.isOwn(event)) return;
            log.debug("Route event from another instance: {} {}", event.op(), event.busId());
            if (event.op() == ClusterEvents.RouteOp.REMOVE) {
                transitGraphService.removeBusLocally(event.busId());
            } else {
                busRepository.findById(event.busId()).ifPresentOrElse(
                        transitGraphService::addOrUpdateBusRouteLocally,
                        () -> transitGraphService.removeBusLocally(event.busId()));
            }
        } catch (Exception e) {
            log.warn("Could not apply a route event: {}", e.getMessage());
        }
    }
}
