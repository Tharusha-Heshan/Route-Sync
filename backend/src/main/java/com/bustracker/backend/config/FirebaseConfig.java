package com.bustracker.backend.config;

import com.google.auth.oauth2.GoogleCredentials;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import org.springframework.context.annotation.Configuration;

import jakarta.annotation.PostConstruct;
import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

@Configuration
public class FirebaseConfig {

    @PostConstruct
    public void init() {
        try (InputStream serviceAccount = openServiceAccount()) {
            FirebaseOptions options = FirebaseOptions.builder()
                    .setCredentials(GoogleCredentials.fromStream(serviceAccount))
                    .build();

            if (FirebaseApp.getApps().isEmpty()) {
                FirebaseApp.initializeApp(options);
                System.out.println("Firebase Application has been initialized");
            }
        } catch (IOException e) {
            System.err.println("Failed to initialize Firebase: " + e.getMessage());
            e.printStackTrace();
        }
    }

    /**
     * The Firebase Admin key, from the first source that is set:
     * FIREBASE_CREDENTIALS_JSON (the key's JSON itself, e.g. an Azure app setting),
     * FIREBASE_CREDENTIALS_PATH (a path to the key file),
     * then serviceAccountKey.json on the classpath or in the working directory (local development).
     */
    private InputStream openServiceAccount() throws IOException {
        String json = System.getenv("FIREBASE_CREDENTIALS_JSON");
        if (json != null && !json.isBlank()) {
            return new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8));
        }
        String path = System.getenv("FIREBASE_CREDENTIALS_PATH");
        if (path != null && !path.isBlank()) {
            return new FileInputStream(path);
        }
        InputStream classpathKey = getClass().getClassLoader().getResourceAsStream("serviceAccountKey.json");
        return classpathKey != null ? classpathKey : new FileInputStream("serviceAccountKey.json");
    }
}
