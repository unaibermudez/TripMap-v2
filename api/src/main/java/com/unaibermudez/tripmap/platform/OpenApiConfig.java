package com.unaibermudez.tripmap.platform;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.servers.Server;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class OpenApiConfig {

    /** El servidor es relativo para que `api/openapi.json` no dependa de dónde se genere. */
    @Bean
    OpenAPI tripMapApi() {
        return new OpenAPI()
                .info(new Info().title("TripMap API").version("v1"))
                .addServersItem(new Server().url("/"));
    }
}
