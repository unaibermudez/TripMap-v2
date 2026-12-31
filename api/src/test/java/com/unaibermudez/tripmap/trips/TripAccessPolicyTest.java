package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;

import com.unaibermudez.tripmap.trips.TripAccessPolicy.Viewer;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

/** La matriz completa: quién mira (dueño, otro usuario, administrador, anónimo) por visibilidad. */
class TripAccessPolicyTest {

    private static final UUID OWNER = UUID.randomUUID();

    private final TripRepository trips = mock(TripRepository.class);
    private final TripAccessPolicy policy = new TripAccessPolicy(trips,
            mock(com.unaibermudez.tripmap.identity.EmailVerification.class));

    enum Who {
        OWNER(new Viewer(TripAccessPolicyTest.OWNER, false)),
        OTHER_USER(new Viewer(UUID.randomUUID(), false)),
        ADMIN(new Viewer(UUID.randomUUID(), true)),
        OWNER_ADMIN(new Viewer(TripAccessPolicyTest.OWNER, true)),
        ANONYMOUS(Viewer.ANONYMOUS);

        final Viewer viewer;

        Who(Viewer viewer) {
            this.viewer = viewer;
        }
    }

    static Stream<Arguments> matrix() {
        return Stream.of(
                // quién, visibilidad, lee, edita
                Arguments.of(Who.OWNER, Trip.Visibility.PRIVATE, true, true),
                Arguments.of(Who.OWNER, Trip.Visibility.LINK, true, true),
                Arguments.of(Who.OWNER, Trip.Visibility.PUBLIC, true, true),
                Arguments.of(Who.OTHER_USER, Trip.Visibility.PRIVATE, false, false),
                Arguments.of(Who.OTHER_USER, Trip.Visibility.LINK, false, false),
                Arguments.of(Who.OTHER_USER, Trip.Visibility.PUBLIC, true, false),
                Arguments.of(Who.ADMIN, Trip.Visibility.PRIVATE, true, true),
                Arguments.of(Who.ADMIN, Trip.Visibility.LINK, true, true),
                Arguments.of(Who.ADMIN, Trip.Visibility.PUBLIC, true, true),
                Arguments.of(Who.OWNER_ADMIN, Trip.Visibility.PRIVATE, true, true),
                Arguments.of(Who.OWNER_ADMIN, Trip.Visibility.LINK, true, true),
                Arguments.of(Who.OWNER_ADMIN, Trip.Visibility.PUBLIC, true, true),
                Arguments.of(Who.ANONYMOUS, Trip.Visibility.PRIVATE, false, false),
                Arguments.of(Who.ANONYMOUS, Trip.Visibility.LINK, false, false),
                Arguments.of(Who.ANONYMOUS, Trip.Visibility.PUBLIC, true, false));
    }

    @ParameterizedTest(name = "{0} sobre un viaje {1}: lee {2}, edita {3}")
    @MethodSource("matrix")
    void decidesWhoReadsAndWhoEdits(Who who, Trip.Visibility visibility, boolean read, boolean edit) {
        for (Trip.Kind kind : Trip.Kind.values()) {
            Trip trip = new Trip(OWNER, "viaje", "Viaje", kind, visibility);

            assertThat(policy.canRead(who.viewer, trip)).isEqualTo(read);
            assertThat(policy.canEdit(who.viewer, trip)).isEqualTo(edit);
        }
    }

    @ParameterizedTest
    @EnumSource(Who.class)
    void aTripInTheTrashIsNotReadByAnyoneAndOnlyItsOwnerSeesItsPhotos(Who who) {
        for (Trip.Visibility visibility : Trip.Visibility.values()) {
            Trip trip = new Trip(OWNER, "viaje", "Viaje", Trip.Kind.JOURNEY, visibility);
            ReflectionTestUtils.setField(trip, "deletedAt", Instant.now());

            assertThat(policy.canRead(who.viewer, trip)).isFalse();
            assertThat(policy.canEdit(who.viewer, trip)).isFalse();
            assertThat(policy.canReadByLink(trip)).isFalse();
            assertThat(policy.canSeePhotos(who.viewer, trip)).isEqualTo(who == Who.OWNER || who == Who.OWNER_ADMIN);
        }
    }

    @ParameterizedTest
    @EnumSource(Who.class)
    void onlyAdminsFeatureEvenTheirOwnTrips(Who who) {
        assertThat(policy.canFeature(who.viewer)).isEqualTo(who == Who.ADMIN || who == Who.OWNER_ADMIN);
    }

    /** Lo que usan los asistentes: ni público, ni administrador, ni papelera. */
    @ParameterizedTest
    @EnumSource(Who.class)
    void requireOwnedOnlyGivesTheirOwnTripsOutOfTheTrash(Who who) {
        UUID id = UUID.randomUUID();
        if (who.viewer.userId() != null) {
            Jwt jwt = Jwt.withTokenValue("x").header("alg", "none").subject(who.viewer.userId().toString()).build();
            SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt,
                    AuthorityUtils.createAuthorityList(who.viewer.admin() ? "ROLE_ADMIN" : "ROLE_USER")));
        }
        boolean owner = who == Who.OWNER || who == Who.OWNER_ADMIN;
        for (Trip.Visibility visibility : Trip.Visibility.values()) {
            Trip trip = new Trip(OWNER, "viaje", "Viaje", Trip.Kind.JOURNEY, visibility);
            given(trips.findById(id)).willReturn(Optional.of(trip));
            if (owner) {
                assertThat(policy.requireOwned(id)).isSameAs(trip);
            } else {
                assertNotFound(id);
            }
            ReflectionTestUtils.setField(trip, "deletedAt", Instant.now());
            assertNotFound(id);
        }
        given(trips.findById(id)).willReturn(Optional.empty());
        assertNotFound(id);
    }

    private void assertNotFound(UUID id) {
        assertThatExceptionOfType(ResponseStatusException.class).isThrownBy(() -> policy.requireOwned(id))
                .satisfies(e -> assertThat(e.getStatusCode().value()).isEqualTo(404));
    }

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }
}
