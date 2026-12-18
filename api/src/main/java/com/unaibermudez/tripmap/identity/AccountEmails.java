package com.unaibermudez.tripmap.identity;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.unaibermudez.tripmap.jobs.JobHandler;
import com.unaibermudez.tripmap.jobs.JobQueue;
import java.net.URI;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.json.JsonMapper;

/**
 * Los correos de la cuenta, por la cola de trabajos. El trabajo solo lleva el
 * usuario y el propósito: el token se crea al enviarlo, para que nunca quede
 * en claro en la tabla {@code job} (que guarda los DEAD y entra en las copias).
 * Si el trabajo se repite tras un corte, sale otro correo con un token nuevo
 * que anula el anterior: el último correo es el que vale.
 */
@Component
class AccountEmails implements JobHandler {

    static final String JOB_TYPE = "identity.email";

    /**
     * Con {@code signInWithGoogle} es el aviso de que la cuenta entra con Google, sin token ni
     * propósito. Ausente (o null) es un correo con token: así se leen los trabajos ya encolados y los normales se
     * serializan igual que antes, para que la deduplicación de la cola siga valiendo.
     */
    record EmailJob(UUID userId, EmailTokens.Purpose purpose,
            @JsonInclude(JsonInclude.Include.NON_NULL) Boolean signInWithGoogle) {

        boolean isSignInWithGoogle() {
            return Boolean.TRUE.equals(signInWithGoogle);
        }
    }

    private record Email(String to, String token) {
    }

    private final JobQueue queue;
    private final EmailTokens tokens;
    private final AppUserRepository users;
    private final UserIdentityRepository identities;
    private final Mailer mailer;
    private final MailProperties properties;
    private final JsonMapper json;
    private final TransactionTemplate tx;

    AccountEmails(JobQueue queue, EmailTokens tokens, AppUserRepository users,
            UserIdentityRepository identities, Mailer mailer, MailProperties properties, JsonMapper json, PlatformTransactionManager transactionManager) {
        this.queue = queue;
        this.tokens = tokens;
        this.users = users;
        this.identities = identities;
        this.mailer = mailer;
        this.properties = properties;
        this.json = json;
        this.tx = new TransactionTemplate(transactionManager);
    }

    /** Encola, en la transacción en curso, un correo para el usuario. */
    void enqueue(UUID userId, EmailTokens.Purpose purpose) {
        queue.enqueueIfAbsent(JOB_TYPE, new EmailJob(userId, purpose, null));
    }

    /** Encola, en la transacción en curso, el aviso de que la cuenta entra con Google. */
    void enqueueSignInWithGoogle(UUID userId) {
        queue.enqueueIfAbsent(JOB_TYPE, new EmailJob(userId, null, Boolean.TRUE));
    }

    @Override
    public String type() {
        return JOB_TYPE;
    }

    @Override
    public void handle(String payload) {
        EmailJob job = json.readValue(payload, EmailJob.class);
        if (job.isSignInWithGoogle()) {
            handleSignInWithGoogle(job.userId());
            return;
        }
        Email email = tx.execute(status -> users.findById(job.userId())
                .filter(user -> stillNeeded(user, job.purpose()))
                .map(user -> new Email(user.getEmail(), tokens.issue(user.getId(), job.purpose())))
                .orElse(null));
        if (email == null) {
            return;
        }
        switch (job.purpose()) {
            case VERIFY_EMAIL -> mailer.send(email.to(), "Confirma tu email en TripMap",
                    link("/verificar-email", email.token()));
            case RESET_PASSWORD -> mailer.send(email.to(), "Restablece tu contraseña de TripMap",
                    link("/restablecer", email.token()));
        }
    }

    /** Sin token: la cuenta solo entra con Google, y a eso se limita el correo. */
    private void handleSignInWithGoogle(UUID userId) {
        String to = tx.execute(status -> users.findById(userId)
                .filter(user -> !user.isDisabled() && user.getPasswordHash() == null
                        && identities.existsByUserIdAndProvider(user.getId(), UserIdentity.Provider.GOOGLE))
                .map(AppUser::getEmail).orElse(null));
        if (to != null) {
            mailer.send(to, "Tu cuenta de TripMap entra con Google",
                    UriComponentsBuilder.fromUri(properties.webBaseUrl()).path("/login").build().encode().toUri());
        }
    }

    /** Entre que se encola y se envía, la cuenta puede haberse verificado, desactivado o quedado sin contraseña. */
    private static boolean stillNeeded(AppUser user, EmailTokens.Purpose purpose) {
        if (user.isDisabled()) {
            return false;
        }
        return switch (purpose) {
            case VERIFY_EMAIL -> user.getEmailVerifiedAt() == null;
            case RESET_PASSWORD -> user.getPasswordHash() != null;
        };
    }

    private URI link(String path, String token) {
        return UriComponentsBuilder.fromUri(properties.webBaseUrl()).path(path).queryParam("token", token).build()
                .encode().toUri();
    }
}
