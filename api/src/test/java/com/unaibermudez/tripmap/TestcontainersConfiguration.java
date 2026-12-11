package com.unaibermudez.tripmap;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    /**
     * La imagen propia es {@code ghcr.io/unaibermudez/tripmap-postgis:latest}.
     * Hasta que esté publicada se usa la oficial, que existe para amd64 (local
     * y CI). Se cambia con la propiedad de sistema o la variable de entorno
     * {@code TRIPMAP_POSTGIS_IMAGE}.
     */
    static final String DEFAULT_IMAGE = "postgis/postgis:18-3.7";

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgres() {
        return new PostgreSQLContainer(DockerImageName.parse(image()).asCompatibleSubstituteFor("postgres"));
    }

    private static String image() {
        String fromProperty = System.getProperty("TRIPMAP_POSTGIS_IMAGE");
        if (fromProperty != null && !fromProperty.isBlank()) {
            return fromProperty;
        }
        String fromEnv = System.getenv("TRIPMAP_POSTGIS_IMAGE");
        return fromEnv != null && !fromEnv.isBlank() ? fromEnv : DEFAULT_IMAGE;
    }
}
