package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** De los metadatos al código: pedir una conexión, abrirla, aprobarla y cancelarla (ADR 0011). */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class McpAuthorizeTest {

    private static final String CLAUDE_CODE = "https://claude.ai/oauth/claude-code-client-metadata";
    private static final String CHATGPT = "https://chatgpt.com/oauth/client.json";
    /** Con todo lo que se rompe si se codifica mal. */
    private static final String STATE = "a+b/c=&d %20ñ";
    private static final String ENCODED_STATE = "a%2Bb%2Fc%3D%26d%20%2520%C3%B1";
    private static final String PATH = "/api/v1/auth/connection-requests/{id}";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private RefreshTokenService sessions;

    @Autowired
    private McpProperties properties;

    @Autowired
    private ApplicationContext context;

    @MockitoBean
    private McpClientDocuments documents;

    @Value("${tripmap.jwt.issuer}")
    private String jwtIssuer;

    /** Los tres documentos, con los campos que tenían el 2026-12-31. */
    @BeforeEach
    void publishDocuments() throws IOException {
        given(documents.fetch(any())).willThrow(new IOException("no está"));
        publish(McpConnectionsTest.CLIENT, "Claude", "\"token_endpoint_auth_method\":\"none\"",
                McpConnectionsTest.REDIRECT);
        publish(CLAUDE_CODE, "Claude Code", "\"token_endpoint_auth_method\":\"none\"", "http://localhost/callback",
                "http://127.0.0.1/callback");
        publish(CHATGPT, "ChatGPT", "\"token_endpoint_auth_method\":\"private_key_jwt\","
                + "\"token_endpoint_auth_methods_supported\":[\"none\",\"private_key_jwt\"]",
                "https://chatgpt.com/connector_platform_oauth_redirect");
    }

    private void publish(String id, String name, String auth, String... redirects) throws IOException {
        org.mockito.BDDMockito.willReturn(("{\"client_id\":\"" + id + "\",\"client_name\":\"" + name + "\"," + auth
                + ",\"redirect_uris\":[\"" + String.join("\",\"", redirects) + "\"]}").getBytes(StandardCharsets.UTF_8))
                .given(documents).fetch(URI.create(id));
    }

    // --- Metadatos ---

    @Test
    void theResourceMetadataIsTheConfiguredOneAndNotTheRequestHost() {
        for (String path : List.of("/.well-known/oauth-protected-resource",
                "/.well-known/oauth-protected-resource/mcp")) {
            assertThat(mvc.get().uri(path).header("Host", "otro.example")).hasStatus(HttpStatus.OK).bodyJson()
                    .isStrictlyEqualTo("""
                            {"resource": "%1$s/mcp", "resource_name": "TripMap", "authorization_servers": ["%1$s"],
                             "bearer_methods_supported": ["header"], "scopes_supported": ["trips:write"]}
                            """.formatted(properties.issuer()));
        }
    }

    @Test
    void theServerMetadataSaysWhatEachClientLooksFor() {
        assertThat(mvc.get().uri("/.well-known/oauth-authorization-server")).hasStatus(HttpStatus.OK).bodyJson()
                .isStrictlyEqualTo("""
                        {"issuer": "%1$s",
                         "authorization_endpoint": "%1$s/oauth/authorize",
                         "token_endpoint": "%1$s/oauth/token",
                         "revocation_endpoint": "%1$s/oauth/revoke",
                         "response_types_supported": ["code"],
                         "response_modes_supported": ["query"],
                         "grant_types_supported": ["authorization_code", "refresh_token"],
                         "token_endpoint_auth_methods_supported": ["none"],
                         "revocation_endpoint_auth_methods_supported": ["none"],
                         "code_challenge_methods_supported": ["S256"],
                         "scopes_supported": ["trips:write", "trips:publish", "trips:delete"],
                         "authorization_response_iss_parameter_supported": true,
                         "client_id_metadata_document_supported": true}
                        """.formatted(properties.issuer()));
        assertThat(mvc.get().uri("/api/v1/auth/providers")).bodyJson().extractingPath("$.mcp").isEqualTo(true);
    }

    // --- Pedir la conexión ---

    @ParameterizedTest
    @CsvSource({
            McpConnectionsTest.CLIENT + ", " + McpConnectionsTest.REDIRECT + ", claude.ai, Claude, claude.ai, false",
            CLAUDE_CODE + ", http://localhost:53124/callback, claude.ai, Claude Code, localhost, true",
            CLAUDE_CODE + ", http://127.0.0.1:8080/callback, claude.ai, Claude Code, 127.0.0.1, true",
            CHATGPT + ", https://chatgpt.com/connector_platform_oauth_redirect, chatgpt.com, ChatGPT, chatgpt.com, false"})
    void eachKnownClientGetsToTheConsentScreen(String client, String redirect, String host, String name,
            String redirectHost, boolean local) {
        Map<String, String> query = query();
        query.put("client_id", client);
        query.put("redirect_uri", redirect);

        MvcTestResult view = open(user(), requestId(authorize(query)));

        assertThat(view).hasStatus(HttpStatus.OK).bodyJson().extractingPath("$.clientHost").isEqualTo(host);
        assertThat(view).bodyJson().extractingPath("$.clientName").isEqualTo(name);
        assertThat(view).bodyJson().extractingPath("$.redirectHost").isEqualTo(redirectHost);
        assertThat(view).bodyJson().extractingPath("$.local").isEqualTo(local);
    }

    @ParameterizedTest
    @CsvSource({
            "client_id, ",
            "client_id, https://claude.ai/oauth/otro-cliente",
            "client_id, https://claude.ai/oauth/mcp-oauth-client-metadata/",
            "client_id, https://chatgpt.com/oauth/otro/client.json",
            "client_id, https://chatgpt.com/oauth/client.json",
            "redirect_uri, ",
            "redirect_uri, https://claude.ai/api/mcp/auth_callback/",
            "redirect_uri, https://claude.ai/api/mcp/auth_callback?x=1",
            "redirect_uri, https://claude.ai:8443/api/mcp/auth_callback",
            "redirect_uri, https://malo.example/api/mcp/auth_callback",
            "redirect_uri, http://localhost:53124/callback"})
    void anUnknownClientOrRedirectIsNeverRedirected(String name, String value) throws Exception {
        Map<String, String> query = query();
        query.put(name, value);

        assertErrorPage(authorize(query));
    }

    @Test
    void aRepeatedClientOrRedirectIsNeverRedirected() throws Exception {
        for (String name : List.of("client_id", "redirect_uri")) {
            assertErrorPage(mvc.get().uri("/oauth/authorize").param(name, query().get(name), query().get(name))
                    .param(name.equals("client_id") ? "redirect_uri" : "client_id",
                            query().get(name.equals("client_id") ? "redirect_uri" : "client_id")).exchange());
        }
    }

    @ParameterizedTest
    @CsvSource({
            "response_type, , invalid_request",
            "response_type, token, unsupported_response_type",
            "code_challenge, , invalid_request",
            "code_challenge, corto, invalid_request",
            "code_challenge_method, , invalid_request",
            "code_challenge_method, plain, invalid_request",
            "resource, , invalid_target",
            "resource, https://otro.example/mcp, invalid_target"})
    void otherErrorsGoBackToTheClientWithStateAndIss(String name, String value, String error) {
        Map<String, String> query = query();
        query.put(name, value);

        assertThat(location(authorize(query))).isEqualTo(callback("error=" + error));
    }

    @Test
    void withoutStateNoneComesBack() {
        Map<String, String> query = query();
        query.remove("state");
        UUID user = user();
        String id = requestId(authorize(query));
        open(user, id);

        assertThat(redirectTo(cancel(user, id))).endsWith("?error=access_denied&iss=" + encodedIssuer());
    }

    // --- Aprobar y cancelar ---

    @Test
    void approvingGivesACodeThatWorksOnceWithOnlyTheTickedPermissions() {
        UUID user = user();
        Map<String, String> query = query();
        // Lo que pida el asistente no concede nada.
        query.put("scope", "trips:write trips:publish trips:delete");
        String id = requestId(authorize(query));
        open(user, id);

        String back = redirectTo(approve(user, id, session(user), false, false));

        String code = back.replaceAll(".*[?&]code=([^&]+).*", "$1");
        assertThat(back).isEqualTo(callback("code=" + code));
        assertThat(approve(user, id, session(user), true, true)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(cancel(user, id)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(open(user, id)).hasStatus(HttpStatus.NOT_FOUND);
        McpConnections connections = context.getBean(McpConnections.class);
        McpConnections.Access access = connections.authenticate(
                McpConnectionsTest.redeem(connections, code).orElseThrow().accessToken()).orElseThrow();
        assertThat(access.userId()).isEqualTo(user);
        assertThat(access.publish()).isFalse();
        assertThat(access.delete()).isFalse();
    }

    @Test
    void cancellingGoesBackWithAccessDenied() {
        UUID user = user();
        String id = openRequest(user);

        assertThat(redirectTo(cancel(user, id))).isEqualTo(callback("error=access_denied"));
        assertThat(approve(user, id, session(user), true, true)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void everyStepNeedsTheToken() {
        UUID user = user();
        String id = openRequest(user);
        Cookie cookie = new Cookie(SessionIssuer.COOKIE, session(user));

        assertThat(mvc.get().uri(PATH, id).cookie(cookie)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri(PATH + "/cancel", id).cookie(cookie)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri(PATH + "/approve", id).cookie(cookie).header("X-Requested-With", "tripmap")
                .contentType(MediaType.APPLICATION_JSON).content(permissions(true, true)))
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(open(user, id)).hasStatus(HttpStatus.OK);
    }

    @Test
    void approvingNeedsALiveSessionOfTheSameAccount() {
        UUID user = user();
        String id = openRequest(user);
        String closed = session(user);
        sessions.revokeFamily(closed);

        for (String cookie : new String[] {session(user()), closed, "no-existe", null}) {
            assertThat(approve(user, id, cookie, true, true)).hasStatus(HttpStatus.FORBIDDEN).bodyJson()
                    .extractingPath("$.type").isEqualTo("urn:tripmap:problem:connection-needs-session");
        }
        assertThat(mvc.post().uri(PATH + "/approve", id).header("Authorization", bearer(user))
                .cookie(new Cookie(SessionIssuer.COOKIE, session(user))).contentType(MediaType.APPLICATION_JSON)
                .content(permissions(true, true))).as("sin X-Requested-With").hasStatus(HttpStatus.FORBIDDEN);
        assertThat(approve(user, id, session(user), true, true)).hasStatus(HttpStatus.OK);
    }

    @Test
    void theRequestBelongsToTheFirstAccountThatOpensIt() {
        UUID user = user();
        UUID other = user();
        String unopened = requestId(authorize(query()));
        assertThat(approve(user, unopened, session(user), true, true)).as("sin abrir").hasStatus(HttpStatus.NOT_FOUND);
        String id = openRequest(user);

        assertThat(open(other, id)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(cancel(other, id)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(approve(other, id, session(other), true, true)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(open(user, id)).hasStatus(HttpStatus.OK);
    }

    @Test
    void aRequestLastsTenMinutes() {
        UUID user = user();
        String id = openRequest(user);
        assertThat(jdbc.queryForObject("SELECT expires_at - created_at = interval '10 minutes' "
                + "FROM mcp_authorization WHERE id = ?::uuid", Boolean.class, id)).isTrue();
        jdbc.update("UPDATE mcp_authorization SET expires_at = now() - interval '1 second' WHERE id = ?::uuid", id);

        assertThat(open(user, id)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(cancel(user, id)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(approve(user, id, session(user), true, true)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"publish\":true}", "{\"delete\":true}"})
    void bothPermissionsHaveToBeSaid(String body) {
        UUID user = user();
        assertThat(mvc.post().uri(PATH + "/approve", openRequest(user)).header("Authorization", bearer(user))
                .header("X-Requested-With", "tripmap").cookie(new Cookie(SessionIssuer.COOKIE, session(user)))
                .contentType(MediaType.APPLICATION_JSON).content(body)).hasStatus(HttpStatus.BAD_REQUEST);
    }

    @Test
    void aFullAccountCannotApproveAnotherOne() {
        UUID user = user();
        for (int i = 0; i < properties.maxConnections(); i++) {
            McpConnectionsTest.connect(context, user);
        }
        assertThat(approve(user, openRequest(user), session(user), false, false)).hasStatus(HttpStatus.CONFLICT);
    }

    @Test
    void aDisabledAccountCannotDoAnything() {
        UUID user = user();
        String id = openRequest(user);
        String session = session(user);
        String bearer = bearer(user);
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE id = ?", user);

        assertThat(mvc.get().uri(PATH, id).header("Authorization", bearer)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(cancel(user, id)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(approve(user, id, session, true, true)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    // --- Ayudas ---

    private static Map<String, String> query() {
        Map<String, String> query = new LinkedHashMap<>();
        query.put("response_type", "code");
        query.put("client_id", McpConnectionsTest.CLIENT);
        query.put("redirect_uri", McpConnectionsTest.REDIRECT);
        query.put("code_challenge", McpConnectionsTest.challenge(McpConnectionsTest.VERIFIER));
        query.put("code_challenge_method", "S256");
        query.put("resource", "RESOURCE");
        query.put("state", STATE);
        return query;
    }

    private MvcTestResult authorize(Map<String, String> query) {
        var request = mvc.get().uri("/oauth/authorize");
        query.forEach((name, value) -> {
            if (value != null) {
                request.param(name, value.equals("RESOURCE") ? properties.resource() : value);
            }
        });
        return request.exchange();
    }

    private String callback(String first) {
        return McpConnectionsTest.REDIRECT + "?" + first + "&iss=" + encodedIssuer() + "&state=" + ENCODED_STATE;
    }

    private String encodedIssuer() {
        return properties.issuer().replace(":", "%3A").replace("/", "%2F");
    }

    private static String location(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.FOUND);
        return result.getResponse().getHeader("Location");
    }

    private static String requestId(MvcTestResult result) {
        assertThat(location(result)).startsWith("/conectar?solicitud=");
        return location(result).substring("/conectar?solicitud=".length());
    }

    private static void assertErrorPage(MvcTestResult result) throws Exception {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST).hasContentTypeCompatibleWith(MediaType.TEXT_HTML);
        assertThat(result.getResponse().getHeader("Location")).isNull();
        assertThat(result.getResponse().getContentAsString()).contains("No se puede conectar")
                .doesNotContain("claude.ai").doesNotContain("malo.example");
    }

    private String openRequest(UUID user) {
        String id = requestId(authorize(query()));
        assertThat(open(user, id)).hasStatus(HttpStatus.OK);
        return id;
    }

    private MvcTestResult open(UUID user, String id) {
        return mvc.get().uri(PATH, id).header("Authorization", bearer(user)).exchange();
    }

    private MvcTestResult cancel(UUID user, String id) {
        return mvc.post().uri(PATH + "/cancel", id).header("Authorization", bearer(user)).exchange();
    }

    private MvcTestResult approve(UUID user, String id, String session, boolean publish, boolean delete) {
        var request = mvc.post().uri(PATH + "/approve", id).header("Authorization", bearer(user))
                .header("X-Requested-With", "tripmap").contentType(MediaType.APPLICATION_JSON)
                .content(permissions(publish, delete));
        if (session != null) {
            request.cookie(new Cookie(SessionIssuer.COOKIE, session));
        }
        return request.exchange();
    }

    private static String permissions(boolean publish, boolean delete) {
        return "{\"publish\":" + publish + ",\"delete\":" + delete + "}";
    }

    private static String redirectTo(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.OK);
        try {
            return JsonPath.read(result.getResponse().getContentAsString(), "$.redirectTo");
        } catch (java.io.UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }

    private String session(UUID user) {
        return sessions.startFamily(user).value();
    }

    private UUID user() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", id, "mcp-" + id + "@example.com");
        return id;
    }

    private String bearer(UUID user) {
        Instant now = Instant.now();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(SignatureAlgorithm.RS256).build(),
                JwtClaimsSet.builder().issuer(jwtIssuer).subject(user.toString()).issuedAt(now)
                        .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build())).getTokenValue();
    }
}
