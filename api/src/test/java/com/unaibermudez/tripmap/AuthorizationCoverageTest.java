package com.unaibermudez.tripmap;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import tools.jackson.databind.json.JsonMapper;

/**
 * Todos los endpoints registrados tienen su caso de autorización. La tabla de
 * {@link #rules()} dice, para cada endpoint, qué código recibe cada tipo de
 * llamante (anónimo, dueño del viaje, otro usuario y administrador) sobre un
 * viaje privado y sobre uno público. El primer test falla si aparece un
 * endpoint sin entrada o queda una entrada sin endpoint; el segundo hace las
 * peticiones de verdad.
 *
 * <p>Cada petición que cambia algo va contra un viaje recién creado y con un
 * cuerpo válido, para que el código medido sea el de la autorización y no uno
 * de validación o de versión.
 *
 * <p>Fuera de la tabla quedan las rutas de infraestructura de
 * {@link #INFRASTRUCTURE} y las que no pasan por
 * {@code RequestMappingHandlerMapping}: actuator, el fallback de la SPA y el
 * baile con Google ({@code /oauth2/**}, que gestiona la cadena de seguridad y
 * prueba {@code GoogleLoginTest}).
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class AuthorizationCoverageTest {

    /** Springdoc y la página de error de Spring Boot. */
    private static final Set<String> INFRASTRUCTURE = Set.of(
            "* /error",
            "GET /v3/api-docs",
            "GET /v3/api-docs.yaml",
            "GET /v3/api-docs/swagger-config",
            "GET /swagger-ui");

    private static final MediaType MERGE_PATCH = MediaType.parseMediaType("application/merge-patch+json");
    private static final String PASSWORD = "una contraseña larga";
    private static final String REFRESH_COOKIE = "tripmap_refresh";

    enum Caller { ANONYMOUS, OWNER, OTHER, ADMIN }

    enum Visibility { PRIVATE, PUBLIC }

    /** El código que espera cada llamante. */
    record Expect(int anonymous, int owner, int other, int admin) {

        static Expect everyone(int status) {
            return new Expect(status, status, status, status);
        }

        int of(Caller caller) {
            return switch (caller) {
                case ANONYMOUS -> anonymous;
                case OWNER -> owner;
                case OTHER -> other;
                case ADMIN -> admin;
            };
        }
    }

    /** El viaje del dueño contra el que va la petición. */
    record Target(String id, String slug) {
    }

    /**
     * Un endpoint ({@code "MÉTODO /patrón"}) con lo que espera cada llamante.
     * Si no depende de un viaje, {@code onPublic} es nulo y se prueba una vez.
     */
    record Rule(String endpoint, Expect onPrivate, Expect onPublic,
            Function<Target, AbstractMockHttpServletRequestBuilder<?>> request) {

        boolean perTrip() {
            return onPublic != null;
        }
    }

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    private RequestMappingHandlerMapping mappings;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private JsonMapper json;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private String other;
    private String admin;
    private String passwordUser;

    @BeforeEach
    void createUsers() {
        other = token(user("USER"), "USER");
        admin = token(user("ADMIN"), "ADMIN");
        passwordUser = "cov-" + UUID.randomUUID() + "@example.com";
        assertThat(mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(passwordUser, PASSWORD))).hasStatus(HttpStatus.ACCEPTED);
    }

    private List<Rule> rules() {
        Expect protectedEndpoint = new Expect(401, 200, 200, 200);
        // Leer un viaje: el otro usuario no sabe que existe uno privado y lee uno público.
        Expect readPrivate = new Expect(401, 200, 404, 200);
        Expect readPublic = new Expect(401, 200, 200, 200);
        // Editarlo: 404 si ni lo puede leer, 403 si lo lee pero no es suyo.
        Expect editPrivate = new Expect(401, 200, 404, 200);
        Expect editPublic = new Expect(401, 200, 403, 200);

        return List.of(
                // Públicos: sin token y con cualquier token.
                new Rule("GET /", Expect.everyone(200), null, t -> mvc.get().uri("/")),
                new Rule("GET /t/{slug}", Expect.everyone(404), Expect.everyone(200),
                        t -> mvc.get().uri("/t/{slug}", t.slug())),
                new Rule("GET /api/v1/public/trips/{slug}", Expect.everyone(404), Expect.everyone(200),
                        t -> mvc.get().uri("/api/v1/public/trips/{slug}", t.slug())),
                new Rule("GET /api/v1/public/trips/{slug}/geometry", Expect.everyone(404), Expect.everyone(200),
                        t -> mvc.get().uri("/api/v1/public/trips/{slug}/geometry", t.slug())),
                // Un enlace compartido que no existe es un 404 para todos: aquí solo se prueba que es público.
                // Que el enlace correcto abre, y el resto de casos, los cubre ShareLinkApiTest.
                new Rule("GET /s/{token}", Expect.everyone(404), null,
                        t -> mvc.get().uri("/s/{token}", "a".repeat(43))),
                new Rule("GET /api/v1/public/shared/{token}", Expect.everyone(404), null,
                        t -> mvc.get().uri("/api/v1/public/shared/{token}", "a".repeat(43))),
                new Rule("GET /api/v1/public/shared/{token}/geometry", Expect.everyone(404), null,
                        t -> mvc.get().uri("/api/v1/public/shared/{token}/geometry", "a".repeat(43))),
                // Las fotos no miran el token, sino la cookie de la sesión o el permiso del enlace: la matriz
                // está en MediaAccessTest. Aquí, que un id desconocido es un 404 para todos.
                new Rule("GET /media/{id}/{variant}", Expect.everyone(404), null,
                        t -> mvc.get().uri("/media/{id}/large", UUID.randomUUID())),
                new Rule("GET /api/v1/public/catalog", Expect.everyone(200), null,
                        t -> mvc.get().uri("/api/v1/public/catalog")),
                new Rule("GET /api/v1/public/trips", Expect.everyone(200), null,
                        t -> mvc.get().uri("/api/v1/public/trips")),
                new Rule("GET /api/v1/public/users/{username}", Expect.everyone(200), null,
                        t -> mvc.get().uri("/api/v1/public/users/{username}", "tripmap")),
                new Rule("GET /api/v1/auth/providers", Expect.everyone(200), null,
                        t -> mvc.get().uri("/api/v1/auth/providers")),
                new Rule("POST /api/v1/auth/register", Expect.everyone(202), null,
                        t -> mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                                .content(RegisterBody.of("cov-" + UUID.randomUUID() + "@example.com", PASSWORD))),
                new Rule("POST /api/v1/auth/login", Expect.everyone(200), null,
                        t -> mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                                .content(credentials(passwordUser))),
                new Rule("POST /api/v1/auth/refresh", Expect.everyone(200), null,
                        t -> mvc.post().uri("/api/v1/auth/refresh").header("X-Requested-With", "tripmap")
                                .cookie(new Cookie(REFRESH_COOKIE, loginCookie()))),
                new Rule("POST /api/v1/auth/logout", Expect.everyone(204), null,
                        t -> mvc.post().uri("/api/v1/auth/logout").header("X-Requested-With", "tripmap")
                                .cookie(new Cookie(REFRESH_COOKIE, loginCookie()))),
                // Los correos de la cuenta no piden token: el token del correo es la llave. Con uno que no existe
                // es un 400 para todos; el resto de casos los cubre AccountEmailApiTest.
                new Rule("POST /api/v1/auth/verify-email", Expect.everyone(400), null,
                        t -> mvc.post().uri("/api/v1/auth/verify-email").contentType(MediaType.APPLICATION_JSON)
                                .content("{\"token\":\"" + "a".repeat(43) + "\"}")),
                new Rule("POST /api/v1/auth/password-reset", Expect.everyone(202), null,
                        t -> mvc.post().uri("/api/v1/auth/password-reset").contentType(MediaType.APPLICATION_JSON)
                                .content("{\"email\":\"" + passwordUser + "\"}")),
                new Rule("POST /api/v1/auth/password-reset/confirm", Expect.everyone(400), null,
                        t -> mvc.post().uri("/api/v1/auth/password-reset/confirm")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"token\":\"" + "a".repeat(43) + "\",\"password\":\"" + PASSWORD + "\"}")),

                // La cuenta y «Mis viajes»: solo con token.
                new Rule("GET /api/v1/me", protectedEndpoint, null, t -> mvc.get().uri("/api/v1/me")),
                // Cada llamante cambia solo su propia cuenta: la ruta no lleva id.
                new Rule("PUT /api/v1/me/profile", protectedEndpoint, null,
                        t -> mvc.put().uri("/api/v1/me/profile").contentType(MediaType.APPLICATION_JSON)
                                .content("{\"username\":\"" + RegisterBody.randomUsername()
                                        + "\",\"displayName\":\"Ana\"}")),
                new Rule("POST /api/v1/me/verify-email", new Expect(401, 202, 202, 202), null,
                        t -> mvc.post().uri("/api/v1/me/verify-email")),
                // Administración: solo el rol ADMIN. El dueño de la prueba es un usuario normal, y con un id
                // que no existe el administrador llega al 404 sin tocar a nadie.
                new Rule("GET /api/v1/admin/users", new Expect(401, 403, 403, 200), null,
                        t -> mvc.get().uri("/api/v1/admin/users")),
                new Rule("GET /api/v1/admin/trips", new Expect(401, 403, 403, 200), null,
                        t -> mvc.get().uri("/api/v1/admin/trips")),
                new Rule("POST /api/v1/admin/users/{id}/disable", new Expect(401, 403, 403, 404), null,
                        t -> mvc.post().uri("/api/v1/admin/users/{id}/disable", UUID.randomUUID())),
                new Rule("POST /api/v1/admin/users/{id}/enable", new Expect(401, 403, 403, 404), null,
                        t -> mvc.post().uri("/api/v1/admin/users/{id}/enable", UUID.randomUUID())),
                new Rule("POST /api/v1/admin/trips/{id}/unpublish", new Expect(401, 403, 403, 404), null,
                        t -> mvc.post().uri("/api/v1/admin/trips/{id}/unpublish", UUID.randomUUID())),
                new Rule("POST /api/v1/admin/trips/{id}/allow-publishing", new Expect(401, 403, 403, 404), null,
                        t -> mvc.post().uri("/api/v1/admin/trips/{id}/allow-publishing", UUID.randomUUID())),
                new Rule("GET /api/v1/me/highlights", protectedEndpoint, null,
                        t -> mvc.get().uri("/api/v1/me/highlights")),
                new Rule("PUT /api/v1/me/highlights", protectedEndpoint, null,
                        t -> mvc.put().uri("/api/v1/me/highlights").contentType(MediaType.APPLICATION_JSON)
                                .content("{\"tripIds\":[]}")),
                new Rule("GET /api/v1/me/connections", protectedEndpoint, null,
                        t -> mvc.get().uri("/api/v1/me/connections")),
                // Con una conexión que no existe; con la de otra persona, lo prueba McpConnectionsTest.
                new Rule("DELETE /api/v1/me/connections/{id}", new Expect(401, 404, 404, 404), null,
                        t -> mvc.delete().uri("/api/v1/me/connections/{id}", UUID.randomUUID())),
                // Los tokens de MCP: la llave es el código o el token del cuerpo. Con un token de sesión en la
                // cabecera, que ahí no vale, 401 antes de mirar nada; un asistente no la manda.
                new Rule("POST /oauth/token", new Expect(400, 401, 401, 401), null,
                        t -> mvc.post().uri("/oauth/token").contentType(MediaType.APPLICATION_FORM_URLENCODED)),
                new Rule("POST /oauth/revoke", new Expect(200, 401, 401, 401), null,
                        t -> mvc.post().uri("/oauth/revoke").contentType(MediaType.APPLICATION_FORM_URLENCODED)
                                .param("token", "a".repeat(43))),
                // El servidor MCP: un token de sesión no vale; los de asistente, en McpProtocolTest y ReadToolsTest.
                new Rule("POST /mcp", new Expect(401, 401, 401, 401), null,
                        t -> mvc.post().uri("/mcp").contentType(MediaType.APPLICATION_JSON).content("{}")),
                // Públicas para un asistente; la cabecera con un token de sesión, otra vez 401.
                new Rule("GET /oauth/authorize", new Expect(400, 401, 401, 401), null,
                        t -> mvc.get().uri("/oauth/authorize")),
                new Rule("GET /.well-known/oauth-authorization-server", new Expect(200, 401, 401, 401), null,
                        t -> mvc.get().uri("/.well-known/oauth-authorization-server")),
                // Con una solicitud que no existe; las de otra cuenta y las sesiones, en McpAuthorizeTest.
                new Rule("GET /api/v1/auth/connection-requests/{id}", new Expect(401, 404, 404, 404), null,
                        t -> mvc.get().uri("/api/v1/auth/connection-requests/{id}", UUID.randomUUID())),
                // 403: sin la cookie de una sesión de la misma cuenta.
                new Rule("POST /api/v1/auth/connection-requests/{id}/approve", new Expect(401, 403, 403, 403), null,
                        t -> mvc.post().uri("/api/v1/auth/connection-requests/{id}/approve", UUID.randomUUID())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"publish\":true,\"delete\":true}")),
                new Rule("POST /api/v1/auth/connection-requests/{id}/cancel", new Expect(401, 404, 404, 404), null,
                        t -> mvc.post().uri("/api/v1/auth/connection-requests/{id}/cancel", UUID.randomUUID())),
                new Rule("GET /api/v1/me/export", protectedEndpoint, null, t -> mvc.get().uri("/api/v1/me/export")),
                // Con un email que no es el suyo: aquí solo se prueba que pide token y que no borra a nadie.
                // Que borra de verdad, y qué se lleva, lo prueba AccountDeletionTest.
                new Rule("DELETE /api/v1/me", new Expect(401, 403, 403, 403), null,
                        t -> mvc.delete().uri("/api/v1/me").contentType(MediaType.APPLICATION_JSON)
                                .content("{\"email\":\"no-es-este@example.com\"}")),
                new Rule("GET /api/v1/trips", protectedEndpoint, null, t -> mvc.get().uri("/api/v1/trips")),
                new Rule("GET /api/v1/geocode", new Expect(401, 503, 503, 503), null, // 503: base-url de test sin servidor,
                        t -> mvc.get().uri("/api/v1/geocode?q=reikiavik")),
                new Rule("POST /api/v1/trips", new Expect(401, 201, 201, 201), null,
                        t -> mvc.post().uri("/api/v1/trips").contentType(MediaType.APPLICATION_JSON)
                                .content(tripBody("PRIVATE"))),

                // Un viaje concreto: TripAccessPolicy.
                new Rule("GET /api/v1/trips/{id}", readPrivate, readPublic,
                        t -> mvc.get().uri("/api/v1/trips/{id}", t.id())),
                new Rule("PATCH /api/v1/trips/{id}", editPrivate, editPublic,
                        t -> mvc.patch().uri("/api/v1/trips/{id}", t.id()).header(HttpHeaders.IF_MATCH, "\"0\"")
                                .contentType(MERGE_PATCH).content("{\"title\":\"Cambiado\"}")),
                // Duplicar pide poder leer el viaje, no editarlo. Qué se copia lo cubre DuplicateTripApiTest.
                new Rule("POST /api/v1/trips/{id}/duplicate", new Expect(401, 201, 404, 201),
                        new Expect(401, 201, 201, 201),
                        t -> mvc.post().uri("/api/v1/trips/{id}/duplicate", t.id())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"title\":\"Copia\",\"startDate\":\"2027-06-12\"}")),
                new Rule("DELETE /api/v1/trips/{id}", new Expect(401, 204, 404, 204), new Expect(401, 204, 403, 204),
                        t -> mvc.delete().uri("/api/v1/trips/{id}", t.id())),
                // La papelera de cada cual. Con un viaje que no está en la suya, 404 para todos; con uno que sí,
                // y qué recibe el administrador, lo prueba TripTrashTest.
                new Rule("GET /api/v1/trips/trash", protectedEndpoint, null,
                        t -> mvc.get().uri("/api/v1/trips/trash")),
                new Rule("POST /api/v1/trips/trash/{id}/restore", new Expect(401, 404, 404, 404),
                        new Expect(401, 404, 404, 404),
                        t -> mvc.post().uri("/api/v1/trips/trash/{id}/restore", t.id())),
                new Rule("DELETE /api/v1/trips/trash/{id}", new Expect(401, 404, 404, 404),
                        new Expect(401, 404, 404, 404),
                        t -> mvc.delete().uri("/api/v1/trips/trash/{id}", t.id())),
                // Los enlaces de un viaje los gestiona solo quien puede editarlo.
                new Rule("GET /api/v1/trips/{id}/share-links", editPrivate, editPublic,
                        t -> mvc.get().uri("/api/v1/trips/{id}/share-links", t.id())),
                new Rule("POST /api/v1/trips/{id}/share-links", new Expect(401, 201, 404, 201),
                        new Expect(401, 201, 403, 201),
                        t -> mvc.post().uri("/api/v1/trips/{id}/share-links", t.id())
                                .contentType(MediaType.APPLICATION_JSON).content("{\"expiry\":\"DAYS_7\"}")),
                // Con un enlace que no es del viaje, el 404 sale después de la autorización.
                new Rule("DELETE /api/v1/trips/{id}/share-links/{linkId}", new Expect(401, 404, 404, 404),
                        new Expect(401, 404, 403, 404),
                        t -> mvc.delete().uri("/api/v1/trips/{id}/share-links/{linkId}", t.id(), UUID.randomUUID())),
                new Rule("POST /api/v1/trips/{id}/photos", new Expect(401, 201, 404, 201), new Expect(401, 201, 403, 201),
                        t -> mvc.post().uri("/api/v1/trips/{id}/photos", t.id()).multipart()
                                .file(new org.springframework.mock.web.MockMultipartFile("file", "f.png",
                                        "image/png", tinyPng()))),
                // Las propuestas de parada, de quien edita. Sin lote pedido, el GET es 404 hasta para el dueño.
                new Rule("POST /api/v1/trips/{id}/stop-proposals", new Expect(401, 202, 404, 202),
                        new Expect(401, 202, 403, 202),
                        t -> mvc.post().uri("/api/v1/trips/{id}/stop-proposals", t.id())),
                new Rule("GET /api/v1/trips/{id}/stop-proposals", new Expect(401, 404, 404, 404),
                        new Expect(401, 404, 403, 404),
                        t -> mvc.get().uri("/api/v1/trips/{id}/stop-proposals", t.id())),
                // Decidir una propuesta: tras autorizar, una que no es del viaje es 404 (antes que el If-Match).
                new Rule("POST /api/v1/trips/{id}/stop-proposals/{proposalId}/accept",
                        new Expect(401, 404, 404, 404), new Expect(401, 404, 403, 404),
                        t -> mvc.post().uri("/api/v1/trips/{id}/stop-proposals/{p}/accept", t.id(), UUID.randomUUID())
                                .header(HttpHeaders.IF_MATCH, "\"0\"")),
                new Rule("POST /api/v1/trips/{id}/stop-proposals/{proposalId}/discard",
                        new Expect(401, 404, 404, 404), new Expect(401, 404, 403, 404),
                        t -> mvc.post().uri("/api/v1/trips/{id}/stop-proposals/{p}/discard", t.id(),
                                UUID.randomUUID())),
                // La copia previa, de quien edita. Restaurar sin haber ninguna es 404 hasta para el dueño.
                new Rule("GET /api/v1/trips/{id}/backup", editPrivate, editPublic,
                        t -> mvc.get().uri("/api/v1/trips/{id}/backup", t.id())),
                new Rule("POST /api/v1/trips/{id}/backup/restore", new Expect(401, 404, 404, 404),
                        new Expect(401, 404, 403, 404),
                        t -> mvc.post().uri("/api/v1/trips/{id}/backup/restore", t.id())
                                .header(HttpHeaders.IF_MATCH, "\"0\"")),
                new Rule("GET /api/v1/trips/{id}/geometry", readPrivate, readPublic,
                        t -> mvc.get().uri("/api/v1/trips/{id}/geometry", t.id())),
                new Rule("GET /api/v1/trips/{id}/suggested-order", readPrivate, readPublic,
                        t -> mvc.get().uri("/api/v1/trips/{id}/suggested-order", t.id())),
                new Rule("GET /api/v1/trips/{id}/itinerary", readPrivate, readPublic,
                        t -> mvc.get().uri("/api/v1/trips/{id}/itinerary", t.id())),
                new Rule("PUT /api/v1/trips/{id}/itinerary", editPrivate, editPublic,
                        t -> mvc.put().uri("/api/v1/trips/{id}/itinerary", t.id())
                                .header(HttpHeaders.IF_MATCH, "\"0\"").contentType(MediaType.APPLICATION_JSON)
                                .content(itinerary())));
    }

    @Test
    void everyRegisteredEndpointHasARuleAndEveryRuleAnEndpoint() {
        Set<String> registered = registeredEndpoints();
        Set<String> inTable = rules().stream().map(Rule::endpoint).collect(Collectors.toCollection(TreeSet::new));

        Set<String> withoutRule = new TreeSet<>(registered);
        withoutRule.removeAll(inTable);
        withoutRule.removeAll(INFRASTRUCTURE);
        Set<String> withoutEndpoint = new TreeSet<>(inTable);
        withoutEndpoint.removeAll(registered);

        assertThat(withoutRule).as("Endpoints sin caso de autorización en AuthorizationCoverageTest.rules()")
                .isEmpty();
        assertThat(withoutEndpoint).as("Casos de AuthorizationCoverageTest.rules() cuyo endpoint ya no existe")
                .isEmpty();
        assertThat(registered).as("Rutas de INFRASTRUCTURE que ya no existen").containsAll(INFRASTRUCTURE);
        assertThat(rules()).extracting(Rule::endpoint).doesNotHaveDuplicates();
    }

    @Test
    void everyEndpointAnswersEachCallerAsTheTableSays() throws Exception {
        List<String> failures = new ArrayList<>();
        for (Rule rule : rules()) {
            for (Visibility visibility : Visibility.values()) {
                if (!rule.perTrip() && visibility == Visibility.PUBLIC) {
                    continue;
                }
                Expect expect = visibility == Visibility.PUBLIC ? rule.onPublic() : rule.onPrivate();
                for (Caller caller : Caller.values()) {
                    // Un dueño y un viaje nuevos en cada petición: ninguna depende de lo que hizo otra.
                    UUID ownerId = user("USER");
                    String owner = token(ownerId, "USER");
                    Target target = rule.perTrip() ? createTrip(owner, visibility) : null;
                    AbstractMockHttpServletRequestBuilder<?> request = rule.request().apply(target);
                    String token = switch (caller) {
                        case ANONYMOUS -> null;
                        case OWNER -> owner;
                        case OTHER -> other;
                        case ADMIN -> admin;
                    };
                    if (token != null) {
                        request.header(HttpHeaders.AUTHORIZATION, "Bearer " + token);
                    }
                    // El multipart tiene su propio constructor, sin un tipo común que sepa lanzar la petición.
                    int status = (request instanceof MockMvcTester.MockMultipartMvcRequestBuilder multipart
                            ? multipart.exchange() : ((MockMvcTester.MockMvcRequestBuilder) request).exchange())
                                    .getResponse().getStatus();
                    if (status != expect.of(caller)) {
                        failures.add(rule.endpoint() + (rule.perTrip() ? " (viaje " + visibility + ")" : "")
                                + " como " + caller + ": se esperaba " + expect.of(caller) + " y fue " + status);
                    }
                }
            }
        }
        assertThat(failures).as("Respuestas que no coinciden con la tabla").isEmpty();
    }

    private Set<String> registeredEndpoints() {
        Set<String> endpoints = new TreeSet<>();
        for (Map.Entry<RequestMappingInfo, HandlerMethod> entry : mappings.getHandlerMethods().entrySet()) {
            RequestMappingInfo info = entry.getKey();
            Set<String> methods = info.getMethodsCondition().getMethods().stream().map(Enum::name)
                    .collect(Collectors.toSet());
            if (methods.isEmpty()) {
                methods = Set.of("*");
            }
            for (String pattern : info.getPatternValues()) {
                for (String method : methods) {
                    endpoints.add(method + " " + pattern);
                }
            }
        }
        return endpoints;
    }

    private Target createTrip(String owner, Visibility visibility) throws Exception {
        MvcTestResult created = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)
                .contentType(MediaType.APPLICATION_JSON).content(tripBody(visibility.name())).exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        String body = created.getResponse().getContentAsString();
        return new Target(JsonPath.read(body, "$.id"), JsonPath.read(body, "$.slug"));
    }

    /** Abre una sesión con contraseña y devuelve su cookie de refresh, que se rota en cada uso. */
    private String loginCookie() {
        MvcTestResult login = mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(credentials(passwordUser)).exchange();
        assertThat(login).hasStatus(HttpStatus.OK);
        Cookie cookie = login.getResponse().getCookie(REFRESH_COOKIE);
        assertThat(cookie).isNotNull();
        return cookie.getValue();
    }

    private static String credentials(String email) {
        return "{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}";
    }

    private static String tripBody(String visibility) {
        return "{\"title\":\"Viaje\",\"visibility\":\"" + visibility + "\"}";
    }

    /** Un capítulo con dos paradas, con ids nuevos para no chocar con los de otro viaje. */
    private static byte[] tinyPng() {
        try (var out = new java.io.ByteArrayOutputStream()) {
            javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(4, 4,
                    java.awt.image.BufferedImage.TYPE_INT_RGB), "png", out);
            return out.toByteArray();
        } catch (java.io.IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
    }

    private String itinerary() {
        Map<String, Object> chapter = new LinkedHashMap<>();
        chapter.put("id", null);
        chapter.put("title", "Costa");
        chapter.put("color", "#c2410c");
        chapter.put("stops", List.of(stop("reikiavik", -21.94, 64.14, null), stop("vik", -19.01, 63.42, "car")));
        return json.writeValueAsString(Map.of("chapters", List.of(chapter)));
    }

    private static Map<String, Object> stop(String slug, double lng, double lat, String arrivalMode) {
        Map<String, Object> stop = new LinkedHashMap<>();
        stop.put("id", UUID.randomUUID().toString());
        stop.put("slug", slug);
        stop.put("name", slug);
        stop.put("title", slug);
        stop.put("country", "IS");
        stop.put("coords", List.of(lng, lat));
        stop.put("dayStart", 1);
        stop.put("body", "");
        stop.put("arrivalMode", arrivalMode);
        stop.put("arrivalVia", List.of());
        stop.put("photos", List.of());
        return stop;
    }

    private UUID user(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, ?)", id, "u-" + id + "@example.com", role);
        return id;
    }

    private String token(UUID userId, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(userId.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of(role)).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }
}
