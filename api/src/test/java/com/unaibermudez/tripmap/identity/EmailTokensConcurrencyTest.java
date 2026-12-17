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
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/** Dos usos simultáneos del mismo token de correo: solo uno lo gasta. Sin {@code @Transactional}, cada uno en la suya. */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class EmailTokensConcurrencyTest {

    private static final int ROUNDS = 20;

    @Autowired
    private EmailTokens tokens;

    @Autowired
    private JdbcTemplate jdbc;

    @ParameterizedTest
    @EnumSource(EmailTokens.Purpose.class)
    void twoSimultaneousUsesOfATokenHaveOneWinner(EmailTokens.Purpose purpose) throws Exception {
        UUID userId = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", userId,
                "carrera-" + userId + "@example.com");
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            for (int round = 0; round < ROUNDS; round++) {
                String token = tokens.issue(userId, purpose);
                CountDownLatch start = new CountDownLatch(1);
                List<Future<Optional<UUID>>> uses = List.of(
                        pool.submit(() -> {
                            start.await();
                            return tokens.consume(token, purpose);
                        }),
                        pool.submit(() -> {
                            start.await();
                            return tokens.consume(token, purpose);
                        }));
                start.countDown();

                List<Optional<UUID>> results = uses.stream().map(EmailTokensConcurrencyTest::get).toList();
                assertThat(results).filteredOn(Optional::isPresent).containsExactly(Optional.of(userId));
            }
        }
    }

    private static <T> T get(Future<T> future) {
        try {
            return future.get();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
