package com.bustracker.backend.websocket;

import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

@Component
public class BusWebSocketHandler extends TextWebSocketHandler {

    private final Set<WebSocketSession> sessions = ConcurrentHashMap.newKeySet();

    @Override
    public void afterConnectionEstablished(WebSocketSession session) throws Exception {
        sessions.add(session);
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) throws Exception {
        sessions.remove(session);
    }

    /** True when at least one client is connected to this instance. */
    public boolean hasSessions() {
        return !sessions.isEmpty();
    }

    /**
     * Get the authenticated owner UID from the session attributes.
     */
    public String getOwnerUid(WebSocketSession session) {
        Map<String, Object> attributes = session.getAttributes();
        return attributes != null ? (String) attributes.get("ownerUid") : null;
    }

    /**
     * Broadcast message only to sessions belonging to the specified owner.
     */
    public void broadcastToOwner(String ownerUid, String message) {
        for (WebSocketSession session : sessions) {
            if (session.isOpen() && ownerUid.equals(getOwnerUid(session))) {
                try {
                    session.sendMessage(new TextMessage(message));
                } catch (IOException e) {
                    System.err.println("Error sending WebSocket message: " + e.getMessage());
                }
            }
        }
    }

    /**
     * Broadcast message to all connected sessions (for admin/monitoring).
     */
    public void broadcast(String message) {
        for (WebSocketSession session : sessions) {
            if (session.isOpen()) {
                try {
                    session.sendMessage(new TextMessage(message));
                } catch (IOException e) {
                    System.err.println("Error sending WebSocket message: " + e.getMessage());
                }
            }
        }
    }
}
