package com.unaibermudez.tripmap;

import org.springframework.boot.SpringApplication;

/** Arranca la API en local con PostGIS en un contenedor: {@code ./mvnw spring-boot:test-run}. */
public class TestTripMapApplication {

    public static void main(String[] args) {
        SpringApplication.from(TripMapApplication::main).with(TestcontainersConfiguration.class).run(args);
    }
}
