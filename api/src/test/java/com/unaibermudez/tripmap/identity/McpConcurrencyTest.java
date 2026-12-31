package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Canjear o renovar a la vez que se borra la cuenta o se revoca. Cada hilo, en su transacción. */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class McpConcurrencyTest {

    private static final int ROUNDS = 20;

    @Autowired
    private McpConnections connections;

    @Autowired
    private AccountService accounts;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private PlatformTransactionManager transactions;

    /** Gane quien gane, nadie se interbloquea y no queda nada de la cuenta. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void issuingWhileTheAccountIsDeletedNeverDeadlocks(boolean redeeming) throws Exception {
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            for (int round = 0; round < ROUNDS; round++) {
                UUID user = user();
                Supplier<Optional<McpConnections.Issued>> issue = issue(user, redeeming);
                CountDownLatch start = new CountDownLatch(1);
                Future<Optional<McpConnections.Issued>> issued = pool.submit(() -> {
                    start.await();
                    return issue.get();
                });
                Future<?> deleted = pool.submit(() -> {
                    start.await();
                    accounts.delete(user, email(user), null);
                    return null;
                });
                start.countDown();

                Optional<McpConnections.Issued> tokens = issued.get(30, TimeUnit.SECONDS);
                deleted.get(30, TimeUnit.SECONDS);
                tokens.ifPresent(t -> assertThat(connections.authenticate(t.accessToken())).isEmpty());
                assertThat(jdbc.queryForObject("SELECT count(*) FROM mcp_connection WHERE user_id = ?", Integer.class,
                        user)).isZero();
            }
        }
    }

    /** Lo mismo con el orden forzado: quien canjea o renueva espera a la cuenta y vuelve a comprobarlo todo. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void issuingWaitsForADeletionInProgress(boolean redeeming) throws Exception {
        assertIssuesNothingAfter(redeeming, user -> jdbc.update("DELETE FROM app_user WHERE id = ?", user));
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void issuingWaitsForARevocationInProgress(boolean redeeming) throws Exception {
        assertIssuesNothingAfter(redeeming, connections::revokeAll);
    }

    /** Dos canjes simultáneos del mismo código: gana uno, y el otro cuenta como repetirlo. */
    @Test
    void twoSimultaneousUsesOfACodeLeaveNoAccess() throws Exception {
        UUID user = user();
        String code = connections.createCode(McpConnectionsTest.approval(user));
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            List<Future<Optional<McpConnections.Issued>>> uses = List.of(
                    pool.submit(() -> {
                        start.await();
                        return McpConnectionsTest.redeem(connections, code);
                    }),
                    pool.submit(() -> {
                        start.await();
                        return McpConnectionsTest.redeem(connections, code);
                    }));
            start.countDown();
            int winners = 0;
            for (Future<Optional<McpConnections.Issued>> use : uses) {
                winners += use.get(30, TimeUnit.SECONDS).isPresent() ? 1 : 0;
            }
            assertThat(winners).isEqualTo(1);
        }
        assertThat(connections.list(user)).isEmpty();
    }

    private void assertIssuesNothingAfter(boolean redeeming, Consumer<UUID> change) throws Exception {
        UUID user = user();
        Supplier<Optional<McpConnections.Issued>> issue = issue(user, redeeming);
        try (ExecutorService pool = Executors.newSingleThreadExecutor()) {
            Future<Optional<McpConnections.Issued>> issued = new TransactionTemplate(transactions).execute(status -> {
                change.accept(user);
                Integer pid = jdbc.queryForObject("SELECT pg_backend_pid()", Integer.class);
                Future<Optional<McpConnections.Issued>> running = pool.submit(issue::get);
                waitUntilBlockedBy(pid);
                return running;
            });
            assertThat(issued.get(30, TimeUnit.SECONDS)).isEmpty();
        }
        assertThat(connections.list(user)).isEmpty();
    }

    /** Hasta que otra conexión de Postgres espere a la de esta transacción. */
    private void waitUntilBlockedBy(int pid) {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
        while (jdbc.queryForObject("SELECT count(*) FROM pg_stat_activity WHERE ? = ANY(pg_blocking_pids(pid))",
                Integer.class, pid) == 0) {
            assertThat(System.nanoTime()).as("nadie ha llegado a esperar").isLessThan(deadline);
        }
    }

    private Supplier<Optional<McpConnections.Issued>> issue(UUID user, boolean redeeming) {
        if (redeeming) {
            String code = connections.createCode(McpConnectionsTest.approval(user));
            return () -> McpConnectionsTest.redeem(connections, code);
        }
        String refresh = McpConnectionsTest.connect(connections, user).refreshToken();
        return () -> connections.rotate(refresh, McpConnectionsTest.CLIENT);
    }

    private static String email(UUID user) {
        return "mcp-" + user + "@example.com";
    }

    private UUID user() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", id, email(id));
        return id;
    }
}
