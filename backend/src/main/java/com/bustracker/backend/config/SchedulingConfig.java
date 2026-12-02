package com.bustracker.backend.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** Turns on @Scheduled methods (live bus broadcast, mock bus simulation). */
@Configuration
@EnableScheduling
public class SchedulingConfig {
}
