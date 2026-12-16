package com.unaibermudez.tripmap.jobs;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest
@Import({ TestcontainersConfiguration.class, JobQueueTest.Handlers.class })
class JobQueueTest {

    static final ConcurrentLinkedQueue<String> HANDLED = new ConcurrentLinkedQueue<>();

    @TestConfiguration
    static class Handlers {

        @Bean
        JobHandler recordingHandler() {
            return new JobHandler() {
                @Override
                public String type() {
                    return "test.record";
                }

                @Override
                public void handle(String payload) {
                    HANDLED.add(payload);
                }
            };
        }

        @Bean
        JobHandler failingHandler() {
            return new JobHandler() {
                @Override
                public String type() {
                    return "test.fail";
                }

                @Override
                public void handle(String payload) {
                    throw new IllegalStateException("no sale");
                }
            };
        }
    }

    @Autowired
    private JobQueue queue;

    @Autowired
    private JobWorker worker;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private TransactionTemplate tx;

    @BeforeEach
    void emptyQueue() {
        jdbc.update("DELETE FROM job");
        HANDLED.clear();
    }

    @Test
    void runsAJobOnceAndRemovesIt() {
        queue.enqueue("test.record", List.of("a"));

        assertThat(worker.runNext()).isTrue();
        assertThat(worker.runNext()).isFalse();

        assertThat(HANDLED).containsExactly("[\"a\"]");
        assertThat(count()).isZero();
    }

    @Test
    void aRolledBackChangeLeavesNoJob() {
        tx.executeWithoutResult(status -> {
            queue.enqueue("test.record", List.of("a"));
            status.setRollbackOnly();
        });

        assertThat(count()).isZero();
    }

    @Test
    void aFailingJobIsRetriedLaterAndEndsDead() {
        queue.enqueue("test.fail", List.of());

        assertThat(worker.runNext()).isTrue();
        // El reintento espera: todavía no toca.
        assertThat(worker.runNext()).isFalse();
        assertThat(jdbc.queryForObject("SELECT status FROM job", String.class)).isEqualTo("PENDING");

        for (int attempt = 2; attempt <= JobWorker.MAX_ATTEMPTS; attempt++) {
            jdbc.update("UPDATE job SET run_after = now()");
            assertThat(worker.runNext()).isTrue();
        }

        assertThat(jdbc.queryForObject("SELECT status FROM job", String.class)).isEqualTo("DEAD");
        assertThat(jdbc.queryForObject("SELECT last_error FROM job", String.class)).contains("no sale");
        jdbc.update("UPDATE job SET run_after = now()");
        assertThat(worker.runNext()).isFalse();
    }

    @Test
    void reclaimsAJobWhoseProcessDied() {
        queue.enqueue("test.record", List.of("a"));
        jdbc.update("UPDATE job SET status = 'RUNNING', locked_at = now() - interval '10 minutes'");

        assertThat(worker.runNext()).isTrue();

        assertThat(HANDLED).hasSize(1);
    }

    @Test
    void workersInParallelNeverRunTheSameJobTwice() throws Exception {
        IntStream.range(0, 100).forEach(i -> queue.enqueue("test.record", i));

        try (var pool = Executors.newFixedThreadPool(8)) {
            List<Future<?>> workers = new ArrayList<>();
            for (int i = 0; i < 8; i++) {
                workers.add(pool.submit(() -> {
                    while (worker.runNext()) {
                        // Hasta vaciar la cola.
                    }
                }));
            }
            for (Future<?> running : workers) {
                running.get();
            }
        }

        assertThat(HANDLED).hasSize(100).doesNotHaveDuplicates();
        assertThat(count()).isZero();
    }

    private int count() {
        return jdbc.queryForObject("SELECT count(*) FROM job", Integer.class);
    }
}
