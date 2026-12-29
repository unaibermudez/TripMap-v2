package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.RegisterBody;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import jakarta.servlet.http.Cookie;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class RefreshTokenApiTest {

    private static final String PASSWORD = "una contraseña larga";
    private static final String COOKIE = "tripmap_refresh";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtDecoder decoder;

    @Autowired
    private RefreshTokenService refreshTokens;

    @Test
    void loginSetsTheRefreshCookieWithEveryAttribute() {
        MvcTestResult login = login(newUser());

        assertThat(login).hasStatus(HttpStatus.OK);
        String header = refreshCookieHeader(login);
        assertThat(header).matches(COOKIE + "=[A-Za-z0-9_-]{43};.*")
                .contains("Path=/api/v1/auth", "Max-Age=2592000", "HttpOnly", "Secure", "SameSite=Strict");

        // En la base de datos solo está el hash.
        String value = cookieValue(login);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM refresh_token WHERE token_hash = ?", Integer.class,
                value)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM refresh_token WHERE token_hash = ?", Integer.class,
                RefreshTokenService.hash(value))).isEqualTo(1);
    }

    @Test
    void refreshRotatesTheTokenAndIssuesANewAccessToken() throws Exception {
        UUID user = newUser();
        String first = cookieValue(login(user));

        MvcTestResult refreshed = refresh(first);

        assertThat(refreshed).hasStatus(HttpStatus.OK);
        String second = cookieValue(refreshed);
        assertThat(second).isNotEqualTo(first);
        assertThat(refreshCookieHeader(refreshed)).contains("Max-Age=2592000");
        String accessToken = JsonPath.read(refreshed.getResponse().getContentAsString(), "$.accessToken");
        assertThat(decoder.decode(accessToken).getSubject()).isEqualTo(user.toString());

        assertThat(familyId(first)).isEqualTo(familyId(second));
        assertThat(refresh(first)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(refresh(second)).hasStatus(HttpStatus.OK);
    }

    @Test
    void aRotatedTokenWithinTheGracePeriodIsRejectedWithoutRevokingTheFamily() {
        String first = cookieValue(login(newUser()));
        String second = cookieValue(refresh(first));

        MvcTestResult again = refresh(first);

        assertThat(again).hasStatus(HttpStatus.UNAUTHORIZED);
        // No borra la cookie: puede ser ya la nueva, puesta por la renovación que ganó.
        assertThat(again.getResponse().getHeaders(HttpHeaders.SET_COOKIE)).isEmpty();
        assertThat(refresh(second)).hasStatus(HttpStatus.OK);
    }

    @Test
    void reusingARotatedTokenAfterTheGracePeriodRevokesTheWholeFamily() {
        String first = cookieValue(login(newUser()));
        String second = cookieValue(refresh(first));
        jdbc.update("UPDATE refresh_token SET revoked_at = now() - interval '1 minute' WHERE token_hash = ?",
                RefreshTokenService.hash(first));

        MvcTestResult reuse = refresh(first);

        assertThat(reuse).hasStatus(HttpStatus.UNAUTHORIZED);
        assertCookieCleared(reuse);
        assertThat(refresh(second)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM refresh_token WHERE family_id = ? AND revoked_at IS NULL", Integer.class,
                familyId(first))).isZero();
    }

    @Test
    void twoConcurrentRefreshesWithTheSameTokenProduceASingleSuccessor() throws Exception {
        String token = cookieValue(login(newUser()));
        CountDownLatch start = new CountDownLatch(1);
        Callable<MvcTestResult> call = () -> {
            start.await();
            return refresh(token);
        };

        List<MvcTestResult> results = new ArrayList<>();
        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            List<Future<MvcTestResult>> futures = List.of(executor.submit(call), executor.submit(call));
            start.countDown();
            for (Future<MvcTestResult> future : futures) {
                results.add(future.get());
            }
        }

        List<Integer> statuses = results.stream().map(r -> r.getResponse().getStatus()).sorted().toList();
        assertThat(statuses).containsExactly(200, 401);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM refresh_token WHERE family_id = ?", Integer.class,
                familyId(token))).isEqualTo(2);
        MvcTestResult winner = results.stream().filter(r -> r.getResponse().getStatus() == 200).findFirst()
                .orElseThrow();
        assertThat(refresh(cookieValue(winner))).hasStatus(HttpStatus.OK);
    }

    @Test
    void logoutRevokesTheFamilyAndClearsTheCookie() {
        String first = cookieValue(login(newUser()));
        String second = cookieValue(refresh(first));

        MvcTestResult logout = mvc.post().uri("/api/v1/auth/logout").cookie(new Cookie(COOKIE, second))
                .header("X-Requested-With", "tripmap").exchange();

        assertThat(logout).hasStatus(HttpStatus.NO_CONTENT);
        assertCookieCleared(logout);
        assertThat(refresh(second)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void logoutWithoutACookieStillAnswers204() {
        MvcTestResult logout = mvc.post().uri("/api/v1/auth/logout").header("X-Requested-With", "tripmap").exchange();

        assertThat(logout).hasStatus(HttpStatus.NO_CONTENT);
        assertCookieCleared(logout);
    }

    @Test
    void refreshAndLogoutWithoutTheAntiCsrfHeaderAreForbidden() throws Exception {
        String token = cookieValue(login(newUser()));

        for (MvcTestResult result : List.of(
                mvc.post().uri("/api/v1/auth/refresh").cookie(new Cookie(COOKIE, token)).exchange(),
                mvc.post().uri("/api/v1/auth/refresh").cookie(new Cookie(COOKIE, token))
                        .header("X-Requested-With", "XMLHttpRequest").exchange(),
                mvc.post().uri("/api/v1/auth/logout").cookie(new Cookie(COOKIE, token)).exchange())) {
            assertThat(result).hasStatus(HttpStatus.FORBIDDEN);
            assertThat(JsonPath.<String>read(result.getResponse().getContentAsString(), "$.type"))
                    .isEqualTo("urn:tripmap:problem:missing-csrf-header");
        }
        // Ni el refresh ni el logout rechazados han tocado la sesión.
        assertThat(refresh(token)).hasStatus(HttpStatus.OK);
    }

    @Test
    void theFamilyNeverOutlivesItsAbsoluteLifetime() {
        String first = cookieValue(login(newUser()));
        jdbc.update("UPDATE refresh_token SET family_expires_at = now() + interval '1 hour', "
                + "expires_at = now() + interval '1 hour' WHERE token_hash = ?", RefreshTokenService.hash(first));

        MvcTestResult refreshed = refresh(first);

        assertThat(refreshed).hasStatus(HttpStatus.OK);
        String second = cookieValue(refreshed);
        int maxAge = Integer.parseInt(refreshCookieHeader(refreshed).replaceAll(".*Max-Age=(\\d+).*", "$1"));
        assertThat(maxAge).isBetween(3500, 3600);
        assertThat(jdbc.queryForObject("SELECT expires_at = family_expires_at FROM refresh_token WHERE token_hash = ?",
                Boolean.class, RefreshTokenService.hash(second))).isTrue();

        jdbc.update("UPDATE refresh_token SET family_expires_at = now() - interval '1 second', "
                + "expires_at = now() - interval '1 second' WHERE token_hash = ?", RefreshTokenService.hash(second));
        MvcTestResult expired = refresh(second);
        assertThat(expired).hasStatus(HttpStatus.UNAUTHORIZED);
        assertCookieCleared(expired);
    }

    @Test
    void anUnknownTokenIsRejectedAndTheCookieCleared() throws Exception {
        MvcTestResult unknown = refresh("no-existe");
        assertThat(unknown).hasStatus(HttpStatus.UNAUTHORIZED);
        assertCookieCleared(unknown);
        assertThat(unknown.getResponse().getContentType()).isEqualTo("application/problem+json");
        assertThat(JsonPath.<String>read(unknown.getResponse().getContentAsString(), "$.type"))
                .isEqualTo("urn:tripmap:problem:invalid-refresh-token");
    }

    @Test
    void refreshWithoutACookieAnswers204BecauseThereIsNoSession() throws Exception {
        MvcTestResult missing = mvc.post().uri("/api/v1/auth/refresh").header("X-Requested-With", "tripmap")
                .exchange();

        assertThat(missing).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(missing.getResponse().getHeaders(HttpHeaders.SET_COOKIE)).isEmpty();
        assertThat(missing.getResponse().getContentAsString()).isEmpty();
    }

    @Test
    void aDisabledUserCannotRefresh() {
        UUID user = newUser();
        String token = cookieValue(login(user));
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE id = ?", user);

        MvcTestResult refreshed = refresh(token);

        assertThat(refreshed).hasStatus(HttpStatus.UNAUTHORIZED);
        assertCookieCleared(refreshed);
        jdbc.update("UPDATE app_user SET disabled_at = NULL WHERE id = ?", user);
        assertThat(refresh(token)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void purgeDeletesTokensExpiredMoreThanSevenDaysAgo() {
        String old = cookieValue(login(newUser()));
        String recent = cookieValue(login(newUser()));
        String alive = cookieValue(login(newUser()));
        expire(old, "8 days");
        expire(recent, "6 days");

        refreshTokens.purgeExpired();

        assertThat(exists(old)).isFalse();
        assertThat(exists(recent)).isTrue();
        assertThat(exists(alive)).isTrue();
    }

    private void expire(String token, String ago) {
        jdbc.update("UPDATE refresh_token SET family_expires_at = now() - ?::interval, "
                + "expires_at = now() - ?::interval WHERE token_hash = ?", ago, ago, RefreshTokenService.hash(token));
    }

    private boolean exists(String token) {
        return jdbc.queryForObject("SELECT count(*) FROM refresh_token WHERE token_hash = ?", Integer.class,
                RefreshTokenService.hash(token)) == 1;
    }

    private UUID familyId(String token) {
        return jdbc.queryForObject("SELECT family_id FROM refresh_token WHERE token_hash = ?", UUID.class,
                RefreshTokenService.hash(token));
    }

    private UUID newUser() {
        String email = "u-" + UUID.randomUUID() + "@example.com";
        assertThat(mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(email, PASSWORD))).hasStatus(HttpStatus.ACCEPTED);
        return jdbc.queryForObject("SELECT id FROM app_user WHERE email = ?", UUID.class, email);
    }

    private MvcTestResult login(UUID user) {
        String email = jdbc.queryForObject("SELECT email FROM app_user WHERE id = ?", String.class, user);
        return mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(body(email))
                .exchange();
    }

    private MvcTestResult refresh(String token) {
        return mvc.post().uri("/api/v1/auth/refresh").cookie(new Cookie(COOKIE, token))
                .header("X-Requested-With", "tripmap").exchange();
    }

    private static String body(String email) {
        return "{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}";
    }

    private static String refreshCookieHeader(MvcTestResult result) {
        List<String> headers = result.getResponse().getHeaders(HttpHeaders.SET_COOKIE).stream()
                .filter(h -> h.startsWith(COOKIE + "="))
                .toList();
        assertThat(headers).hasSize(1);
        return headers.getFirst();
    }

    private static String cookieValue(MvcTestResult result) {
        String header = refreshCookieHeader(result);
        return header.substring(COOKIE.length() + 1, header.indexOf(';'));
    }

    private static void assertCookieCleared(MvcTestResult result) {
        assertThat(refreshCookieHeader(result)).startsWith(COOKIE + "=;")
                .contains("Max-Age=0", "Path=/api/v1/auth", "HttpOnly", "Secure", "SameSite=Strict");
    }
}
