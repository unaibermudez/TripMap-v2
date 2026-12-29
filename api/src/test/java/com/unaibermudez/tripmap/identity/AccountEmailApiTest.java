package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.RegisterBody;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import jakarta.servlet.http.Cookie;
import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.web.util.UriComponentsBuilder;

/** Verificación de email y recuperación de contraseña, con el envío simulado espiado. */
@SpringBootTest(properties = "tripmap.mail.web-base-url=https://tripmap.example")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class AccountEmailApiTest {

    private static final String PASSWORD = "una contraseña larga";
    private static final String NEW_PASSWORD = "otra contraseña larga";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AccountEmails emails;

    @MockitoSpyBean
    private Mailer mailer;

    @Test
    void registeringSendsAVerificationLinkThatVerifiesTheEmail() throws Exception {
        String email = register();
        assertThat(emailVerified(email)).isFalse();

        URI link = deliver(email);

        assertThat(link.toString()).startsWith("https://tripmap.example/verificar-email?token=");
        String token = token(link);
        assertThat(token).matches("[A-Za-z0-9_-]{43}");
        // En la base solo está el hash.
        assertThat(jdbc.queryForObject("SELECT count(*) FROM email_token WHERE token_hash = ?", Integer.class,
                token)).isZero();
        assertThat(jdbc.queryForObject("SELECT purpose FROM email_token WHERE token_hash = ?", String.class,
                RefreshTokenService.hash(token))).isEqualTo("VERIFY_EMAIL");

        assertThat(verifyEmailWithSession(email, token)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(emailVerified(email)).isTrue();
        String accessToken = accessToken(email, PASSWORD);
        assertThat(mvc.get().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken))
                .bodyJson().extractingPath("$.emailVerified").isEqualTo(true);
    }

    @Test
    void theOwnerKeepsThePasswordWhenOpeningTheLinkWithTheirSession() throws Exception {
        // El caso de siempre: se registra, la web entra con esa contraseña y el enlace se abre en ese navegador.
        String email = register();
        Cookie session = login(email, PASSWORD).getResponse().getCookie("tripmap_refresh");
        String token = token(deliver(email));

        assertThat(verifyEmail(token, session)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(emailVerified(email)).isTrue();
        assertThat(login(email, PASSWORD)).hasStatus(HttpStatus.OK);
        assertThat(mvc.post().uri("/api/v1/auth/refresh").header("X-Requested-With", "tripmap").cookie(session))
                .hasStatus(HttpStatus.OK);
    }

    @Test
    void aDisabledAccountsSessionCannotVerifyTheEmail() throws Exception {
        String email = register();
        String token = token(deliver(email));
        Cookie session = login(email, PASSWORD).getResponse().getCookie("tripmap_refresh");
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE email = ?", email);

        assertNeedsSession(verifyEmail(token, session));
        assertThat(emailVerified(email)).isFalse();
    }

    @Test
    void aLinkOpenedWithoutASessionOfItsAccountVerifiesNothing() throws Exception {
        // Alguien da de alta con contraseña el email de otra persona. Si esa persona abre el enlace,
        // la cuenta no puede quedar verificada con la contraseña ajena.
        String email = register();
        String token = token(deliver(email));

        assertNeedsSession(verifyEmail(token));
        assertThat(emailVerified(email)).isFalse();

        // Tampoco con la sesión de otra cuenta.
        String other = register();
        Cookie otherSession = login(other, PASSWORD).getResponse().getCookie("tripmap_refresh");
        assertNeedsSession(verifyEmail(token, otherSession));
        assertThat(emailVerified(email)).isFalse();
        assertThat(emailVerified(other)).isFalse();

        // Ni con la sesión buena sin la cabecera anti-CSRF.
        Cookie own = login(email, PASSWORD).getResponse().getCookie("tripmap_refresh");
        assertNeedsSession(mvc.post().uri("/api/v1/auth/verify-email").cookie(own)
                .contentType(MediaType.APPLICATION_JSON).content("{\"token\":\"" + token + "\"}").exchange());
        assertThat(emailVerified(email)).isFalse();

        // Ni con una sesión cerrada.
        Cookie closed = login(email, PASSWORD).getResponse().getCookie("tripmap_refresh");
        assertThat(mvc.post().uri("/api/v1/auth/logout").header("X-Requested-With", "tripmap").cookie(closed))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertNeedsSession(verifyEmail(token, closed));
        assertThat(emailVerified(email)).isFalse();

        // El token no se ha gastado: quien conoce la contraseña entra y lo usa.
        assertThat(verifyEmailWithSession(email, token)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(emailVerified(email)).isTrue();
    }

    @Test
    void theOwnerOfTheEmailRecoversTheAccountByResettingThePassword() {
        // La otra salida del dueño del email: restablecer. La contraseña ajena deja de valer y el
        // email queda verificado, porque el enlace demuestra que es suyo.
        String email = register();
        requestReset(email);

        assertThat(resetPassword(token(deliver(email)), NEW_PASSWORD)).hasStatus(HttpStatus.OK);

        assertThat(emailVerified(email)).isTrue();
        assertThat(login(email, PASSWORD)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(login(email, NEW_PASSWORD)).hasStatus(HttpStatus.OK);
    }

    @Test
    void aTokenWorksOnlyOnce() {
        String email = register();
        String token = token(deliver(email));

        assertThat(verifyEmailWithSession(email, token)).hasStatus(HttpStatus.NO_CONTENT);
        assertInvalidToken(verifyEmailWithSession(email, token));
    }

    @Test
    void anExpiredTokenIsRejected() {
        String email = register();
        String token = token(deliver(email));
        jdbc.update("UPDATE email_token SET expires_at = now() - interval '1 second' WHERE token_hash = ?",
                RefreshTokenService.hash(token));

        assertInvalidToken(verifyEmail(token));
        assertThat(emailVerified(email)).isFalse();
    }

    @Test
    void aTokenOnlyServesItsOwnPurpose() {
        String email = register();
        String verifyToken = token(deliver(email));
        requestReset(email);
        String resetToken = token(deliver(email));

        assertInvalidToken(resetPassword(verifyToken, NEW_PASSWORD));
        assertInvalidToken(verifyEmail(resetToken));
        // Ninguno se ha gastado por intentarlo en el sitio equivocado.
        assertThat(verifyEmailWithSession(email, verifyToken)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(resetPassword(resetToken, NEW_PASSWORD)).hasStatus(HttpStatus.OK);
    }

    @Test
    void anUnknownOrMalformedTokenGetsTheSameError() {
        assertInvalidToken(verifyEmail("a".repeat(43)));
        assertInvalidToken(verifyEmail("no-es-un-token"));
        assertThat(verifyEmail("")).hasStatus(HttpStatus.BAD_REQUEST).bodyJson()
                .extractingPath("$.errors[0].pointer").isEqualTo("/token");
    }

    @Test
    void resendingIssuesANewLinkAndInvalidatesThePreviousOne() {
        String email = register();
        String first = token(deliver(email));

        assertThat(mvc.post().uri("/api/v1/me/verify-email")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken(email, PASSWORD)))
                .hasStatus(HttpStatus.ACCEPTED);
        String second = token(deliver(email));

        assertThat(second).isNotEqualTo(first);
        assertInvalidToken(verifyEmailWithSession(email, first));
        assertThat(verifyEmailWithSession(email, second)).hasStatus(HttpStatus.NO_CONTENT);
    }

    @Test
    void resendingOnceVerifiedSendsNothing() {
        String email = register();
        assertThat(verifyEmailWithSession(email, token(deliver(email)))).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(mvc.post().uri("/api/v1/me/verify-email")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken(email, PASSWORD)))
                .hasStatus(HttpStatus.ACCEPTED);
        assertThat(pendingJobs(email)).isEmpty();
    }

    @Test
    void resettingThePasswordClosesEverySessionAndOpensANewOne() throws Exception {
        String email = register();
        Cookie oldSession = login(email, PASSWORD).getResponse().getCookie("tripmap_refresh");
        requestReset(email);
        URI link = deliver(email);
        assertThat(link.toString()).startsWith("https://tripmap.example/restablecer?token=");

        MvcTestResult reset = resetPassword(token(link), NEW_PASSWORD);

        // Responde como /login: token de acceso en el cuerpo y refresh en la cookie.
        assertThat(reset).hasStatus(HttpStatus.OK).bodyJson().extractingPath("$.tokenType").isEqualTo("Bearer");
        String accessToken = JsonPath.read(reset.getResponse().getContentAsString(), "$.accessToken");
        assertThat(mvc.get().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken))
                .hasStatus(HttpStatus.OK).bodyJson().extractingPath("$.email").isEqualTo(email);
        Cookie newSession = reset.getResponse().getCookie("tripmap_refresh");
        assertThat(newSession).isNotNull();
        assertThat(newSession.isHttpOnly()).isTrue();
        assertThat(newSession.getSecure()).isTrue();
        assertThat(newSession.getPath()).isEqualTo("/api/v1/auth");
        assertThat(newSession.getValue()).isNotEqualTo(oldSession.getValue());
        // La sesión que había ya no se renueva; la nueva, sí.
        assertThat(refresh(oldSession)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(refresh(newSession)).hasStatus(HttpStatus.OK);
        assertThat(login(email, PASSWORD)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(login(email, NEW_PASSWORD)).hasStatus(HttpStatus.OK);
        assertThat(jdbc.queryForObject("SELECT password_hash FROM app_user WHERE email = ?", String.class, email))
                .startsWith("$argon2id$");
    }

    @Test
    void aSpentResetTokenOpensNoSecondSession() throws Exception {
        String email = register();
        requestReset(email);
        String token = token(deliver(email));
        assertThat(resetPassword(token, NEW_PASSWORD)).hasStatus(HttpStatus.OK);

        MvcTestResult again = resetPassword(token, "una tercera contraseña");

        assertInvalidToken(again);
        assertThat(again.getResponse().getHeaders(HttpHeaders.SET_COOKIE)).isEmpty();
        assertThat(login(email, NEW_PASSWORD)).hasStatus(HttpStatus.OK);
    }

    @Test
    void aDisabledAccountGetsNoSessionNorANewPasswordFromAResetLink() throws Exception {
        String email = register();
        requestReset(email);
        String token = token(deliver(email));
        // Desactivada con el enlace ya en el buzón.
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE email = ?", email);
        String hashBefore = jdbc.queryForObject("SELECT password_hash FROM app_user WHERE email = ?", String.class,
                email);

        MvcTestResult reset = resetPassword(token, NEW_PASSWORD);

        assertInvalidToken(reset);
        assertThat(reset.getResponse().getHeaders(HttpHeaders.SET_COOKIE)).isEmpty();
        assertThat(reset.getResponse().getContentAsString()).doesNotContain("accessToken");
        assertThat(jdbc.queryForObject("SELECT password_hash FROM app_user WHERE email = ?", String.class, email))
                .isEqualTo(hashBefore);
    }

    @Test
    void theNewPasswordFollowsTheRegistrationRules() {
        String email = register();
        requestReset(email);
        String token = token(deliver(email));

        assertThat(resetPassword(token, "corta")).hasStatus(HttpStatus.BAD_REQUEST).bodyJson()
                .extractingPath("$.errors[0].pointer").isEqualTo("/password");
        // El token sigue valiendo tras el 400.
        assertThat(resetPassword(token, NEW_PASSWORD)).hasStatus(HttpStatus.OK);
    }

    @Test
    void askingForAResetNeedsAValidEmail() {
        assertThat(requestReset("no-es-un-email")).hasStatus(HttpStatus.BAD_REQUEST).bodyJson()
                .extractingPath("$.errors[0].pointer").isEqualTo("/email");
        assertThat(requestReset(" ")).hasStatus(HttpStatus.BAD_REQUEST).bodyJson()
                .extractingPath("$.errors[*].pointer").asArray().containsOnly("/email");
    }

    @Test
    void askingForAResetSaysTheSameWhetherTheAccountExistsOrNot() throws Exception {
        String email = register();
        String unknown = "nadie-" + UUID.randomUUID() + "@example.com";

        MvcTestResult existing = requestReset(email);
        MvcTestResult missing = requestReset(unknown);

        assertThat(existing).hasStatus(HttpStatus.ACCEPTED);
        assertThat(missing).hasStatus(HttpStatus.ACCEPTED);
        assertThat(existing.getResponse().getContentAsString()).isEqualTo(missing.getResponse().getContentAsString())
                .isEmpty();
        assertThat(existing.getResponse().getHeaderNames()).isEqualTo(missing.getResponse().getHeaderNames());
        // La cuenta que existe tiene su correo en la cola, además del de verificación del alta.
        assertThat(pendingJobs(email)).extracting(job -> (String) job.get("payload"))
                .filteredOn(payload -> payload.contains("RESET_PASSWORD")).hasSize(1);
        verify(mailer, never()).send(eq(unknown), org.mockito.ArgumentMatchers.any());
    }

    @Test
    void aGoogleOnlyAccountGetsAReminderToSignInWithGoogleAndNoResetToken() {
        String email = googleAccount();

        assertThat(requestReset(email)).hasStatus(HttpStatus.ACCEPTED);

        assertThat(pendingJobs(email)).extracting(job -> (String) job.get("payload"))
                .singleElement().asString().contains("\"signInWithGoogle\": true");
        URI link = deliver(email);
        assertThat(link.toString()).isEqualTo("https://tripmap.example/login");
        verify(mailer).send(eq(email), org.mockito.ArgumentMatchers.argThat(m -> m.subject().equals("Tu cuenta de TripMap entra con Google") && m.link().equals(link)));
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM email_token t JOIN app_user u ON u.id = t.user_id WHERE u.email = ?""",
                Integer.class, email)).isZero();
    }

    @Test
    void anAccountWithoutPasswordNorGoogleGetsNothing() {
        UUID id = UUID.randomUUID();
        String email = "huerfana-" + id + "@example.com";
        jdbc.update("INSERT INTO app_user (id, email, role, email_verified_at) VALUES (?, ?, 'USER', now())", id,
                email);

        assertThat(requestReset(email)).hasStatus(HttpStatus.ACCEPTED);
        assertThat(pendingJobs(email)).isEmpty();
    }

    @Test
    void aDisabledAccountGetsNeitherTheResetNorTheGoogleReminder() {
        String withPassword = register();
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE email = ?", withPassword);
        String google = googleAccount();
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE email = ?", google);

        assertThat(requestReset(withPassword)).hasStatus(HttpStatus.ACCEPTED);
        assertThat(requestReset(google)).hasStatus(HttpStatus.ACCEPTED);

        assertThat(pendingJobs(withPassword)).extracting(job -> (String) job.get("payload"))
                .noneMatch(payload -> payload.contains("RESET_PASSWORD"));
        assertThat(pendingJobs(google)).isEmpty();
    }

    @Test
    void theReminderIsDroppedIfTheAccountSetsAPasswordBeforeItIsSent() {
        String email = googleAccount();
        requestReset(email);
        jdbc.update("UPDATE app_user SET password_hash = 'x' WHERE email = ?", email);

        for (Map<String, Object> job : pendingJobs(email)) {
            emails.handle((String) job.get("payload"));
        }

        verify(mailer, never()).send(eq(email), org.mockito.ArgumentMatchers.any());
    }

    @Test
    void theResetAnswerIsTheSameForEveryKindOfAccount() throws Exception {
        MvcTestResult withPassword = requestReset(register());
        MvcTestResult google = requestReset(googleAccount());
        MvcTestResult missing = requestReset("nadie-" + UUID.randomUUID() + "@example.com");
        String disabledEmail = register();
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE email = ?", disabledEmail);
        MvcTestResult disabled = requestReset(disabledEmail);

        for (MvcTestResult result : List.of(google, missing, disabled)) {
            assertThat(result).hasStatus(withPassword.getResponse().getStatus());
            assertThat(result.getResponse().getContentAsString())
                    .isEqualTo(withPassword.getResponse().getContentAsString());
            assertThat(result.getResponse().getHeaderNames()).isEqualTo(withPassword.getResponse().getHeaderNames());
        }
    }

    @Test
    void jobsEnqueuedBeforeTheGoogleReminderExistedStillSend() {
        String email = register();
        UUID id = jdbc.queryForObject("SELECT id FROM app_user WHERE email = ?", UUID.class, email);

        emails.handle("{\"userId\":\"" + id + "\",\"purpose\":\"VERIFY_EMAIL\"}");
        emails.handle("{\"userId\":\"" + id + "\",\"purpose\":\"RESET_PASSWORD\"}");

        verify(mailer).send(eq(email), org.mockito.ArgumentMatchers.argThat(m -> m.subject().equals("Confirma tu correo en TripMap")
                && m.link().getPath().equals("/verificar-email")));
        verify(mailer).send(eq(email), org.mockito.ArgumentMatchers.argThat(m -> m.subject().equals("Cambia tu contraseña de TripMap")
                && m.link().getPath().equals("/restablecer")));
    }

    @Test
    void normalEmailJobsKeepTheirOldPayload() {
        String email = register();

        assertThat(pendingJobs(email)).extracting(job -> (String) job.get("payload"))
                .singleElement().asString().doesNotContain("signInWithGoogle");
    }

    private String googleAccount() {
        UUID id = UUID.randomUUID();
        String email = "google-" + id + "@example.com";
        jdbc.update("INSERT INTO app_user (id, email, role, email_verified_at) VALUES (?, ?, 'USER', now())", id,
                email);
        jdbc.update("INSERT INTO user_identity (id, user_id, provider, subject) VALUES (?, ?, 'GOOGLE', ?)",
                UUID.randomUUID(), id, "sub-" + id);
        return email;
    }

    @Test
    void withTheFlagOffAnUnverifiedAccountPublishesAsBefore() {
        String email = register();

        assertThat(mvc.post().uri("/api/v1/trips")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken(email, PASSWORD))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"kind\":\"JOURNEY\",\"visibility\":\"PUBLIC\"}"))
                .hasStatus(HttpStatus.CREATED);
    }

    private void assertNeedsSession(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.type")
                .isEqualTo("urn:tripmap:problem:verification-needs-session");
    }

    private void assertInvalidToken(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST).bodyJson().extractingPath("$.type")
                .isEqualTo("urn:tripmap:problem:invalid-email-token");
    }

    /** Hace los trabajos de correo pendientes del usuario, como el worker, y devuelve el último enlace enviado. */
    private URI deliver(String email) {
        List<Map<String, Object>> jobs = pendingJobs(email);
        assertThat(jobs).isNotEmpty();
        for (Map<String, Object> job : jobs) {
            jdbc.update("DELETE FROM job WHERE id = ?", job.get("id"));
            emails.handle((String) job.get("payload"));
        }
        ArgumentCaptor<MailMessage> message = ArgumentCaptor.forClass(MailMessage.class);
        verify(mailer, atLeastOnce()).send(eq(email), message.capture());
        return message.getValue().link();
    }

    private List<Map<String, Object>> pendingJobs(String email) {
        return jdbc.queryForList("""
                SELECT j.id, j.payload::text AS payload FROM job j JOIN app_user u ON u.id::text = j.payload->>'userId'
                WHERE j.type = 'identity.email' AND j.status = 'PENDING' AND u.email = ? ORDER BY j.id""", email);
    }

    private static String token(URI link) {
        return UriComponentsBuilder.fromUri(link).build().getQueryParams().getFirst("token");
    }

    private String register() {
        String email = "mail-" + UUID.randomUUID() + "@example.com";
        assertThat(mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(email, PASSWORD)))
                .hasStatus(HttpStatus.ACCEPTED);
        return email;
    }

    private boolean emailVerified(String email) {
        return jdbc.queryForObject("SELECT email_verified_at IS NOT NULL FROM app_user WHERE email = ?",
                Boolean.class, email);
    }

    private MvcTestResult verifyEmail(String token) {
        return mvc.post().uri("/api/v1/auth/verify-email").contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"" + token + "\"}").exchange();
    }

    private MvcTestResult verifyEmail(String token, Cookie session) {
        return mvc.post().uri("/api/v1/auth/verify-email").cookie(session).header("X-Requested-With", "tripmap")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"" + token + "\"}").exchange();
    }

    /** Abre el enlace con una sesión recién abierta de esa cuenta, como hace la web tras el alta. */
    private MvcTestResult verifyEmailWithSession(String email, String token) {
        return verifyEmail(token, login(email, PASSWORD).getResponse().getCookie("tripmap_refresh"));
    }

    private MvcTestResult requestReset(String email) {
        return mvc.post().uri("/api/v1/auth/password-reset").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\"}").exchange();
    }

    private MvcTestResult resetPassword(String token, String password) {
        return mvc.post().uri("/api/v1/auth/password-reset/confirm").contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\":\"" + token + "\",\"password\":\"" + password + "\"}").exchange();
    }

    private MvcTestResult refresh(Cookie session) {
        return mvc.post().uri("/api/v1/auth/refresh").header("X-Requested-With", "tripmap").cookie(session)
                .exchange();
    }

    private MvcTestResult login(String email, String password) {
        return mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}").exchange();
    }

    private String accessToken(String email, String password) {
        try {
            return JsonPath.read(login(email, password).getResponse().getContentAsString(), "$.accessToken");
        } catch (java.io.UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }
}
