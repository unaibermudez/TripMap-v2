package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpsConfigurator;
import com.sun.net.httpserver.HttpsServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.KeyStore;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Predicate;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.json.JsonMapper;

/** Qué clientes se admiten y cómo se descarga su documento (ADR 0011). */
class McpClientsTest {

    private static final String ID = "https://asistente.example/client.json";
    private static final String VALID = """
            {"client_id": "%s", "client_name": "Asistente", "token_endpoint_auth_method": "none",
             "redirect_uris": ["https://asistente.example/vuelta", "http://localhost/callback"]}
            """.formatted(ID);

    @TempDir
    private static Path temp;
    private static SSLContext tls;
    private static HttpsServer server;
    private static final AtomicInteger redirected = new AtomicInteger();

    /** Un servidor HTTPS en localhost, con un certificado hecho en el momento. */
    @BeforeAll
    static void start() throws Exception {
        Path store = temp.resolve("test.p12");
        Process keytool = new ProcessBuilder(Path.of(System.getProperty("java.home"), "bin", "keytool").toString(),
                "-genkeypair", "-alias", "test", "-keyalg", "EC", "-dname", "CN=localhost", "-ext",
                "san=dns:localhost", "-validity", "2", "-storetype", "PKCS12", "-keystore", store.toString(),
                "-storepass", "changeit").redirectErrorStream(true).start();
        keytool.getInputStream().readAllBytes();
        assertThat(keytool.waitFor(60, TimeUnit.SECONDS)).isTrue();
        KeyStore keys = KeyStore.getInstance(store.toFile(), "changeit".toCharArray());
        KeyManagerFactory own = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        own.init(keys, "changeit".toCharArray());
        // Una entrada con clave privada no cuenta como autoridad: la de confianza lleva solo el certificado.
        KeyStore trusted = KeyStore.getInstance(KeyStore.getDefaultType());
        trusted.load(null, null);
        trusted.setCertificateEntry("test", keys.getCertificate("test"));
        TrustManagerFactory trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        trust.init(trusted);
        tls = SSLContext.getInstance("TLS");
        tls.init(own.getKeyManagers(), trust.getTrustManagers(), null);

        server = HttpsServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.setHttpsConfigurator(new HttpsConfigurator(tls));
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.createContext("/ok", body("hola".getBytes(StandardCharsets.UTF_8)));
        server.createContext("/justo", body(new byte[McpClientDocuments.MAX_BYTES]));
        server.createContext("/grande", body(new byte[McpClientDocuments.MAX_BYTES + 1]));
        server.createContext("/redirige", exchange -> {
            exchange.getResponseHeaders().add("Location", "/destino");
            exchange.sendResponseHeaders(302, -1);
            exchange.close();
        });
        server.createContext("/destino", exchange -> {
            redirected.incrementAndGet();
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
        });
        // Un byte cada 100 ms: ninguna lectura llega a agotar su tiempo por separado.
        server.createContext("/gotea", exchange -> {
            exchange.sendResponseHeaders(200, 0);
            try (var out = exchange.getResponseBody()) {
                for (int i = 0; i < 100; i++) {
                    out.write(' ');
                    out.flush();
                    Thread.sleep(100);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        server.start();
    }

    @AfterAll
    static void stop() {
        server.stop(0);
    }

    // --- La descarga ---

    @Test
    void downloadsADocumentUpToTheLimit() throws Exception {
        assertThat(fetch("/ok", address -> true)).asString().isEqualTo("hola");
        assertThat(fetch("/justo", address -> true)).hasSize(McpClientDocuments.MAX_BYTES);
        assertThatThrownBy(() -> fetch("/grande", address -> true)).isInstanceOf(IOException.class)
                .hasRootCauseMessage("Demasiado grande");
    }

    @Test
    void redirectsAreNotFollowed() {
        assertThatThrownBy(() -> fetch("/redirige", address -> true)).hasRootCauseMessage("Respuesta 302");
        assertThat(redirected).hasValue(0);
    }

    @Test
    void theTimeLimitIsForTheWholeDownload() {
        long start = System.nanoTime();
        assertThatThrownBy(() -> fetch("/gotea", address -> true)).hasMessageContaining("tarda demasiado");
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofSeconds(8));
    }

    /** {@code localhost} es un nombre normal que resuelve a una IP que no se admite. */
    @Test
    void aNameThatResolvesToAPrivateAddressIsNotContacted() {
        assertThatThrownBy(() -> fetch("/ok", McpClientDocuments::isPublic))
                .hasRootCauseMessage("Dirección no permitida");
    }

    @Test
    void onlyHttps() {
        assertThatThrownBy(() -> new McpClientDocuments().fetch(URI.create("http://asistente.example/client.json")))
                .isInstanceOf(IOException.class).hasMessageContaining("https");
    }

    /** El certificado se comprueba, también el nombre: es de «localhost», no de 127.0.0.1. */
    @Test
    void theCertificateIsChecked() {
        URI byAddress = URI.create("https://127.0.0.1:" + server.getAddress().getPort() + "/ok");
        assertThatThrownBy(() -> new McpClientDocuments(tls.getSocketFactory(), address -> true,
                Duration.ofSeconds(5)).fetch(byAddress)).hasCauseInstanceOf(javax.net.ssl.SSLException.class);
    }

    @ParameterizedTest
    @ValueSource(strings = {"127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0",
            "100.64.0.1", "192.0.0.8", "198.18.0.1", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1",
            "fd00:ec2::254", "::ffff:169.254.169.254", "64:ff9b::a9fe:a9fe", "2002:a9fe:a9fe::1", "2001::1",
            "2001:db8::1", "ff02::1"})
    void privateAndCloudAddressesAreNotPublic(String address) throws Exception {
        assertThat(McpClientDocuments.isPublic(InetAddress.getByName(address))).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"1.1.1.1", "100.128.0.1", "172.32.0.1", "160.79.104.10", "2606:4700::1111"})
    void internetAddressesArePublic(String address) throws Exception {
        assertThat(McpClientDocuments.isPublic(InetAddress.getByName(address))).isTrue();
    }

    // --- La lista y el documento ---

    @Test
    void aClientOutsideTheListIsNotEvenDownloaded() throws Exception {
        McpClientDocuments documents = mock(McpClientDocuments.class);
        McpClients clients = clients(documents);
        assertThat(clients.find("https://asistente.example/otro.json")).isEmpty();
        assertThat(clients.find("https://169.254.169.254/latest")).isEmpty();
        verify(documents, never()).fetch(any());
    }

    @Test
    void theDocumentIsCachedAlsoWhenItFails() throws Exception {
        McpClientDocuments documents = mock(McpClientDocuments.class);
        given(documents.fetch(any())).willReturn(VALID.getBytes(StandardCharsets.UTF_8));
        McpClients clients = clients(documents);
        assertThat(clients.find(ID)).isPresent();
        assertThat(clients.find(ID)).isPresent();
        verify(documents, times(1)).fetch(any());

        McpClientDocuments broken = mock(McpClientDocuments.class);
        given(broken.fetch(any())).willThrow(new IOException("caído"));
        McpClients failing = clients(broken);
        assertThat(failing.find(ID)).isEmpty();
        assertThat(failing.find(ID)).isEmpty();
        verify(broken, times(1)).fetch(any());
    }

    @Test
    void ifTheDownloadFailsThePreviousDocumentStaysForADay() throws Exception {
        McpClientDocuments documents = mock(McpClientDocuments.class);
        Clock clock = mock(Clock.class);
        McpClients clients = new McpClients(documents, properties("https://tripmap.example", true),
                JsonMapper.shared(), clock);
        Instant start = Instant.parse("2026-01-01T00:00:00Z");
        given(clock.instant()).willReturn(start);
        given(documents.fetch(any())).willReturn(VALID.getBytes(StandardCharsets.UTF_8))
                .willThrow(new IOException("caído"));
        assertThat(clients.find(ID)).isPresent();

        given(clock.instant()).willReturn(start.plus(Duration.ofHours(2)));
        assertThat(clients.find(ID)).isPresent();
        assertThat(clients.find(ID)).isPresent();
        verify(documents, times(2)).fetch(any());

        // Fallar no renueva el plazo: cuenta desde la última descarga buena.
        given(clock.instant()).willReturn(start.plus(Duration.ofHours(23)));
        assertThat(clients.find(ID)).isPresent();
        given(clock.instant()).willReturn(start.plus(Duration.ofHours(24)));
        assertThat(clients.find(ID)).isEmpty();
    }

    @Test
    void aNewDocumentThatIsNotValidReplacesThePreviousOne() throws Exception {
        McpClientDocuments documents = mock(McpClientDocuments.class);
        Clock clock = mock(Clock.class);
        McpClients clients = new McpClients(documents, properties("https://tripmap.example", true),
                JsonMapper.shared(), clock);
        Instant start = Instant.parse("2026-01-01T00:00:00Z");
        given(clock.instant()).willReturn(start);
        given(documents.fetch(any())).willReturn(VALID.getBytes(StandardCharsets.UTF_8))
                .willReturn("{}".getBytes(StandardCharsets.UTF_8));
        assertThat(clients.find(ID)).isPresent();
        given(clock.instant()).willReturn(start.plus(Duration.ofHours(2)));
        assertThat(clients.find(ID)).isEmpty();
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "https://asistente.example/client.json | https://otro.example/client.json",
            "} | no es json",
            "\"none\" | \"private_key_jwt\"",
            "\"Asistente\" | \"\"",
            "\"Asistente\" | \"Asis\\u202Etente\"",
            "https://asistente.example/vuelta | http://asistente.example/vuelta",
            "https://asistente.example/vuelta | https://asistente.example/vuelta#x",
            "https://asistente.example/vuelta | javascript:alert(1)",
            "\"redirect_uris\" | \"otra_cosa\""})
    void aDocumentThatDoesNotFitIsRejected(String from, String to) throws Exception {
        String document = VALID.replace(from, to);
        if (!from.endsWith("}")) {
            assertThat(document).isNotEqualTo(VALID);
        } else {
            document = "no es json";
        }
        McpClientDocuments documents = mock(McpClientDocuments.class);
        given(documents.fetch(any())).willReturn(document.getBytes(StandardCharsets.UTF_8));
        assertThat(clients(documents).find(ID)).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({
            "https://asistente.example/vuelta, true",
            "https://asistente.example:443/vuelta, false",
            "https://asistente.example/vuelta/, false",
            "http://localhost/callback, true",
            "http://localhost:53124/callback, true",
            "http://localhost:53124/otra, false",
            "http://localhost:53124/callback?x=1, false",
            "https://localhost:53124/callback, false",
            "http://127.0.0.1:53124/callback, false",
            "http://localhost:53124@malo.example/callback, false",
            "http://localhost.malo.example/callback, false"})
    void onlyTheLoopbackPortMayChange(String redirect, boolean accepted) {
        McpClients.Client client = new McpClients.Client(ID, "Asistente",
                List.of("https://asistente.example/vuelta", "http://localhost/callback"));
        assertThat(client.accepts(redirect)).isEqualTo(accepted);
    }

    // --- La configuración ---

    @Test
    void aTrailingSlashInTheWebAddressDoesNotReachTheAudience() {
        assertThat(properties("https://tripmap.example/", true).resource()).isEqualTo("https://tripmap.example/mcp");
        assertThatIllegalArgumentException().isThrownBy(() -> properties("https://tripmap.example/app", true));
        assertThat(properties("https://tripmap.example/app", false).enabled()).isFalse();
    }

    @Test
    void aMalformedWebAddressOnlyMattersWhenItIsOn() {
        assertThat(properties("no es una URL", false).enabled()).isFalse();
        assertThatIllegalArgumentException().isThrownBy(() -> properties("no es una URL", true));
    }

    private static byte[] fetch(String path, Predicate<InetAddress> allowed) throws IOException {
        return new McpClientDocuments(tls.getSocketFactory(), allowed, Duration.ofSeconds(3))
                .fetch(URI.create("https://localhost:" + server.getAddress().getPort() + path));
    }

    private static HttpHandler body(byte[] body) {
        return exchange -> {
            exchange.sendResponseHeaders(200, body.length);
            try (var out = exchange.getResponseBody()) {
                out.write(body);
            }
        };
    }

    private static McpClients clients(McpClientDocuments documents) {
        return new McpClients(documents, properties("https://tripmap.example", true), JsonMapper.shared());
    }

    /** El asistente llega por la lista de añadidos, que es la que se cambia sin tocar el código. */
    private static McpProperties properties(String issuer, boolean enabled) {
        Duration any = Duration.ofMinutes(1);
        return new McpProperties(enabled, issuer, List.of(McpConnectionsTest.CLIENT), List.of(ID), any, any, any, any,
                any, any, 10);
    }
}
