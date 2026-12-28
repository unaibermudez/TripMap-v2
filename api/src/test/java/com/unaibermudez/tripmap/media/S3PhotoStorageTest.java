package com.unaibermudez.tripmap.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;

/** El adaptador de S3 contra un S3 de pruebas (MinIO ya no publica sus imágenes). */
class S3PhotoStorageTest {

    @Test
    void writesReadsAndDeletes() {
        try (var server = new GenericContainer<>("adobe/s3mock:4.7.0")) {
            server.withExposedPorts(9090).waitingFor(Wait.forListeningPort()).start();
            try (S3Client s3 = S3Client.builder().httpClient(UrlConnectionHttpClient.create())
                    .endpointOverride(URI.create("http://" + server.getHost() + ":" + server.getMappedPort(9090)))
                    .forcePathStyle(true).region(Region.EU_WEST_3)
                    .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("test", "test")))
                    .build()) {
                s3.createBucket(request -> request.bucket("fotos"));
                var storage = new S3PhotoStorage(s3, "fotos");

                storage.put("photos/a/large.jpg", new byte[] { 1, 2, 3 });
                assertThat(storage.get("photos/a/large.jpg")).containsExactly(1, 2, 3);

                assertThat(storage.exists("photos/a/large.jpg")).isTrue();
                assertThat(storage.exists("photos/a/w800.jpg")).isFalse();

                storage.delete("photos/a/large.jpg");
                assertThatThrownBy(() -> storage.get("photos/a/large.jpg")).isInstanceOf(NoSuchKeyException.class);
            }
        }
    }
}
