package com.bustracker.backend.config;

import com.bustracker.backend.security.WebSocketAuthInterceptor;

import com.bustracker.backend.websocket.BusWebSocketHandler;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

@Configuration
@EnableWebSocket
public class WebSocketConfig implements WebSocketConfigurer {

    private final BusWebSocketHandler busWebSocketHandler;
    private final WebSocketAuthInterceptor authInterceptor;

    public WebSocketConfig(BusWebSocketHandler busWebSocketHandler, WebSocketAuthInterceptor authInterceptor) {
        this.busWebSocketHandler = busWebSocketHandler;
        this.authInterceptor = authInterceptor;
    }

    // Update the registerWebSocketHandlers method in WebSocketConfig.java
    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(busWebSocketHandler, "/ws/bus-tracker")
                .addInterceptors(authInterceptor)
                // Removed .setAllowedOrigins("*") to prevent startup crash
                .setAllowedOriginPatterns("*");
    }
}