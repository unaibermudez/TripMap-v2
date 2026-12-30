package com.unaibermudez.tripmap.platform;

import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Cuotas por cuenta con reserva atómica: un único {@code UPDATE ... WHERE
 * usado + n <= límite}, de modo que dos reservas simultáneas en el límite
 * no pasan las dos (la segunda espera el bloqueo de la fila y reevalúa).
 * Va siempre dentro de la transacción de quien reserva, para que un fallo
 * posterior la deshaga.
 */
@Service
public class QuotaService {

    public enum Resource {
        TRIPS("trips_used"),
        PHOTOS("photos_used"),
        BYTES("bytes_used");

        private final String column;

        Resource(String column) {
            this.column = column;
        }
    }

    private static final String ADMIN_AUTHORITY = "ROLE_ADMIN";

    private final JdbcClient jdbc;
    private final QuotaProperties properties;

    QuotaService(JdbcClient jdbc, QuotaProperties properties) {
        this.jdbc = jdbc;
        this.properties = properties;
    }

    /**
     * Reserva {@code amount} unidades para el usuario o lanza
     * {@link QuotaExceededException}. Un administrador (el de la petición en
     * curso) no tiene límite y no consume cuota.
     *
     * <p>Antes bloquea la cuenta, y si ya no existe responde 401. El orden es el de su borrado (la cuenta
     * y después lo que cuelga de ella): al revés, un alta y un borrado a la vez se interbloquean.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void reserve(UUID userId, Resource resource, long amount) {
        if (amount <= 0) {
            return;
        }
        if (jdbc.sql("SELECT id FROM app_user WHERE id = :id FOR KEY SHARE")
                .param("id", userId).query(UUID.class).optional().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "La cuenta ya no existe");
        }
        if (isAdmin()) {
            return;
        }
        long limit = limit(resource);
        jdbc.sql("INSERT INTO user_quota (user_id) VALUES (:id) ON CONFLICT DO NOTHING")
                .param("id", userId).update();
        int updated = jdbc.sql("UPDATE user_quota SET " + resource.column + " = " + resource.column
                        + " + :n WHERE user_id = :id AND " + resource.column + " + :n <= :limit")
                .param("n", amount).param("id", userId).param("limit", limit).update();
        if (updated == 0) {
            throw new QuotaExceededException(resource, limit);
        }
    }

    /** Devuelve lo reservado. Nunca baja de cero y no hace nada si el usuario no tiene fila. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void release(UUID userId, Resource resource, long amount) {
        if (amount <= 0) {
            return;
        }
        jdbc.sql("UPDATE user_quota SET " + resource.column + " = GREATEST(" + resource.column
                        + " - :n, 0) WHERE user_id = :id")
                .param("n", amount).param("id", userId).update();
    }

    private long limit(Resource resource) {
        return switch (resource) {
            case TRIPS -> properties.maxTrips();
            case PHOTOS -> properties.maxPhotos();
            case BYTES -> properties.maxBytes().toBytes();
        };
    }

    private static boolean isAdmin() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        return authentication != null && authentication.getAuthorities().stream()
                .anyMatch(authority -> ADMIN_AUTHORITY.equals(authority.getAuthority()));
    }
}
