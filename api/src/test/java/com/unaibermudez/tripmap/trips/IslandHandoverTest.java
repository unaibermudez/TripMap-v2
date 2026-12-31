package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.trips.PublicFixtures.Account;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Los changelogs 15.8 y 15.8b: Islandia pasa a la cuenta de su autor y el arranque lo respeta. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class IslandHandoverTest {

    private static final String SLUG = "islandia-2026";
    private static final String USERNAME = "unaibermudez";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private TripRepository trips;

    @Autowired
    private TripSeeder seeder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private PublicFixtures fixtures;

    /** La base se comparte con otras clases: cada test parte de, y deja, Islandia recién sembrada. */
    @BeforeEach
    @AfterEach
    void reseed() throws Exception {
        fixtures = new PublicFixtures(mvc, jdbc, encoder, issuer, trips);
        jdbc.update("DELETE FROM seed_handover");
        jdbc.update("DELETE FROM trip WHERE slug = ?", SLUG);
        jdbc.update("UPDATE app_user SET username = NULL WHERE username = ?", USERNAME);
        jdbc.update("DELETE FROM username_claim WHERE username = ?", USERNAME);
        seed();
    }

    @Test
    void theTripChangesOwnerAndCountsInTheirQuotaAndNothingElseChanges() throws Exception {
        Account author = author();
        jdbc.update("INSERT INTO user_quota (user_id, trips_used, photos_used) VALUES (?, 2, 7)", author.id());
        String before = everythingButTheOwnerOfIceland();

        handOver();

        assertThat(owner()).isEqualTo(author.id());
        assertThat(quota(author)).isEqualTo("3/7");
        assertThat(everythingButTheOwnerOfIceland()).isEqualTo(before);
    }

    @Test
    void theQuotaRowIsCreatedIfTheAuthorHadNone() throws Exception {
        Account author = author();
        jdbc.update("DELETE FROM user_quota WHERE user_id = ?", author.id());

        handOver();

        assertThat(owner()).isEqualTo(author.id());
        assertThat(quota(author)).isEqualTo("1/0");
    }

    @Test
    void withoutThatUserNothingChanges() throws Exception {
        String before = everythingButTheOwnerOfIceland();
        String quotas = allQuotas();

        handOver();

        assertThat(owner()).isEqualTo(TripSeeder.AUTHOR_ID);
        assertThat(everythingButTheOwnerOfIceland()).isEqualTo(before);
        assertThat(allQuotas()).isEqualTo(quotas);
        assertThat(trips.isSeedHandedOver(SLUG)).isFalse();
    }

    @Test
    void theSeederDoesNotBringBackAHandedOverTripThatItsOwnerDeletes() throws Exception {
        Account author = author();
        handOver();
        UUID id = trips.findBySlug(SLUG).orElseThrow().getId();
        assertThat(mvc.delete().uri("/api/v1/trips/{id}", id).header(HttpHeaders.AUTHORIZATION, author.bearer()))
                .hasStatus(HttpStatus.NO_CONTENT);

        // En la papelera sigue ocupando su slug: el arranque ni la repite ni la toca.
        seed();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip WHERE slug = ? AND deleted_at IS NOT NULL",
                Integer.class, SLUG)).isEqualTo(1);
        assertThat(trips.findBySlug(SLUG)).isEmpty();

        assertThat(mvc.delete().uri("/api/v1/trips/trash/{id}", id).header(HttpHeaders.AUTHORIZATION, author.bearer()))
                .hasStatus(HttpStatus.NO_CONTENT);
        seed();

        assertThat(trips.existsBySlug(SLUG)).isFalse();
    }

    @Test
    void onADatabaseWithoutHandoverTheSeederLoadsItWithItsRoutes() throws Exception {
        // reseed() ya lo ha borrado y sembrado con la tabla vacía.
        assertThat(owner()).isEqualTo(TripSeeder.AUTHOR_ID);
        assertThat(routes()).isPositive();
    }

    @Test
    void theSeederAddsNoRoutesToATripOfAnotherOwner() throws Exception {
        author();
        handOver();
        jdbc.update("DELETE FROM route_segment WHERE stop_id IN (SELECT s.id FROM stop s "
                + "JOIN trip t ON t.id = s.trip_id WHERE t.slug = ?)", SLUG);

        seed();

        assertThat(routes()).isZero();
    }

    @Test
    void theNewOwnerReadsAndSavesItAndItMovesToTheirProfile() throws Exception {
        Account author = author();
        assertThat(profileSlugs("tripmap")).contains(SLUG);
        handOver();
        String uri = "/api/v1/trips/" + trips.findBySlug(SLUG).orElseThrow().getId() + "/itinerary";

        MvcTestResult read = mvc.get().uri(uri).header(HttpHeaders.AUTHORIZATION, author.bearer()).exchange();
        assertThat(read).hasStatus(HttpStatus.OK);
        assertThat(mvc.put().uri(uri).header(HttpHeaders.AUTHORIZATION, author.bearer())
                .header(HttpHeaders.IF_MATCH, read.getResponse().getHeader(HttpHeaders.ETAG))
                .contentType(MediaType.APPLICATION_JSON)
                .content(read.getResponse().getContentAsString(StandardCharsets.UTF_8)))
                .hasStatus(HttpStatus.OK);

        assertThat(profileSlugs(USERNAME)).containsExactly(SLUG);
        assertThat(profileSlugs("tripmap")).isNotEmpty().doesNotContain(SLUG);
    }

    private Account author() {
        Account account = fixtures.accountWithoutUsername();
        fixtures.rename(account, USERNAME, "Autor");
        return account;
    }

    private void seed() throws IOException {
        seeder.run(new DefaultApplicationArguments());
    }

    /** Las sentencias de los dos changelogs, menos el CREATE TABLE, que Liquibase ya ejecutó. */
    private void handOver() throws IOException {
        for (String file : List.of("15.8-islandia-autor", "15.8b-semilla-entregada")) {
            String sql = Files.readAllLines(Path.of("src/main/resources/db/changelog/" + file + ".sql"),
                    StandardCharsets.UTF_8).stream().filter(line -> !line.startsWith("--"))
                    .collect(Collectors.joining("\n"));
            Arrays.stream(sql.split(";")).map(String::strip)
                    .filter(statement -> !statement.isEmpty() && !statement.startsWith("CREATE"))
                    .forEach(jdbc::execute);
        }
    }

    private UUID owner() {
        return jdbc.queryForObject("SELECT owner_id FROM trip WHERE slug = ?", UUID.class, SLUG);
    }

    private long routes() {
        return jdbc.queryForObject("SELECT count(*) FROM route_segment r JOIN stop s ON s.id = r.stop_id "
                + "JOIN trip t ON t.id = s.trip_id WHERE t.slug = ?", Long.class, SLUG);
    }

    private String quota(Account account) {
        return jdbc.queryForObject("SELECT trips_used || '/' || photos_used FROM user_quota WHERE user_id = ?",
                String.class, account.id());
    }

    private String allQuotas() {
        return jdbc.queryForObject("SELECT coalesce(string_agg(q::text, ';' ORDER BY q.user_id), '') "
                + "FROM user_quota q", String.class);
    }

    /** Todas las filas de viajes, capítulos, paradas (con sus fotos) y tramos, salvo el dueño de Islandia. */
    private String everythingButTheOwnerOfIceland() {
        return jdbc.queryForObject("""
                SELECT concat(
                    (SELECT string_agg((CASE WHEN t.slug = ? THEN to_jsonb(t) - 'owner_id' ELSE to_jsonb(t) END)::text,
                        ';' ORDER BY t.id) FROM trip t),
                    (SELECT string_agg(c::text, ';' ORDER BY c.id) FROM chapter c),
                    (SELECT string_agg(s::text, ';' ORDER BY s.id) FROM stop s),
                    (SELECT string_agg(r::text, ';' ORDER BY r.stop_id) FROM route_segment r))""",
                String.class, SLUG);
    }

    private List<String> profileSlugs(String username) throws Exception {
        MvcTestResult result = mvc.get().uri("/api/v1/public/users/{username}?size=50", username).exchange();
        assertThat(result).hasStatus(HttpStatus.OK);
        return JsonPath.read(result.getResponse().getContentAsString(), "$.trips.items[*].slug");
    }
}
