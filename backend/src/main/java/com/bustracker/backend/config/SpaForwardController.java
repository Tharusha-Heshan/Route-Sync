package com.bustracker.backend.config;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/** Serves the React app for its client-side routes, so a refresh on /owner doesn't 404. */
@Controller
public class SpaForwardController {

    @GetMapping({"/owner", "/owner/"})
    public String owner() {
        return "forward:/index.html";
    }
}