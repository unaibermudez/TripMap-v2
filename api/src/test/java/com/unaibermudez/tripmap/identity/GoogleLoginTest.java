package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.github.tomakehurst.wiremock.verification.LoggedRequest;
import com.unaibermudez.tripmap.RegisterBody;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.MultiValueMap;
import org.springframework.web.util.UriComponents;
import org.springframework.web.util.UriComponentsBuilder;
import org.springframework.web.util.UriUtils;

/** El baile completo con un Google simulado (WireMock), sin llamar a Google. */
@SpringBootTest(properties = {
        "tripmap.google.client-id=" + FakeGoogle.CLIENT_ID,
        "tripmap.google.client-secret=" + FakeGoogle.CLIENT_SECRET})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class GoogleLoginTest {

    @DynamicPropertySource
    static void google(DynamicPropertyRegistry registry) {
        registry.add("tripmap.google.issuer-uri", () -> FakeGoogle.instance().issuer());
    }

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private EmailTokens emailTokens;

    @Autowired
    private ApplicationContext context;

    @Autowired
    private McpConnections mcpConnections;

    @Autowired
    private TransactionTemplate transactions;

    @Test
    void theAuthorizationRequestUsesPkceS256AndTheTokenRequestSendsTheVerifier() throws Exception {
        Dance dance = start(mvc);
        UriComponents authorize = dance.authorize();
        MultiValueMap<String, String> params = authorize.getQueryParams();

        assertThat(authorize.toUriString()).startsWith(FakeGoogle.instance().issuer() + "/authorize");
        assertThat(params.getFirst("client_id")).isEqualTo(FakeGoogle.CLIENT_ID);
        assertThat(params.getFirst("response_type")).isEqualTo("code");
        assertThat(decoded(authorize, "scope").replace('+', ' ')).isEqualTo("openid email profile");
        assertThat(params.getFirst("code_challenge_method")).isEqualTo("S256");
        assertThat(params.getFirst("code_challenge")).isNotBlank();
        assertThat(decoded(authorize, "redirect_uri")).isEqualTo("http://localhost/login/oauth2/code/google");

        MvcTestResult back = finish(mvc, dance, newSubject(), newEmail(), true);
        assertThat(back.getResponse().getRedirectedUrl()).endsWith(GoogleLoginHandler.CALLBACK);

        LoggedRequest tokenRequest = FakeGoogle.instance().lastTokenRequest();
        String verifier = decoded(UriComponentsBuilder.fromUriString("?" + tokenRequest.getBodyAsString()).build(),
                "code_verifier");
        assertThat(verifier).isNotBlank();
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
        assertThat(Base64.getUrlEncoder().withoutPadding().encodeToString(digest))
                .isEqualTo(decoded(authorize, "code_challenge"));
        assertThat(tokenRequest.getHeader(HttpHeaders.AUTHORIZATION)).startsWith("Basic ");
    }

    @Test
    void aNewGoogleAccountSignsUpAndGetsTheRefreshCookie() throws Exception {
        String subject = newSubject();
        String email = newEmail();
        Dance dance = start(mvc);

        MvcTestResult back = finish(mvc, dance, subject, email.toUpperCase(), true);

        assertThat(back).hasStatus(HttpStatus.FOUND);
        assertThat(back.getResponse().getRedirectedUrl()).endsWith(GoogleLoginHandler.CALLBACK);
        assertThat(dance.session().isInvalid()).isTrue();
        // Ni el token de Google ni el de acceso viajan en la redirección: solo la cookie de refresh.
        assertThat(back.getResponse().getRedirectedUrl()).doesNotContain("token");
        String refresh = refreshCookie(back);
        assertThat(refresh).isNotBlank();

        var user = jdbc.queryForMap("SELECT id, password_hash, email_verified_at, username, display_name "
                + "FROM app_user WHERE email = ?",
                email);
        assertThat(user.get("password_hash")).isNull();
        assertThat(user.get("email_verified_at")).isNotNull();
        // El nombre público lo elige después: ni sale del email ni del perfil de Google.
        assertThat(user.get("username")).isNull();
        assertThat(user.get("display_name")).isNull();
        assertThat(userIdFor(subject)).isEqualTo(user.get("id"));

        MvcTestResult refreshed = mvc.post().uri("/api/v1/auth/refresh")
                .header(AuthController.CSRF_HEADER, AuthController.CSRF_HEADER_VALUE)
                .cookie(new Cookie(SessionIssuer.COOKIE, refresh)).exchange();
        assertThat(refreshed).hasStatus(HttpStatus.OK);
        assertThat(refreshed).bodyJson().extractingPath("$.accessToken").isNotNull();
    }

    @Test
    void theSecondLoginFindsTheSameUserBySubjectEvenIfTheEmailChanged() {
        String subject = newSubject();
        String firstEmail = newEmail();
        finish(mvc, start(mvc), subject, firstEmail, true);
        UUID user = userIdFor(subject);

        String newEmail = newEmail();
        MvcTestResult again = finish(mvc, start(mvc), subject, newEmail, true);

        assertThat(again.getResponse().getRedirectedUrl()).endsWith(GoogleLoginHandler.CALLBACK);
        assertThat(refreshCookie(again)).isNotBlank();
        assertThat(userIdFor(subject)).isEqualTo(user);
        assertThat(count("SELECT count(*) FROM app_user WHERE email = ?", newEmail)).isZero();
        assertThat(count("SELECT count(*) FROM user_identity WHERE subject = ?", subject)).isEqualTo(1);
    }

    @Test
    void aVerifiedEmailLinksTheGoogleAccountToAnExistingUser() {
        String email = newEmail();
        UUID existing = registerWithPassword(email);
        String subject = newSubject();

        MvcTestResult back = finish(mvc, start(mvc), subject, email, true);

        assertThat(back.getResponse().getRedirectedUrl()).endsWith(GoogleLoginHandler.CALLBACK);
        assertThat(userIdFor(subject)).isEqualTo(existing);
        assertThat(count("SELECT count(*) FROM app_user WHERE email = ?", email)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT email_verified_at IS NOT NULL FROM app_user WHERE id = ?",
                Boolean.class, existing)).isTrue();
    }

    /**
     * Alguien registra con contraseña el email de otra persona (sin verificarlo) y espera. Cuando
     * su dueño entra con Google, la cuenta pasa a ser suya y no puede quedar nada del atacante.
     */
    @Test
    void linkingAnUnverifiedPasswordAccountDropsThePasswordAndTheExistingSessions() {
        String email = newEmail();
        UUID existing = registerWithPassword(email);
        String attackerRefresh = refreshCookie(passwordLogin(email));
        assertThat(attackerRefresh).isNotBlank();
        String stillValid = refreshCookie(passwordLogin(email));
        McpConnections.Issued assistant = McpConnectionsTest.connect(context, existing);
        String pendingCode = McpConnectionsTest.approve(context, existing);

        MvcTestResult back = finish(mvc, start(mvc), newSubject(), email, true);

        assertThat(back.getResponse().getRedirectedUrl()).endsWith(GoogleLoginHandler.CALLBACK);
        assertThat(jdbc.queryForObject("SELECT password_hash FROM app_user WHERE id = ?", String.class, existing))
                .isNull();
        assertThat(passwordLogin(email)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(refresh(stillValid)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(refresh(attackerRefresh)).hasStatus(HttpStatus.UNAUTHORIZED);
        // Tampoco los asistentes que conectó, ni un permiso aprobado y sin canjear.
        assertThat(mcpConnections.authenticate(assistant.accessToken())).isEmpty();
        assertThat(mcpConnections.rotate(assistant.refreshToken(), McpConnectionsTest.CLIENT)).isEmpty();
        assertThat(McpConnectionsTest.redeem(mcpConnections, pendingCode)).isEmpty();
        // Solo queda viva la sesión nueva, la de Google.
        assertThat(count("SELECT count(*) FROM refresh_token WHERE user_id = ? AND revoked_at IS NULL", existing))
                .isEqualTo(1);
        assertThat(refresh(refreshCookie(back))).hasStatus(HttpStatus.OK);
    }

    /**
     * El camino entero: el enlace de verificación llega a quien no tiene sesión, la web recibe
     * 403 verification-needs-session, el dueño del email entra con Google y la contraseña ajena
     * queda descartada, con el mismo enlace ya inservible para dejarla verificada.
     */
    @Test
    void theOwnerWhoCannotUseTheVerificationLinkRecoversTheAccountWithGoogle() {
        String email = newEmail();
        UUID existing = registerWithPassword(email);
        String token = emailTokens.issue(existing, EmailTokens.Purpose.VERIFY_EMAIL);

        MvcTestResult needsSession = mvc.post().uri("/api/v1/auth/verify-email")
                .contentType(MediaType.APPLICATION_JSON).content("{\"token\":\"" + token + "\"}").exchange();
        assertThat(needsSession).hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.type")
                .isEqualTo("urn:tripmap:problem:verification-needs-session");
        assertThat(jdbc.queryForObject("SELECT email_verified_at IS NULL FROM app_user WHERE id = ?",
                Boolean.class, existing)).isTrue();

        finish(mvc, start(mvc), newSubject(), email, true);

        assertThat(jdbc.queryForObject("SELECT password_hash FROM app_user WHERE id = ?", String.class, existing))
                .isNull();
        // Tampoco hereda el nombre público que eligió quien la registró, que queda libre.
        assertThat(jdbc.queryForMap("SELECT username, display_name FROM app_user WHERE id = ?", existing).values())
                .containsOnlyNulls();
        assertThat(count("SELECT count(*) FROM username_claim WHERE user_id = ?", existing)).isZero();
        assertThat(passwordLogin(email)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(jdbc.queryForObject("SELECT email_verified_at IS NOT NULL FROM app_user WHERE id = ?",
                Boolean.class, existing)).isTrue();
    }

    /** Un PUT /me/profile que confirma mientras el login está a medias: antes, el login fallaba por la FK. */
    @Test
    void aProfileSavedWhileGoogleLinksTheAccountDoesNotBreakTheLogin() throws Exception {
        String email = newEmail();
        UUID existing = registerWithPassword(email);
        jdbc.update("UPDATE app_user SET username = NULL, display_name = NULL WHERE id = ?", existing);
        jdbc.update("DELETE FROM username_claim WHERE user_id = ?", existing);
        String username = RegisterBody.randomUsername();
        String subject = newSubject();
        Dance dance = start(mvc);

        CompletableFuture<MvcTestResult> login = transactions.execute(status -> {
            jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR UPDATE", existing);
            jdbc.update("INSERT INTO username_claim (username, user_id, used) VALUES (?, ?, true)", username, existing);
            jdbc.update("UPDATE app_user SET username = ?, display_name = 'Ana' WHERE id = ?", username, existing);
            CompletableFuture<MvcTestResult> running =
                    CompletableFuture.supplyAsync(() -> finish(mvc, dance, subject, email, true));
            waitUntilBlockedOrDone(running);
            return running;
        });

        assertThat(login.get(30, TimeUnit.SECONDS).getResponse().getRedirectedUrl())
                .endsWith(GoogleLoginHandler.CALLBACK);
        assertThat(userIdFor(subject)).isEqualTo(existing);
    }

    private void waitUntilBlockedOrDone(CompletableFuture<?> running) {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
        while (!running.isDone() && System.nanoTime() < deadline
                && count("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = ?", "Lock") == 0) {
            Thread.onSpinWait();
        }
    }

    @Test
    void linkingAnAlreadyVerifiedAccountKeepsItsPasswordAndSessions() {
        String email = newEmail();
        UUID existing = registerWithPassword(email);
        jdbc.update("UPDATE app_user SET email_verified_at = now() WHERE id = ?", existing);
        String session = refreshCookie(passwordLogin(email));

        finish(mvc, start(mvc), newSubject(), email, true);

        assertThat(jdbc.queryForObject("SELECT password_hash FROM app_user WHERE id = ?", String.class, existing))
                .isNotNull();
        assertThat(passwordLogin(email)).hasStatus(HttpStatus.OK);
        assertThat(refresh(session)).hasStatus(HttpStatus.OK);
    }

    @Test
    void aSecondGoogleAccountIsNotLinkedToAUserThatAlreadyHasOne() {
        String email = newEmail();
        String first = newSubject();
        finish(mvc, start(mvc), first, email, true);
        UUID user = userIdFor(first);
        String second = newSubject();

        MvcTestResult back = finish(mvc, start(mvc), second, email, true);

        assertError(back, "account-conflict");
        assertThat(count("SELECT count(*) FROM user_identity WHERE subject = ?", second)).isZero();
        assertThat(count("SELECT count(*) FROM user_identity WHERE user_id = ?", user)).isEqualTo(1);
        // La primera cuenta de Google sigue entrando.
        assertThat(finish(mvc, start(mvc), first, email, true).getResponse().getRedirectedUrl())
                .endsWith(GoogleLoginHandler.CALLBACK);
    }
    @Test
    void anUnverifiedEmailNeverLinksToAnExistingUser() {
        String email = newEmail();
        registerWithPassword(email);
        String subject = newSubject();
        Dance dance = start(mvc);

        MvcTestResult back = finish(mvc, dance, subject, email, false);

        assertError(back, "email-not-verified");
        assertThat(dance.session().isInvalid()).isTrue();
        assertThat(count("SELECT count(*) FROM user_identity WHERE subject = ?", subject)).isZero();
    }

    @Test
    void anUnverifiedEmailDoesNotSignUpEither() {
        String email = newEmail();

        assertError(finish(mvc, start(mvc), newSubject(), email, false), "email-not-verified");
        assertThat(count("SELECT count(*) FROM app_user WHERE email = ?", email)).isZero();
    }

    @Test
    void aDisabledUserCannotEnter() {
        String subject = newSubject();
        finish(mvc, start(mvc), subject, newEmail(), true);
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE id = ?", userIdFor(subject));

        assertError(finish(mvc, start(mvc), subject, newEmail(), true), "account-disabled");
    }

    @Test
    void aDisabledPasswordUserIsNotLinked() {
        String email = newEmail();
        UUID existing = registerWithPassword(email);
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE id = ?", existing);
        String subject = newSubject();

        assertError(finish(mvc, start(mvc), subject, email, true), "account-disabled");
        assertThat(count("SELECT count(*) FROM user_identity WHERE subject = ?", subject)).isZero();
    }

    @Test
    void aTamperedStateIsRejected() {
        Dance dance = start(mvc);
        Dance tampered = new Dance(dance.session(), dance.authorize(), "otro-" + dance.state(), dance.nonce());
        String email = newEmail();

        MvcTestResult back = finish(mvc, tampered, newSubject(), email, true);

        assertError(back, "oauth-failed");
        assertThat(count("SELECT count(*) FROM app_user WHERE email = ?", email)).isZero();
    }

    @Test
    void comingBackWithoutTheSessionOfTheDanceIsRejected() {
        Dance dance = start(mvc);
        Dance withoutSession = new Dance(new MockHttpSession(), dance.authorize(), dance.state(), dance.nonce());

        assertError(finish(mvc, withoutSession, newSubject(), newEmail(), true), "oauth-failed");
    }

    @Test
    void theProvidersEndpointSaysGoogleIsOn() {
        assertThat(mvc.get().uri("/api/v1/auth/providers")).bodyJson().extractingPath("$.google").isEqualTo(true);
    }

    @Test
    void theApiStaysStateless() {
        MvcTestResult result = mvc.get().uri("/api/v1/auth/providers").exchange();

        assertThat(result.getRequest().getSession(false)).isNull();
    }

    /** Lo que guarda la sesión del baile y lo que viaja a Google en la URL de autorización. */
    record Dance(MockHttpSession session, UriComponents authorize, String state, String nonce) {
    }

    static Dance start(MockMvcTester mvc) {
        MvcTestResult result = mvc.get().uri("/oauth2/authorization/google").exchange();
        assertThat(result).hasStatus(HttpStatus.FOUND);
        UriComponents authorize = UriComponentsBuilder.fromUriString(result.getResponse().getRedirectedUrl()).build();
        MockHttpSession session = (MockHttpSession) result.getRequest().getSession(false);
        assertThat(session).isNotNull();
        // El state lleva relleno base64 (=), que en la URL va codificado.
        return new Dance(session, authorize, decoded(authorize, "state"), decoded(authorize, "nonce"));
    }

    static String decoded(UriComponents uri, String name) {
        return UriUtils.decode(uri.getQueryParams().getFirst(name), StandardCharsets.UTF_8);
    }

    static MvcTestResult finish(MockMvcTester mvc, Dance dance, String subject, String email, boolean verified) {
        FakeGoogle.instance().willAuthenticate(dance.nonce(), subject, email, verified);
        return mvc.get().uri("/login/oauth2/code/google")
                .param("code", "codigo-" + UUID.randomUUID())
                .param("state", dance.state())
                .session(dance.session())
                .exchange();
    }

    static void assertError(MvcTestResult result, String code) {
        assertThat(result).hasStatus(HttpStatus.FOUND);
        assertThat(result.getResponse().getRedirectedUrl()).endsWith("/login?error=" + code);
        assertThat(result.getResponse().getHeaders(HttpHeaders.SET_COOKIE))
                .noneMatch(header -> header.startsWith(SessionIssuer.COOKIE + "="));
    }

    static String newSubject() {
        return "google-" + UUID.randomUUID();
    }

    static String newEmail() {
        return "g-" + UUID.randomUUID() + "@example.com";
    }

    private UUID registerWithPassword(String email) {
        assertThat(mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(email, "una contraseña larga")))
                .hasStatus(HttpStatus.ACCEPTED);
        return jdbc.queryForObject("SELECT id FROM app_user WHERE email = ?", UUID.class, email);
    }

    private MvcTestResult passwordLogin(String email) {
        return mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"una contraseña larga\"}").exchange();
    }

    private MvcTestResult refresh(String cookie) {
        return mvc.post().uri("/api/v1/auth/refresh").header(AuthController.CSRF_HEADER, AuthController.CSRF_HEADER_VALUE)
                .cookie(new Cookie(SessionIssuer.COOKIE, cookie)).exchange();
    }

    private UUID userIdFor(String subject) {
        return jdbc.queryForObject("SELECT user_id FROM user_identity WHERE provider = 'GOOGLE' AND subject = ?",
                UUID.class, subject);
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    private static String refreshCookie(MvcTestResult result) {
        List<String> headers = result.getResponse().getHeaders(HttpHeaders.SET_COOKIE);
        return headers.stream()
                .filter(header -> header.startsWith(SessionIssuer.COOKIE + "="))
                .map(header -> header.substring(SessionIssuer.COOKIE.length() + 1, header.indexOf(';')))
                .findFirst()
                .orElse(null);
    }
}
