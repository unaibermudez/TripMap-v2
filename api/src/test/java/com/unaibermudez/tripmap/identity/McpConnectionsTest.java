package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.platform.QuotaExceededException;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.web.util.UriComponentsBuilder;

/** Códigos, tokens y conexiones de los asistentes (ADR 0011), con el servidor MCP encendido. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@ExtendWith(OutputCaptureExtension.class)
class McpConnectionsTest {

    static final String CLIENT = "https://claude.ai/oauth/mcp-oauth-client-metadata";
    static final String REDIRECT = "https://claude.ai/api/mcp/auth_callback";
    static final String VERIFIER = "v".repeat(43);

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private ApplicationContext context;

    @Autowired
    private McpConnections connections;

    @Autowired
    private EmailTokens emailTokens;

    @Autowired
    private McpProperties properties;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    /** Los pasos de verdad: el asistente la pide, la cuenta la abre y la aprueba, con publicar y sin borrar. */
    static String approve(ApplicationContext context, UUID userId) {
        McpRequests requests = context.getBean(McpRequests.class);
        UUID request = requests.create(new McpClients.Client(CLIENT, "Claude", List.of(REDIRECT)), REDIRECT,
                challenge(VERIFIER), null);
        requests.open(userId, request).orElseThrow();
        String session = context.getBean(RefreshTokenService.class).startFamily(userId).value();
        String callback = requests.approve(userId, request, session, true, false).orElseThrow();
        return UriComponentsBuilder.fromUriString(callback).build().getQueryParams().getFirst("code");
    }

    static Optional<McpConnections.Issued> redeem(McpConnections connections, String code) {
        return connections.redeem(code, CLIENT, REDIRECT, VERIFIER);
    }

    static McpConnections.Issued connect(ApplicationContext context, UUID userId) {
        return redeem(context.getBean(McpConnections.class), approve(context, userId)).orElseThrow();
    }

    // --- Canjear el código ---

    @Test
    void aCodeBecomesAConnectionThatIsListedAndOnlyHashesAreStored() {
        UUID user = user("USER");
        String code = approve(context, user);

        MvcTestResult result = token(codeForm(code));

        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(result.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-store");
        assertThat(result).bodyJson().extractingPath("$.token_type").isEqualTo("Bearer");
        assertThat(result).bodyJson().extractingPath("$.expires_in").isEqualTo(3600);
        assertThat(result).bodyJson().extractingPath("$.scope").isEqualTo("trips:write trips:publish");
        String access = read(result, "access_token");
        String refresh = read(result, "refresh_token");
        assertThat(jdbc.queryForList("SELECT token_hash FROM mcp_token t JOIN mcp_connection c "
                + "ON c.id = t.connection_id WHERE c.user_id = ?", String.class, user))
                .containsExactlyInAnyOrder(RefreshTokenService.hash(access), RefreshTokenService.hash(refresh));
        assertThat(jdbc.queryForObject("SELECT code_hash FROM mcp_authorization WHERE user_id = ?", String.class,
                user)).isEqualTo(RefreshTokenService.hash(code));

        MvcTestResult list = mvc.get().uri("/api/v1/me/connections").header("Authorization", bearer(user)).exchange();
        assertThat(list).bodyJson().extractingPath("$.length()").isEqualTo(1);
        assertThat(list).bodyJson().extractingPath("$[0].clientName").isEqualTo("Claude");
        assertThat(list).bodyJson().extractingPath("$[0].canPublish").isEqualTo(true);
        assertThat(list).bodyJson().extractingPath("$[0].canDelete").isEqualTo(false);
        assertThat(list).bodyJson().extractingPath("$[0].lastUsedAt").isNull();
    }

    @ParameterizedTest
    @CsvSource({
            "code_verifier, wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww, invalid_grant",
            "redirect_uri, https://claude.ai/otra, invalid_grant",
            "client_id, https://chatgpt.com/oauth/client.json, invalid_grant",
            "code, no-existe, invalid_grant",
            "resource, https://otro.example/mcp, invalid_target",
            "grant_type, password, unsupported_grant_type",
            "code_verifier, , invalid_request",
            "redirect_uri, , invalid_request",
            "resource, , invalid_request"})
    void aCodeNeedsEverythingToMatch(String name, String value, String error) {
        String code = approve(context, user("USER"));
        Map<String, String> form = codeForm(code);
        form.put(name, value);

        assertError(token(form), error);
        // El intento fallido no lo gasta: quien lo pidió de verdad aún puede canjearlo.
        assertThat(token(codeForm(code))).hasStatus(HttpStatus.OK);
    }

    @Test
    void aCodeLastsOneMinute() {
        UUID user = user("USER");
        String code = approve(context, user);
        assertThat(jdbc.queryForObject("SELECT expires_at BETWEEN now() + interval '50 seconds' AND now() + interval '60 seconds' "
                + "FROM mcp_authorization WHERE user_id = ?", Boolean.class, user)).isTrue();
        jdbc.update("UPDATE mcp_authorization SET expires_at = now() - interval '1 second' WHERE user_id = ?", user);

        assertError(token(codeForm(code)), "invalid_grant");
    }

    @Test
    void usingACodeTwiceRevokesItsConnection() {
        UUID user = user("USER");
        String code = approve(context, user);
        McpConnections.Issued tokens = redeem(connections, code).orElseThrow();
        McpConnections.Issued other = connect(context, user);

        // Quien repite el código no suele tener el verificador: revoca igual.
        Map<String, String> form = codeForm(code);
        form.put("code_verifier", "x".repeat(43));
        assertError(token(form), "invalid_grant");

        assertRevoked(tokens);
        assertThat(mcp(other.accessToken())).hasStatus(HttpStatus.METHOD_NOT_ALLOWED);
    }

    /** Lo que ya se usó delata una copia aunque la petición esté mal hecha. */
    @ParameterizedTest
    @CsvSource({
            "code_verifier, , invalid_request",
            "client_id, , invalid_request",
            "grant_type, , invalid_request",
            "resource, https://otro.example/mcp, invalid_target"})
    void usingACodeTwiceRevokesEvenInABadRequest(String name, String value, String error) {
        String code = approve(context, user("USER"));
        McpConnections.Issued tokens = redeem(connections, code).orElseThrow();
        Map<String, String> form = codeForm(code);
        form.put(name, value);

        assertError(token(form), error);

        assertRevoked(tokens);
    }

    @ParameterizedTest
    @CsvSource({
            "client_id, , invalid_request",
            "grant_type, , invalid_request",
            "resource, https://otro.example/mcp, invalid_target"})
    void repeatingARefreshRevokesEvenInABadRequest(String name, String value, String error) {
        McpConnections.Issued first = connect(context, user("USER"));
        McpConnections.Issued second = connections.rotate(first.refreshToken(), CLIENT).orElseThrow();
        jdbc.update("UPDATE mcp_token SET rotated_at = rotated_at - interval '11 seconds' WHERE token_hash = ?",
                RefreshTokenService.hash(first.refreshToken()));
        Map<String, String> form = refreshForm(first.refreshToken());
        form.put(name, value);

        assertError(token(form), error);

        assertRevoked(second);
    }

    @Test
    void parametersInTheUrlOrRepeatedAreRejected() {
        String code = approve(context, user("USER"));
        assertError(mvc.post().uri("/oauth/token?code=" + code).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("grant_type", "authorization_code").exchange(), "invalid_request");
        assertError(mvc.post().uri("/oauth/token").contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("grant_type", "authorization_code", "refresh_token").exchange(), "invalid_request");
    }

    @Test
    void anAccountHasAMaximumOfActiveConnections() {
        UUID user = user("USER");
        String pending = approve(context, user);
        for (int i = 0; i < properties.maxConnections(); i++) {
            connect(context, user);
        }
        assertThatThrownBy(() -> approve(context, user)).isInstanceOf(QuotaExceededException.class);
        // El que se aprobó cuando aún cabía tampoco se salta el tope.
        assertThat(redeem(connections, pending)).isEmpty();

        connections.disconnect(user, connections.list(user).getFirst().id());
        assertThat(approve(context, user)).isNotBlank();
    }

    // --- Renovar ---

    @Test
    void refreshingRotatesTheRefreshAndKeepsThePermissions() {
        McpConnections.Issued first = connect(context, user("USER"));

        MvcTestResult result = token(refreshForm(first.refreshToken()));

        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(result).bodyJson().extractingPath("$.scope").isEqualTo("trips:write trips:publish");
        assertThat(read(result, "refresh_token")).isNotEqualTo(first.refreshToken());
        assertThat(mcp(read(result, "access_token"))).hasStatus(HttpStatus.METHOD_NOT_ALLOWED);
        assertThat(token(refreshForm(read(result, "refresh_token")))).hasStatus(HttpStatus.OK);
    }

    @Test
    void repeatingARefreshWithinTheGraceFailsWithoutRevoking() {
        McpConnections.Issued first = connect(context, user("USER"));
        String second = read(token(refreshForm(first.refreshToken())), "refresh_token");

        assertError(token(refreshForm(first.refreshToken())), "invalid_grant");

        assertThat(token(refreshForm(second))).hasStatus(HttpStatus.OK);
    }

    @Test
    void repeatingARefreshAfterTheGraceRevokesTheConnection() {
        UUID user = user("USER");
        McpConnections.Issued first = connect(context, user);
        McpConnections.Issued second = connections.rotate(first.refreshToken(), CLIENT).orElseThrow();
        jdbc.update("UPDATE mcp_token SET rotated_at = rotated_at - interval '11 seconds' WHERE token_hash = ?",
                RefreshTokenService.hash(first.refreshToken()));

        assertError(token(refreshForm(first.refreshToken())), "invalid_grant");

        assertRevoked(second);
        assertThat(connections.list(user)).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({
            "client_id, https://chatgpt.com/oauth/client.json, invalid_grant",
            "resource, https://otro.example/mcp, invalid_target",
            "resource, , invalid_request"})
    void aRefreshIsBoundToItsClientAndAudience(String name, String value, String error) {
        McpConnections.Issued tokens = connect(context, user("USER"));
        Map<String, String> form = refreshForm(tokens.refreshToken());
        form.put(name, value);

        assertError(token(form), error);
        assertThat(token(refreshForm(tokens.refreshToken()))).hasStatus(HttpStatus.OK);
    }

    @Test
    void anAccessTokenCannotRefreshAndARefreshCannotCall() {
        McpConnections.Issued tokens = connect(context, user("USER"));
        assertError(token(refreshForm(tokens.accessToken())), "invalid_grant");
        assertThat(mcp(tokens.refreshToken())).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void tokensExpireAndNeverOutliveTheConnection() {
        UUID user = user("USER");
        McpConnections.Issued tokens = connect(context, user);
        jdbc.update("UPDATE mcp_connection SET expires_at = now() + interval '5 minutes' WHERE user_id = ?", user);

        McpConnections.Issued last = connections.rotate(tokens.refreshToken(), CLIENT).orElseThrow();
        assertThat(last.expiresIn()).isLessThanOrEqualTo(java.time.Duration.ofMinutes(5));

        jdbc.update("UPDATE mcp_token SET expires_at = now() - interval '1 second' WHERE connection_id IN "
                + "(SELECT id FROM mcp_connection WHERE user_id = ?)", user);
        assertRevoked(last);
        assertThat(connections.list(user)).isEmpty();
    }

    // --- Un token no sirve donde el otro ---

    @Test
    void anMcpTokenIsRejectedByTheWebApi() {
        McpConnections.Issued tokens = connect(context, user("USER"));
        for (String path : List.of("/api/v1/me", "/api/v1/trips", "/api/v1/me/connections")) {
            assertThat(mvc.get().uri(path).header("Authorization", "Bearer " + tokens.accessToken()))
                    .hasStatus(HttpStatus.UNAUTHORIZED);
        }
    }

    @Test
    void aSessionTokenOrCookieIsRejectedByMcp() {
        UUID user = user("ADMIN");
        assertThat(mvc.get().uri("/api/v1/me").header("Authorization", bearer(user))).hasStatus(HttpStatus.OK);
        assertThat(mvc.post().uri("/mcp").header("Authorization", bearer(user))).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri("/mcp").cookie(new Cookie(SessionIssuer.COOKIE, "x")))
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.get().uri("/mcp")).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void theAssistantActsAsTheAccountWithoutRoles() {
        UUID admin = user("ADMIN");
        McpConnections.Access access = connections.authenticate(connect(context, admin).accessToken())
                .orElseThrow();
        assertThat(access.publish()).isTrue();
        assertThat(access.delete()).isFalse();
        McpAuthentication authentication = new McpAuthentication(access);
        assertThat(authentication.getAuthorities()).isEmpty();
        SecurityContextHolder.getContext().setAuthentication(authentication);
        try {
            assertThat(CurrentUser.id()).isEqualTo(admin);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    @Test
    void unknownServerRoutesAreNotTheSpa() {
        for (String path : List.of("/oauth/otra", "/.well-known/otra")) {
            assertThat(mvc.get().uri(path).exchange().getResponse().getStatus()).as(path).isEqualTo(404);
        }
    }

    // --- Qué revoca ---

    @Test
    void disconnectingCutsTheAccessAtOnce() {
        UUID user = user("USER");
        McpConnections.Issued tokens = connect(context, user);
        McpConnections.Issued other = connect(context, user);
        UUID id = connectionOf(tokens);

        assertThat(disconnect(user, id)).hasStatus(HttpStatus.NO_CONTENT);

        assertRevoked(tokens);
        assertThat(mcp(other.accessToken())).hasStatus(HttpStatus.METHOD_NOT_ALLOWED);
        assertThat(disconnect(user, id)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void nobodySeesOrDisconnectsSomeoneElsesConnection() {
        McpConnections.Issued tokens = connect(context, user("USER"));
        for (UUID other : List.of(user("USER"), user("ADMIN"))) {
            assertThat(connections.list(other)).isEmpty();
            assertThat(disconnect(other, connectionOf(tokens))).hasStatus(HttpStatus.NOT_FOUND);
        }
        assertThat(mcp(tokens.accessToken())).hasStatus(HttpStatus.METHOD_NOT_ALLOWED);
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void theClientRevokesWithEitherToken(boolean withRefresh) {
        McpConnections.Issued tokens = connect(context, user("USER"));

        assertThat(revoke(withRefresh ? tokens.refreshToken() : tokens.accessToken())).hasStatus(HttpStatus.OK);

        assertRevoked(tokens);
        assertThat(revoke("no-existe")).hasStatus(HttpStatus.OK);
    }

    @Test
    void resettingThePasswordRevokesConnectionsAndPendingCodes() {
        UUID user = user("USER");
        McpConnections.Issued tokens = connect(context, user);
        String pending = approve(context, user);

        assertThat(mvc.post().uri("/api/v1/auth/password-reset/confirm").contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"" + emailTokens.issue(user, EmailTokens.Purpose.RESET_PASSWORD)
                        + "\",\"password\":\"una contraseña nueva\"}")).hasStatus(HttpStatus.OK);

        assertRevoked(tokens);
        assertError(token(codeForm(pending)), "invalid_grant");
    }

    @Test
    void disablingTheAccountRevokesAndEnablingItDoesNotGiveThemBack() {
        UUID user = user("USER");
        String admin = bearer(user("ADMIN"));
        McpConnections.Issued tokens = connect(context, user);
        String pending = approve(context, user);

        assertThat(mvc.post().uri("/api/v1/admin/users/{id}/disable", user).header("Authorization", admin))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertRevoked(tokens);
        assertThat(mvc.post().uri("/api/v1/admin/users/{id}/enable", user).header("Authorization", admin))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertRevoked(tokens);
        assertError(token(codeForm(pending)), "invalid_grant");
    }

    /** Sin pasar por /admin, para ver que la cuenta se mira por sí misma y no solo la revocación. */
    @Test
    void theAccountIsCheckedOnEveryStep() {
        UUID user = user("USER");
        McpConnections.Issued tokens = connect(context, user);
        String pending = approve(context, user);
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE id = ?", user);

        assertRevoked(tokens);
        assertError(token(codeForm(pending)), "invalid_grant");
        assertThatThrownBy(() -> approve(context, user)).hasMessageContaining("401");
    }

    @Test
    void deletingTheAccountDeletesEverything() {
        UUID user = user("USER");
        McpConnections.Issued tokens = connect(context, user);
        UUID connection = connectionOf(tokens);
        String pending = approve(context, user);

        assertThat(mvc.delete().uri("/api/v1/me").header("Authorization", bearer(user))
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + email(user) + "\"}"))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertRevoked(tokens);
        assertError(token(codeForm(pending)), "invalid_grant");
        assertThat(jdbc.queryForObject("SELECT (SELECT count(*) FROM mcp_connection WHERE user_id = ?) + "
                + "(SELECT count(*) FROM mcp_authorization WHERE user_id = ?) + "
                + "(SELECT count(*) FROM mcp_token WHERE connection_id = ?)", Integer.class, user, user, connection))
                .isZero();
    }

    @Test
    void closingTheWebSessionDoesNotDisconnect() {
        UUID user = user("USER");
        McpConnections.Issued tokens = connect(context, user);
        assertThat(mvc.post().uri("/api/v1/auth/logout").header("X-Requested-With", "tripmap"))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(mcp(tokens.accessToken())).hasStatus(HttpStatus.METHOD_NOT_ALLOWED);
    }

    // --- Limpieza y registros ---

    @Test
    void thePurgeOnlyDeletesWhatHasExpired() {
        UUID user = user("USER");
        McpConnections.Issued live = connect(context, user);
        McpConnections.Issued old = connect(context, user);
        UUID oldId = connectionOf(old);
        jdbc.update("UPDATE mcp_connection SET expires_at = now() - interval '1 second' WHERE id = ?", oldId);
        jdbc.update("UPDATE mcp_token SET expires_at = now() - interval '1 second' WHERE token_hash = ?",
                RefreshTokenService.hash(live.accessToken()));
        String pending = approve(context, user);
        String usedLongAgo = approve(context, user);
        jdbc.update("UPDATE mcp_authorization SET expires_at = now() - interval '25 hours' WHERE code_hash = ?",
                RefreshTokenService.hash(usedLongAgo));
        McpRequests requests = context.getBean(McpRequests.class);
        UUID forgotten = requests.create(new McpClients.Client(CLIENT, "Claude", List.of(REDIRECT)), REDIRECT,
                challenge(VERIFIER), null);
        jdbc.update("UPDATE mcp_authorization SET expires_at = now() - interval '1 second' WHERE id = ?", forgotten);

        connections.purgeExpired();

        assertThat(jdbc.queryForObject("SELECT count(*) FROM mcp_authorization WHERE id = ? OR code_hash = ?",
                Integer.class, forgotten, RefreshTokenService.hash(usedLongAgo))).isZero();

        assertThat(jdbc.queryForList("SELECT id FROM mcp_connection WHERE user_id = ?", UUID.class, user))
                .hasSize(1).doesNotContain(oldId);
        assertThat(count(live.accessToken())).isZero();
        assertThat(count(live.refreshToken())).isEqualTo(1);
        assertThat(redeem(connections, pending)).isPresent();
    }

    @Test
    void theAccountExportHasTheConnectionsWithoutTokens() throws Exception {
        UUID user = user("USER");
        McpConnections.Issued tokens = connect(context, user);
        connections.disconnect(user, connectionOf(tokens));

        MvcTestResult export = mvc.get().uri("/api/v1/me/export").header("Authorization", bearer(user)).exchange();

        assertThat(export).bodyJson().extractingPath("$.connections.length()").isEqualTo(1);
        Map<String, Object> connection = JsonPath.read(export.getResponse().getContentAsString(), "$.connections[0]");
        assertThat(connection).containsOnlyKeys("clientId", "clientName", "canPublish", "canDelete", "createdAt",
                "lastUsedAt", "expiresAt", "revokedAt")
                .containsEntry("clientId", CLIENT).containsEntry("canPublish", true).containsEntry("canDelete", false);
        assertThat(connection.get("revokedAt")).isNotNull();
        assertThat(export.getResponse().getContentAsString()).doesNotContain(tokens.accessToken())
                .doesNotContain(RefreshTokenService.hash(tokens.accessToken()))
                .doesNotContain(RefreshTokenService.hash(tokens.refreshToken()));
    }

    @Test
    void noTokenCodeOrHashReachesTheLogOrTheErrors(CapturedOutput output) throws Exception {
        UUID user = user("USER");
        String code = approve(context, user);
        McpConnections.Issued first = redeem(connections, code).orElseThrow();
        McpConnections.Issued second = connections.rotate(first.refreshToken(), CLIENT).orElseThrow();
        jdbc.update("UPDATE mcp_token SET rotated_at = now() - interval '1 hour' WHERE token_hash = ?",
                RefreshTokenService.hash(first.refreshToken()));
        String errors = token(refreshForm(first.refreshToken())).getResponse().getContentAsString()
                + token(codeForm(code)).getResponse().getContentAsString()
                + mcp(second.accessToken()).getResponse().getContentAsString();

        assertThat(output.getOut()).contains("se revoca la conexión");
        for (String secret : List.of(code, first.accessToken(), first.refreshToken(), second.accessToken(),
                second.refreshToken())) {
            assertThat(output.getAll() + errors + first + second)
                    .doesNotContain(secret).doesNotContain(RefreshTokenService.hash(secret));
        }
    }

    // --- Ayudas ---

    /** Ni llamar ni renovar. */
    private void assertRevoked(McpConnections.Issued tokens) {
        assertThat(mcp(tokens.accessToken())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertError(token(refreshForm(tokens.refreshToken())), "invalid_grant");
    }

    private static void assertError(MvcTestResult result, String error) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST).bodyJson().extractingPath("$.error").isEqualTo(error);
    }

    /** Un {@code GET}, que con un token válido pasa la seguridad y contesta 405. */
    private MvcTestResult mcp(String token) {
        return mvc.get().uri("/mcp").header("Authorization", "Bearer " + token).exchange();
    }

    private Map<String, String> codeForm(String code) {
        Map<String, String> form = new LinkedHashMap<>();
        form.put("grant_type", "authorization_code");
        form.put("code", code);
        form.put("client_id", CLIENT);
        form.put("redirect_uri", REDIRECT);
        form.put("code_verifier", VERIFIER);
        form.put("resource", properties.resource());
        return form;
    }

    private Map<String, String> refreshForm(String refresh) {
        Map<String, String> form = new LinkedHashMap<>();
        form.put("grant_type", "refresh_token");
        form.put("refresh_token", refresh);
        form.put("client_id", CLIENT);
        form.put("resource", properties.resource());
        return form;
    }

    private MvcTestResult token(Map<String, String> form) {
        var request = mvc.post().uri("/oauth/token").contentType(MediaType.APPLICATION_FORM_URLENCODED);
        form.forEach((name, value) -> {
            if (value != null) {
                request.param(name, value);
            }
        });
        return request.exchange();
    }

    private MvcTestResult revoke(String token) {
        return mvc.post().uri("/oauth/revoke").contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("token", token).exchange();
    }

    private MvcTestResult disconnect(UUID user, UUID connection) {
        return mvc.delete().uri("/api/v1/me/connections/{id}", connection).header("Authorization", bearer(user))
                .exchange();
    }

    private UUID connectionOf(McpConnections.Issued tokens) {
        return connections.authenticate(tokens.accessToken()).orElseThrow().connectionId();
    }

    private int count(String token) {
        return jdbc.queryForObject("SELECT count(*) FROM mcp_token WHERE token_hash = ?", Integer.class,
                RefreshTokenService.hash(token));
    }

    private static String email(UUID user) {
        return "mcp-" + user + "@example.com";
    }

    private UUID user(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, ?)", id, email(id), role);
        return id;
    }

    private String bearer(UUID user) {
        Instant now = Instant.now();
        String role = jdbc.queryForObject("SELECT role FROM app_user WHERE id = ?", String.class, user);
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(SignatureAlgorithm.RS256).build(),
                JwtClaimsSet.builder().issuer(issuer).subject(user.toString()).issuedAt(now)
                        .expiresAt(now.plusSeconds(600)).claim("roles", List.of(role)).build())).getTokenValue();
    }

    private static String read(MvcTestResult result, String field) {
        try {
            return JsonPath.read(result.getResponse().getContentAsString(), "$." + field);
        } catch (java.io.UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }

    static String challenge(String verifier) {
        try {
            return Base64.getUrlEncoder().withoutPadding().encodeToString(
                    MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
