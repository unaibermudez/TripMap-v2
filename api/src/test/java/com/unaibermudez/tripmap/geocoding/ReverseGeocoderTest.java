package com.unaibermudez.tripmap.geocoding;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.ingest.PhotoGroup;
import com.unaibermudez.tripmap.ingest.PhotoGroupNamer;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Geocodificación inversa contra un Nominatim simulado con WireMock y PostGIS real. */
@SpringBootTest(properties = "tripmap.geocoding.min-interval=300ms")
@Import(TestcontainersConfiguration.class)
class ReverseGeocoderTest {

    private static final WireMockServer NOMINATIM = new WireMockServer(options().dynamicPort());

    static {
        NOMINATIM.start();
    }

    @DynamicPropertySource
    static void nominatim(DynamicPropertyRegistry registry) {
        registry.add("tripmap.geocoding.base-url", () -> "http://localhost:" + NOMINATIM.port());
        registry.add("tripmap.geocoding.user-agent", () -> "TripMapTest/1 (+https://example.com)");
    }

    @AfterAll
    static void stop() {
        NOMINATIM.stop();
    }

    @Autowired
    private ReverseGeocoder geocoder;

    @Autowired
    private PhotoGroupNamer namer;

    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    void reset() {
        NOMINATIM.resetAll();
        jdbc.update("DELETE FROM reverse_geocode_cache");
    }

    private static String address(String field, String name, String countryCode) {
        return "{\"name\":\"" + name + "\",\"display_name\":\"" + name + ", Algo, Mundo\",\"address\":{\"" + field
                + "\":\"" + name + "\",\"country_code\":\"" + countryCode + "\"}}";
    }

    @Test
    void returnsNameAndUppercaseCountryAndAsksForTheCellCentre() {
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).willReturn(okJson(address("town", "Vik", "is"))));

        Optional<ReversePlace> place = geocoder.reverse(63.41949, -19.00654);

        assertThat(place).contains(new ReversePlace("Vik", "IS"));
        NOMINATIM.verify(1, getRequestedFor(urlPathEqualTo("/reverse"))
                .withHeader("User-Agent", equalTo("TripMapTest/1 (+https://example.com)"))
                .withQueryParam("format", equalTo("jsonv2"))
                .withQueryParam("addressdetails", equalTo("1"))
                .withQueryParam("lat", equalTo("63.419"))
                .withQueryParam("lon", equalTo("-19.007")));
    }

    @Test
    void picksCityOverSuburbAndFallsBackToTheTopLevelName() {
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).withQueryParam("lat", equalTo("64.147"))
                .willReturn(okJson("{\"name\":\"Hallgrimskirkja\",\"display_name\":\"Hallgrimskirkja, Reikiavik\","
                        + "\"address\":{\"suburb\":\"Miðborg\",\"city\":\"Reikiavik\",\"country_code\":\"is\"}}")));
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).withQueryParam("lat", equalTo("64.5"))
                .willReturn(okJson("{\"name\":\"Cabaña\",\"display_name\":\"Cabaña, Islandia\","
                        + "\"address\":{\"country_code\":\"is\"}}")));

        assertThat(geocoder.reverse(64.1470, -21.9)).contains(new ReversePlace("Reikiavik", "IS"));
        assertThat(geocoder.reverse(64.5, -21.9)).contains(new ReversePlace("Cabaña", "IS"));
    }

    @Test
    void nearbyPointsShareOneCellAndTheSecondCallDoesNotReachTheNetwork() {
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).willReturn(okJson(address("village", "Skogar", "IS"))));

        Optional<ReversePlace> first = geocoder.reverse(63.5321, -19.5111);
        Optional<ReversePlace> second = geocoder.reverse(63.5324, -19.5113);

        assertThat(second).isEqualTo(first).contains(new ReversePlace("Skogar", "IS"));
        NOMINATIM.verify(1, getRequestedFor(urlPathEqualTo("/reverse")));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM reverse_geocode_cache", Integer.class)).isEqualTo(1);
    }

    @Test
    void pointsInDifferentCellsAreNotMixed() {
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).willReturn(okJson(address("village", "Skogar", "IS"))));

        geocoder.reverse(63.5321, -19.5111);
        geocoder.reverse(63.5341, -19.5111);

        NOMINATIM.verify(2, getRequestedFor(urlPathEqualTo("/reverse")));
    }

    @Test
    void noResultIsCachedToo() {
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).willReturn(okJson("{\"error\":\"Unable to geocode\"}")));

        assertThat(geocoder.reverse(0.0, -30.0)).isEmpty();
        assertThat(geocoder.reverse(0.0001, -30.0001)).isEmpty();

        NOMINATIM.verify(1, getRequestedFor(urlPathEqualTo("/reverse")));
    }

    @Test
    void failuresAreNotCached() {
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).willReturn(aResponse().withStatus(500)));

        assertThatThrownBy(() -> geocoder.reverse(65.0, -18.0)).isInstanceOf(GeocodingUnavailableException.class);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM reverse_geocode_cache", Integer.class)).isZero();
    }

    @Test
    void rejectsCoordinatesOutOfRange() {
        assertThatThrownBy(() -> geocoder.reverse(91, 0)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> geocoder.reverse(0, Double.NaN)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void distinctRequestsAreSpacedByTheMinimumIntervalAndCachedOnesAreFree() {
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).willReturn(okJson(address("city", "Akureyri", "IS"))));
        List<PhotoGroup> groups = List.of(group(65.001), group(65.011), group(65.021), group(65.031), group(65.001));

        long start = System.nanoTime();
        List<Optional<ReversePlace>> names = namer.name(groups);
        Duration elapsed = Duration.ofNanos(System.nanoTime() - start);

        assertThat(names).hasSize(5).allSatisfy(n -> assertThat(n).contains(new ReversePlace("Akureyri", "IS")));
        NOMINATIM.verify(4, getRequestedFor(urlPathEqualTo("/reverse")));
        // 4 peticiones distintas con 300 ms de separación: al menos 3 intervalos; la repetida no cuenta.
        assertThat(elapsed).isGreaterThanOrEqualTo(Duration.ofMillis(900)).isLessThan(Duration.ofSeconds(4));
    }

    private static PhotoGroup group(double lat) {
        return new PhotoGroup(lat, -18.0, null, null, List.of());
    }
}
