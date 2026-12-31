package com.unaibermudez.tripmap.media;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.identity.MediaSession;
import jakarta.servlet.http.Cookie;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Quién ve cada foto (ADR 0010): la matriz entera, y que quitar el acceso vale desde la petición siguiente. */
@SpringBootTest(properties = "tripmap.rate-limit.enabled=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class MediaAccessTest {

    private static final String PASSWORD = "una-contraseña-larga-1";
    private static final MediaType MERGE_PATCH = MediaType.valueOf("application/merge-patch+json");
    private static final List<String> VARIANTS = List.of("thumb", "w800", "w1200", "large");

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private PasswordEncoder passwords;

    @Autowired
    private PhotoStorage storage;

    /** {@code media} y {@code refresh}: las cookies que dejó el login. */
    private record Session(UUID id, String token, Cookie media, Cookie refresh) {
    }

    private Session owner;
    private Session other;

    @BeforeEach
    void users() throws Exception {
        owner = login("USER");
        other = login("USER");
    }

    @Test
    void aPrivatePhotoIsOnlyForItsOwnerAndTheAdminInEveryVariant() throws Exception {
        UUID photo = photoIn(trip(owner, "PRIVATE"), owner);

        assertHidden(photo, null, null);
        assertHidden(photo, other.media(), null);
        assertRestricted(photo, owner.media(), null);
        // Un administrador lee cualquier viaje en TripAccessPolicy; aquí, lo mismo.
        assertRestricted(photo, login("ADMIN").media(), null);
    }

    @Test
    void theAccessTokenDoesNotOpenPhotos() throws Exception {
        UUID photo = photoIn(trip(owner, "PRIVATE"), owner);

        assertThat(mvc.get().uri("/media/{id}/large", photo).header(HttpHeaders.AUTHORIZATION,
                "Bearer " + owner.token())).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void aPublicPhotoIsForEveryoneAndStopsBeingSoWhenTheTripGoesPrivate() throws Exception {
        String trip = trip(owner, "PUBLIC");
        UUID photo = photoIn(trip, owner);
        for (String variant : VARIANTS) {
            var response = get(photo, variant, null, null);
            assertThat(response.getStatus()).as(variant).isEqualTo(200);
            assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).contains("max-age=604800", "private")
                    .doesNotContain("immutable");
        }

        visibility(owner, trip, "PRIVATE");

        assertHidden(photo, null, null);
        assertRestricted(photo, owner.media(), null);
        // Tampoco con la copia de cuando era pública: el 304 pasa por la misma comprobación.
        assertThat(mvc.get().uri("/media/{id}/large", photo).header(HttpHeaders.IF_NONE_MATCH, "\"large\""))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void unpublishingFromTheAdminClosesItsPhotos() throws Exception {
        String trip = trip(owner, "PUBLIC");
        UUID photo = photoIn(trip, owner);

        assertThat(mvc.post().uri("/api/v1/admin/trips/" + trip + "/unpublish").header(HttpHeaders.AUTHORIZATION,
                "Bearer " + login("ADMIN").token()).exchange().getResponse().getStatus()).isLessThan(300);

        assertHidden(photo, null, null);
    }

    @Test
    void disablingTheAccountClosesItsPhotosAndItsSession() throws Exception {
        String trip = trip(owner, "LINK");
        UUID shared = photoIn(trip, owner);
        UUID published = photoIn(trip(owner, "PUBLIC"), owner);
        String permit = permit(openLink(link(owner, trip).read("$.token")), shared);
        assertRestricted(shared, null, permit);
        assertRestricted(shared, owner.media(), null);

        assertThat(mvc.post().uri("/api/v1/admin/users/" + owner.id() + "/disable").header(HttpHeaders.AUTHORIZATION,
                "Bearer " + login("ADMIN").token()).exchange().getResponse().getStatus()).isLessThan(300);

        assertHidden(published, null, null);
        assertHidden(shared, null, permit);
        assertHidden(shared, owner.media(), null);
    }

    @Test
    void aSharedLinkOpensItsPhotosUntilItIsRevoked() throws Exception {
        String trip = trip(owner, "LINK");
        UUID photo = photoIn(trip, owner);
        UUID neighbour = photoIn(trip, owner);
        DocumentContext link = link(owner, trip);
        DocumentContext view = openLink(link.read("$.token"));
        String permit = permit(view, photo);

        assertHidden(photo, null, null);
        assertHidden(photo, other.media(), null);
        assertRestricted(photo, null, permit);
        assertThat(view.jsonString()).doesNotContain(link.<String>read("$.token"));
        // El permiso es de esa foto: con su dirección no se abren las demás.
        assertHidden(neighbour, null, permit);
        assertHidden(photo, null, permit.substring(0, permit.length() - 2) + "xx");
        assertHidden(photo, null, "cualquier-cosa");

        assertThat(mvc.delete().uri("/api/v1/trips/" + trip + "/share-links/" + link.read("$.link.id"))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner.token())).hasStatus(HttpStatus.NO_CONTENT);
        assertHidden(photo, null, permit);
    }

    @Test
    void anExpiredLinkOrATripBackToPrivateCloseTheLinkToo() throws Exception {
        String trip = trip(owner, "LINK");
        UUID photo = photoIn(trip, owner);
        DocumentContext link = link(owner, trip);
        String permit = permit(openLink(link.read("$.token")), photo);

        visibility(owner, trip, "PRIVATE");
        assertHidden(photo, null, permit);
        visibility(owner, trip, "LINK");
        assertRestricted(photo, null, permit);

        jdbc.update("UPDATE share_link SET expires_at = now() - interval '1 minute' WHERE id = ?::uuid",
                link.<String>read("$.link.id"));
        assertHidden(photo, null, permit);
    }

    @Test
    void theLinkOfAnotherTripDoesNotOpenThePhoto() throws Exception {
        UUID photo = photoIn(trip(owner, "LINK"), owner);
        String elsewhere = trip(owner, "LINK");
        UUID moved = photoIn(elsewhere, owner);
        String permit = permit(openLink(link(owner, elsewhere).read("$.token")), moved);

        assertHidden(photo, null, permit);
        // Ni la suya, en cuanto deja de estar en el viaje del enlace.
        assertRestricted(moved, null, permit);
        jdbc.update("UPDATE stop SET photos = '[]' WHERE trip_id = ?::uuid", elsewhere);
        assertHidden(moved, null, permit);
    }

    @Test
    void anUnplacedPhotoIsOnlyForWhoUploadedIt() throws Exception {
        UUID photo = stored(UUID.randomUUID());
        row(photo, trip(owner, "PUBLIC"), owner);

        assertHidden(photo, null, null);
        assertHidden(photo, other.media(), null);
        assertHidden(photo, login("ADMIN").media(), null);
        assertRestricted(photo, owner.media(), null);
    }

    @Test
    void aPhotoWithoutARowFollowsTheTripsThatContainIt() throws Exception {
        UUID published = stored(UUID.randomUUID());
        place(published, trip(owner, "PUBLIC"));
        UUID hidden = stored(UUID.randomUUID());
        place(hidden, trip(owner, "PRIVATE"));
        UUID nowhere = stored(UUID.randomUUID());

        assertThat(get(published, "large", null, null).getStatus()).isEqualTo(200);
        assertHidden(hidden, null, null);
        assertRestricted(hidden, owner.media(), null);
        assertHidden(nowhere, null, null);
        assertHidden(nowhere, owner.media(), null);
    }

    @Test
    void aPhotoInTwoTripsIsAsOpenAsTheMostOpenOfThem() throws Exception {
        UUID photo = photoIn(trip(owner, "PRIVATE"), owner);
        String open = trip(owner, "PUBLIC");
        place(photo, open);
        assertThat(get(photo, "large", null, null).getStatus()).isEqualTo(200);

        visibility(owner, open, "PRIVATE");
        assertHidden(photo, null, null);
    }

    @Test
    void thePhotosOfATripInTheTrashAreOnlyForItsOwner() throws Exception {
        String trip = trip(owner, "PUBLIC");
        UUID photo = photoIn(trip, owner);
        Session admin = login("ADMIN");
        UUID uploadedByAdmin = photoIn(trip, admin);
        UUID shared = photoIn(trip, owner);
        String alive = trip(owner, "PUBLIC");
        place(shared, alive);

        assertThat(mvc.delete().uri("/api/v1/trips/" + trip).header(HttpHeaders.AUTHORIZATION,
                "Bearer " + owner.token())).hasStatus(HttpStatus.NO_CONTENT);

        for (UUID gone : List.of(photo, uploadedByAdmin)) {
            assertHidden(gone, null, null);
            assertHidden(gone, other.media(), null);
            assertHidden(gone, admin.media(), null);
            assertRestricted(gone, owner.media(), null);
        }
        // Está también en un viaje vivo: manda ese.
        assertThat(get(shared, "large", null, null).getStatus()).isEqualTo(200);
        visibility(owner, alive, "PRIVATE");
        assertHidden(shared, null, null);

        assertThat(mvc.post().uri("/api/v1/trips/trash/" + trip + "/restore").header(HttpHeaders.AUTHORIZATION,
                "Bearer " + owner.token())).hasStatus(HttpStatus.OK);
        assertHidden(photo, null, null);
        assertRestricted(photo, owner.media(), null);
    }

    @Test
    void theCookieOnlyTravelsToMediaAndDiesWithTheSession() throws Exception {
        UUID photo = photoIn(trip(owner, "PRIVATE"), owner);
        assertThat(owner.media().getPath()).isEqualTo("/media");
        assertThat(owner.media().isHttpOnly()).isTrue();
        assertThat(owner.media().getSecure()).isTrue();
        assertThat(owner.media().getAttribute("SameSite")).isEqualTo("Strict");

        // Renovar la sesión no invalida la cookie de otra pestaña: es la misma familia.
        MvcTestResult refreshed = mvc.post().uri("/api/v1/auth/refresh").header("X-Requested-With", "tripmap")
                .cookie(owner.refresh()).exchange();
        assertThat(refreshed).hasStatus(HttpStatus.OK);
        assertThat(refreshed.getResponse().getCookie(MediaSession.COOKIE).getValue())
                .isEqualTo(owner.media().getValue());
        assertRestricted(photo, owner.media(), null);

        String forged = UUID.randomUUID() + owner.media().getValue().substring(36);
        assertHidden(photo, new Cookie(MediaSession.COOKIE, forged), null);

        MvcTestResult out = mvc.post().uri("/api/v1/auth/logout").header("X-Requested-With", "tripmap")
                .cookie(refreshed.getResponse().getCookie(owner.refresh().getName())).exchange();
        assertThat(out.getResponse().getCookie(MediaSession.COOKIE).getMaxAge()).isZero();
        assertHidden(photo, owner.media(), null);
    }

    @Test
    void thePermitIsNeverSavedInTheItinerary() throws Exception {
        String trip = trip(owner, "LINK");
        UUID photo = photoIn(trip, owner);
        String src = "/media/" + photo + "/large";
        MvcTestResult read = itinerary(owner, trip);
        String etag = read.getResponse().getHeader(HttpHeaders.ETAG);
        String signed = src + "?link=" + permit(openLink(link(owner, trip).read("$.token")), photo);

        MvcTestResult saved = put(owner, trip, etag, read.getResponse().getContentAsString().replace(src, signed));

        assertThat(saved).hasStatus(HttpStatus.OK);
        assertThat(jdbc.queryForObject("SELECT photos->0->>'src' FROM stop WHERE trip_id = ?::uuid", String.class, trip))
                .isEqualTo(src);
        MvcTestResult again = itinerary(owner, trip);
        assertThat(again.getResponse().getContentAsString()).contains(src).doesNotContain("?link=");
        assertThat(again.getResponse().getHeader(HttpHeaders.ETAG))
                .isEqualTo(saved.getResponse().getHeader(HttpHeaders.ETAG));
        // Y lo que devolvió GET se vuelve a guardar tal cual.
        assertThat(put(owner, trip, again.getResponse().getHeader(HttpHeaders.ETAG),
                again.getResponse().getContentAsString())).hasStatus(HttpStatus.OK);
    }

    @Test
    void seeingSomeoneElsesPhotoIsNotEnoughToPutItInYourOwnTrip() throws Exception {
        UUID secret = photoIn(trip(owner, "PRIVATE"), owner);
        UUID unplaced = stored(UUID.randomUUID());
        row(unplaced, trip(owner, "PRIVATE"), owner);
        UUID published = photoIn(trip(owner, "PUBLIC"), owner);
        String mine = trip(other, "PRIVATE");
        UUID uploaded = photoIn(mine, other);
        MvcTestResult read = itinerary(other, mine);
        String etag = read.getResponse().getHeader(HttpHeaders.ETAG);
        String body = read.getResponse().getContentAsString();

        for (UUID foreign : List.of(secret, unplaced, published)) {
            MvcTestResult rejected = put(other, mine, etag, body.replace(uploaded.toString(), foreign.toString()));
            assertThat(rejected).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
            assertThat(rejected.getResponse().getContentAsString()).contains("photo-not-found",
                    "/chapters/0/stops/0/photos/0/src");
        }
        for (UUID hidden : List.of(secret, unplaced)) {
            assertHidden(hidden, other.media(), null);
        }

        // Ni siquiera un administrador, que las ve todas. Las propias, en cualquiera de sus viajes.
        Session admin = login("ADMIN");
        assertThat(replacePhoto(admin, trip(admin, "PRIVATE"), secret)).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
        assertThat(replacePhoto(owner, trip(owner, "PRIVATE"), secret)).hasStatus(HttpStatus.OK);
        assertThat(replacePhoto(owner, trip(owner, "PRIVATE"), unplaced)).hasStatus(HttpStatus.OK);
    }

    @Test
    void aPhotoWithoutARowIsPlacedByWhoeverSeesItInATrip() throws Exception {
        UUID published = stored(UUID.randomUUID());
        place(published, trip(owner, "PUBLIC"));
        UUID hidden = stored(UUID.randomUUID());
        place(hidden, trip(owner, "PRIVATE"));

        assertThat(replacePhoto(other, trip(other, "PRIVATE"), published)).hasStatus(HttpStatus.OK);
        assertThat(replacePhoto(other, trip(other, "PRIVATE"), hidden)).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
    }

    @Test
    void whoeverEditsATripCanTakeOutAndPutBackThePhotosUploadedToIt() throws Exception {
        Session admin = login("ADMIN");
        String trip = trip(owner, "PRIVATE");
        UUID byOwner = photoIn(trip, owner);
        UUID byAdmin = photoIn(trip, admin);

        for (Session who : List.of(owner, admin)) {
            MvcTestResult read = itinerary(who, trip);
            String body = read.getResponse().getContentAsString();
            assertThat(body).contains(byOwner.toString(), byAdmin.toString());
            MvcTestResult removed = put(who, trip, read.getResponse().getHeader(HttpHeaders.ETAG),
                    JsonPath.parse(body).set("$.chapters[*].stops[*].photos", List.of()).jsonString());
            assertThat(removed).hasStatus(HttpStatus.OK);
            assertThat(removed.getResponse().getContentAsString()).doesNotContain("/media/");
            assertThat(put(who, trip, removed.getResponse().getHeader(HttpHeaders.ETAG), body))
                    .hasStatus(HttpStatus.OK);
        }
    }

    @Test
    void aCopyOfAnIdeaIsEditedAndSavedWithItsUploadedPhotos() throws Exception {
        Session admin = login("ADMIN");
        String idea = trip(admin, "PUBLIC");
        jdbc.update("""
                UPDATE trip SET kind = 'TEMPLATE', owner_id = '00000000-0000-0000-0000-000000000001'
                WHERE id = ?::uuid""", idea);
        UUID photo = photoIn(idea, admin);
        MvcTestResult copied = mvc.post().uri("/api/v1/trips/" + idea + "/duplicate")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + other.token()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Copia\",\"startDate\":\"2027-06-12\"}").exchange();
        assertThat(copied).hasStatus(HttpStatus.CREATED);
        String copy = json(copied).read("$.id");

        MvcTestResult read = itinerary(other, copy);
        MvcTestResult saved = put(other, copy, read.getResponse().getHeader(HttpHeaders.ETAG),
                JsonPath.parse(read.getResponse().getContentAsString())
                        .set("$.chapters[0].stops[0].title", "Otro título").jsonString());

        assertThat(saved).hasStatus(HttpStatus.OK);
        assertThat(saved.getResponse().getContentAsString()).contains(photo.toString());
        // No la subió: si la quita, no la vuelve a poner, aunque la idea siga publicada.
        String kept = saved.getResponse().getContentAsString();
        MvcTestResult removed = put(other, copy, saved.getResponse().getHeader(HttpHeaders.ETAG),
                JsonPath.parse(kept).set("$.chapters[0].stops[0].photos", List.of()).jsonString());
        assertThat(put(other, copy, removed.getResponse().getHeader(HttpHeaders.ETAG), kept))
                .hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
    }

    @Test
    void aPhotoUploadedToSomeoneElsesTripIsNotPlacedElsewhereWhileItIsOnlyInTheirTrash() throws Exception {
        Session admin = login("ADMIN");
        String theirs = trip(owner, "PRIVATE");
        UUID photo = photoIn(theirs, admin);
        assertThat(mvc.delete().uri("/api/v1/trips/" + theirs).header(HttpHeaders.AUTHORIZATION,
                "Bearer " + owner.token())).hasStatus(HttpStatus.NO_CONTENT);

        for (Session who : List.of(admin, owner)) {
            assertThat(replacePhoto(who, trip(who, "PRIVATE"), photo)).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
        }
    }

    @Test
    void onlyAnAdminPlacesAPhotoWithoutARowThatIsInNoTrip() throws Exception {
        UUID orphan = stored(UUID.randomUUID());
        Session admin = login("ADMIN");

        for (Session who : List.of(owner, admin)) {
            String trip = trip(who, "PRIVATE");
            UUID placed = photoIn(trip, who);
            MvcTestResult read = itinerary(who, trip);
            MvcTestResult result = put(who, trip, read.getResponse().getHeader(HttpHeaders.ETAG),
                    read.getResponse().getContentAsString().replace(placed.toString(), orphan.toString()));
            if (who == admin) {
                assertThat(result).hasStatus(HttpStatus.OK);
            } else {
                assertThat(result).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
                assertThat(result.getResponse().getContentAsString()).contains("photo-not-found");
                assertHidden(orphan, who.media(), null);
                assertHidden(orphan, admin.media(), null);
            }
        }
    }

    @Test
    void aTripKeepsThePhotoWithoutARowItAlreadyHas() throws Exception {
        UUID photo = stored(UUID.randomUUID());
        String trip = trip(owner, "PRIVATE");
        place(photo, trip);
        MvcTestResult read = itinerary(owner, trip);

        assertThat(put(owner, trip, read.getResponse().getHeader(HttpHeaders.ETAG),
                read.getResponse().getContentAsString())).hasStatus(HttpStatus.OK);
        assertRestricted(photo, owner.media(), null);
    }

    @Test
    void aCopyKeepsItsPhotosButCannotTakeBackOneFromAWithdrawnOriginal() throws Exception {
        String idea = trip(login("ADMIN"), "PUBLIC");
        jdbc.update("""
                UPDATE trip SET kind = 'TEMPLATE', owner_id = '00000000-0000-0000-0000-000000000001'
                WHERE id = ?::uuid""", idea);
        UUID photo = stored(UUID.randomUUID());
        place(photo, idea);
        MvcTestResult copied = mvc.post().uri("/api/v1/trips/" + idea + "/duplicate")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + other.token()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Copia\",\"startDate\":\"2027-06-12\"}").exchange();
        assertThat(copied).hasStatus(HttpStatus.CREATED);
        String copy = json(copied).read("$.id");
        jdbc.update("UPDATE trip SET visibility = 'PRIVATE' WHERE id = ?::uuid", idea);
        assertRestricted(photo, other.media(), null);

        MvcTestResult read = itinerary(other, copy);
        String body = read.getResponse().getContentAsString();
        assertThat(body).contains(photo.toString());
        MvcTestResult removed = put(other, copy, read.getResponse().getHeader(HttpHeaders.ETAG),
                JsonPath.parse(body).set("$.chapters[0].stops[0].photos", List.of()).jsonString());
        assertThat(removed).hasStatus(HttpStatus.OK);

        assertThat(put(other, copy, removed.getResponse().getHeader(HttpHeaders.ETAG), body))
                .hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
        assertHidden(photo, other.media(), null);
    }

    @Test
    void thePreviewOfASecretLinkCarriesThePermitOfItsPhoto() throws Exception {
        String trip = trip(owner, "LINK");
        UUID photo = photoIn(trip, owner);
        String token = link(owner, trip).read("$.token");

        String html = mvc.get().uri("/s/" + token).exchange().getResponse().getContentAsString();

        String start = "property=\"og:image\" content=\"http://localhost";
        assertThat(html).contains(start + "/media/" + photo + "/");
        String image = html.substring(html.indexOf(start) + start.length());
        assertThat(mvc.get().uri(java.net.URI.create(image.substring(0, image.indexOf('"'))))).hasStatus(HttpStatus.OK);
    }

    private void assertHidden(UUID photo, Cookie session, String permit) throws Exception {
        for (String variant : VARIANTS) {
            assertThat(get(photo, variant, session, permit).getStatus()).as(variant).isEqualTo(404);
        }
    }

    /** Se ve, pero el navegador tiene que volver a preguntar cada vez. */
    private void assertRestricted(UUID photo, Cookie session, String permit) throws Exception {
        for (String variant : VARIANTS) {
            var response = get(photo, variant, session, permit);
            assertThat(response.getStatus()).as(variant).isEqualTo(200);
            assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).as(variant).contains("no-cache", "private")
                    .doesNotContain("max-age", "immutable");
            assertThat(response.getHeader(HttpHeaders.ETAG)).isEqualTo("\"" + variant + "\"");
        }
    }

    private MockHttpServletResponse get(UUID photo, String variant, Cookie session, String permit) {
        var request = mvc.get().uri("/media/{id}/{variant}", photo, variant);
        if (session != null) {
            request = request.cookie(session);
        }
        if (permit != null) {
            request = request.param("link", permit);
        }
        return request.exchange().getResponse();
    }

    private Session login(String role) {
        UUID id = UUID.randomUUID();
        String email = "u-" + id + "@example.com";
        jdbc.update("""
                INSERT INTO app_user (id, email, role, password_hash, email_verified_at) VALUES (?, ?, ?, ?, now())""",
                id, email, role, passwords.encode(PASSWORD));
        MvcTestResult result = mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}").exchange();
        assertThat(result).hasStatus(HttpStatus.OK);
        return new Session(id, json(result).read("$.accessToken"),
                result.getResponse().getCookie(MediaSession.COOKIE), result.getResponse().getCookie("tripmap_refresh"));
    }

    private String trip(Session who, String visibility) {
        MvcTestResult created = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"visibility\":\"" + visibility + "\"}").exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        return json(created).read("$.id");
    }

    private void visibility(Session who, String trip, String visibility) {
        Long version = jdbc.queryForObject("SELECT version FROM trip WHERE id = ?::uuid", Long.class, trip);
        assertThat(mvc.patch().uri("/api/v1/trips/" + trip).header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token())
                .header(HttpHeaders.IF_MATCH, "\"" + version + "\"").contentType(MERGE_PATCH)
                .content("{\"visibility\":\"" + visibility + "\"}")).hasStatus(HttpStatus.OK);
    }

    private DocumentContext link(Session who, String trip) {
        MvcTestResult created = mvc.post().uri("/api/v1/trips/" + trip + "/share-links")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"expiry\":\"DAYS_7\"}").exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        return json(created);
    }

    private DocumentContext openLink(String token) {
        MvcTestResult view = mvc.get().uri("/api/v1/public/shared/" + token).exchange();
        assertThat(view).hasStatus(HttpStatus.OK);
        return json(view);
    }

    private static String permit(DocumentContext view, UUID photo) {
        String prefix = "/media/" + photo + "/large?link=";
        return view.<List<String>>read("$..photos[*].src").stream().filter(src -> src.startsWith(prefix)).findFirst()
                .orElseThrow().substring(prefix.length());
    }

    private MvcTestResult itinerary(Session who, String trip) {
        return mvc.get().uri("/api/v1/trips/" + trip + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token()).exchange();
    }

    private MvcTestResult put(Session who, String trip, String etag, String body) {
        return mvc.put().uri("/api/v1/trips/" + trip + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token()).header(HttpHeaders.IF_MATCH, etag)
                .contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }

    /** Pone en {@code trip} una foto de quien guarda, por SQL, y la cambia por {@code photo} con un PUT. */
    private MvcTestResult replacePhoto(Session who, String trip, UUID photo) throws Exception {
        UUID placed = photoIn(trip, who);
        MvcTestResult read = itinerary(who, trip);
        return put(who, trip, read.getResponse().getHeader(HttpHeaders.ETAG),
                read.getResponse().getContentAsString().replace(placed.toString(), photo.toString()));
    }

    private static DocumentContext json(MvcTestResult result) {
        return JsonPath.parse(new String(result.getResponse().getContentAsByteArray(),
                java.nio.charset.StandardCharsets.UTF_8));
    }

    private UUID photoIn(String trip, Session uploader) {
        UUID photo = stored(UUID.randomUUID());
        row(photo, trip, uploader);
        place(photo, trip);
        return photo;
    }

    private UUID stored(UUID photo) {
        for (String variant : VARIANTS) {
            storage.put(PhotoService.key(photo, variant), new byte[] { 1 });
        }
        return photo;
    }

    private void row(UUID photo, String trip, Session uploader) {
        jdbc.update("INSERT INTO photo (id, trip_id, owner_id, width, height, bytes) VALUES (?, ?::uuid, ?, 10, 10, 100)",
                photo, trip, uploader.id());
    }

    /** Cada foto en su capítulo y su parada, escritos por SQL. */
    private void place(UUID photo, String trip) {
        UUID chapter = UUID.randomUUID();
        Integer position = jdbc.queryForObject("SELECT count(*) FROM chapter WHERE trip_id = ?::uuid", Integer.class, trip);
        jdbc.update("INSERT INTO chapter (id, trip_id, position, title, color) VALUES (?, ?::uuid, ?, 'c', '#112233')",
                chapter, trip, position);
        jdbc.update("""
                INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start, body,
                    arrival_mode, photos)
                VALUES (?, ?::uuid, ?, ?, ?, 'n', 't', 'ES', 'SRID=4326;POINT(1 1)'::geography, 1, '', ?, ?::jsonb)""",
                UUID.randomUUID(), trip, chapter, position, "s-" + position, position == 0 ? null : "CAR",
                "[{\"src\":\"/media/" + photo + "/large\",\"width\":10,\"height\":10}]");
    }
}
