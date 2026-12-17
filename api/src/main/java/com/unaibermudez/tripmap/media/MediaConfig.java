package com.unaibermudez.tripmap.media;

import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.services.s3.S3Client;

@Configuration
@EnableConfigurationProperties(PhotoProperties.class)
class MediaConfig {

    /** La región y las credenciales salen del entorno: en producción, del rol de la instancia. */
    @Bean
    PhotoStorage photoStorage(PhotoProperties properties) {
        if (properties.bucket() == null || properties.bucket().isBlank()) {
            LoggerFactory.getLogger(MediaConfig.class)
                    .warn("Sin tripmap.photos.bucket: las fotos se guardan en {}", properties.dir());
            return new FilePhotoStorage(properties.dir());
        }
        return new S3PhotoStorage(S3Client.builder().httpClient(UrlConnectionHttpClient.create()).build(),
                properties.bucket());
    }
}
