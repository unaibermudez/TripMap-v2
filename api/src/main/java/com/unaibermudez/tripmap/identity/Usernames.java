package com.unaibermudez.tripmap.identity;

import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * De quién es cada username. En {@code username_claim} están los que se usan y los que cada cuenta dejó
 * atrás; su clave primaria decide las carreras. Todo corre dentro de la transacción de quien llama, para
 * que el nombre y la cuenta se guarden juntos.
 */
@Service
@Transactional(propagation = Propagation.MANDATORY)
class Usernames {

    /** La longitud va delante: así la repetición nunca recorre un texto largo. */
    static final String PATTERN = "^(?=.{3,20}$)[a-z0-9]+(-[a-z0-9]+)*$";
    static final String PATTERN_MESSAGE = "El nombre de usuario tiene que tener entre 3 y 20 caracteres: minúsculas, "
            + "números y guiones, sin guion al principio, al final ni dos seguidos";

    /** Los nombres antiguos que conserva cada cuenta, sin contar el que usa. */
    static final int MAX_FORMER = 10;

    /** La marca, los que suenan a la propia web y las rutas de la SPA y de la API. */
    private static final Set<String> RESERVED = Set.of(
            "tripmap", "trip-map", "tripmap-app", "tripmap-oficial", "tripmap-official", "tripmap-soporte",
            "tripmap-support", "tripmap-admin",
            "admin", "admins", "administrador", "administradora", "administrator", "root", "system", "sistema",
            "moderador", "moderadora", "moderator", "staff", "equipo", "team", "oficial", "official", "soporte",
            "support", "ayuda", "help", "contacto", "contact", "info", "seguridad", "security", "legal", "abuse",
            "postmaster", "webmaster", "hostmaster", "noreply", "no-reply", "autor", "author", "anonimo", "anonymous",
            "null", "undefined",
            // Rutas de la web (web/src/main.tsx).
            "login", "recuperar-contrasena", "restablecer", "verificar-email", "registro", "privacidad", "condiciones",
            "creditos", "auth", "callback", "mis-viajes", "mi-cuenta", "editar", "ver", "inicio", "explorar", "catalogo",
            "mapa", "perfil", "assets",
            // Rutas de la API y de la infraestructura.
            "api", "public", "shared", "catalog", "trips", "users", "user", "usuario", "usuarios", "geocode", "media",
            "photos", "export", "profile", "register", "logout", "refresh", "providers", "password-reset",
            "verify-email", "oauth", "oauth2", "actuator", "health", "swagger-ui", "api-docs", "error", "www");

    private final JdbcTemplate jdbc;

    Usernames(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Sin espacios alrededor y en minúsculas, como el email: {@code Unai} y {@code unai} son el mismo. */
    static String normalize(String username) {
        return username == null ? null : username.strip().toLowerCase(Locale.ROOT);
    }

    /**
     * Da el username a la cuenta. En una sola sentencia: de dos peticiones simultáneas la segunda espera a
     * la primera y encuentra su fila. Con la cuenta ya bloqueada por quien llama, para que el tope cuente bien.
     */
    void claim(UUID userId, String username) {
        // Lo que ya es suyo puede volver a usarlo aunque después haya entrado en la lista.
        boolean own = Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM username_claim WHERE username = ? AND user_id = ? AND used)",
                Boolean.class, username, userId));
        if (!own && RESERVED.contains(username)) {
            throw UsernameUnavailableException.reserved();
        }
        int claimed = jdbc.update("""
                INSERT INTO username_claim (username, user_id, used) VALUES (?, ?, true)
                ON CONFLICT (username) DO UPDATE SET used = true
                WHERE username_claim.user_id = excluded.user_id""", username, userId);
        if (claimed == 0) {
            throw UsernameUnavailableException.taken();
        }
        Integer names = jdbc.queryForObject("SELECT count(*) FROM username_claim WHERE user_id = ? AND used",
                Integer.class, userId);
        if (names > MAX_FORMER + 1) {
            throw UsernameUnavailableException.limitReached(MAX_FORMER);
        }
    }

    /** Aparta el username para la cuenta sin dárselo. Falla igual que {@link #claim} en una cuenta nueva. */
    void hold(UUID userId, String username) {
        if (RESERVED.contains(username)) {
            throw UsernameUnavailableException.reserved();
        }
        int held = jdbc.update("""
                INSERT INTO username_claim (username, user_id, used) VALUES (?, ?, false)
                ON CONFLICT (username) DO NOTHING""", username, userId);
        if (held == 0) {
            throw UsernameUnavailableException.taken();
        }
    }

    /** Libera los que ha usado la cuenta, que ya no puede tener ninguno puesto. */
    void releaseAll(UUID userId) {
        jdbc.update("DELETE FROM username_claim WHERE user_id = ? AND used", userId);
    }

    /** Los que la cuenta usó antes, del más antiguo al más reciente. */
    List<String> former(UUID userId) {
        return jdbc.queryForList("""
                SELECT c.username FROM username_claim c JOIN app_user u ON u.id = c.user_id
                WHERE c.user_id = ? AND c.used AND c.username IS DISTINCT FROM u.username
                ORDER BY c.created_at, c.username""", String.class, userId);
    }
}
