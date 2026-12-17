package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.trips.StopOrdering.Point;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;

class StopOrderingTest {

    /** Una cuadrícula de 0,1 grado por unidad: casi plana, así que los casos de papel valen. */
    private static Point p(int x, int y) {
        return new Point(y * 0.1, x * 0.1);
    }

    @Test
    void zeroOneAndTwoStopsComeBackAsTheyWere() {
        assertThat(StopOrdering.suggest(List.of()).order()).isEmpty();
        assertThat(StopOrdering.suggest(List.of(p(0, 0))).order()).containsExactly(0);
        assertThat(StopOrdering.suggest(List.of(p(5, 5), p(0, 0))).order()).containsExactly(0, 1);
    }

    @Test
    void anAlreadyShortestOrderIsReturnedUntouched() {
        List<Point> line = List.of(p(0, 0), p(1, 0), p(2, 0), p(3, 0));

        StopOrdering.Result result = StopOrdering.suggest(line);

        assertThat(result.order()).containsExactly(0, 1, 2, 3);
        assertThat(result.distanceM()).isEqualTo(new StopOrdering(line).length(List.of(0, 1, 2, 3)));
    }

    @Test
    void aShuffledLineIsPutInOrderKeepingTheFirstStopFixed() {
        List<Point> points = List.of(p(0, 0), p(3, 0), p(1, 0), p(4, 0), p(2, 0));

        assertThat(StopOrdering.suggest(points).order()).containsExactly(0, 2, 4, 1, 3);
    }

    @Test
    void twoOptFixesWhatNearestNeighbourGetsWrong() {
        List<Point> points = List.of(p(3, 9), p(8, 2), p(5, 9), p(7, 9), p(1, 9), p(0, 7));
        StopOrdering ordering = new StopOrdering(points);

        List<Integer> nearest = ordering.nearestNeighbour();
        List<Integer> improved = ordering.twoOpt(nearest);

        assertThat(nearest).containsExactly(0, 2, 3, 4, 5, 1);
        assertThat(ordering.length(improved)).isLessThan(ordering.length(nearest) * 0.9);
        assertThat(StopOrdering.suggest(points).distanceM()).isLessThanOrEqualTo(ordering.length(improved) + 1e-6);
    }

    @Test
    void neverReturnsAWorseOrderThanTheOriginal() {
        Random random = new Random(42);
        for (int round = 0; round < 200; round++) {
            List<Point> points = new ArrayList<>();
            int n = 3 + random.nextInt(12);
            for (int i = 0; i < n; i++) {
                points.add(new Point(random.nextDouble() * 4, random.nextDouble() * 4));
            }
            List<Integer> original = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                original.add(i);
            }

            StopOrdering.Result result = StopOrdering.suggest(points);

            assertThat(result.distanceM()).isLessThanOrEqualTo(new StopOrdering(points).length(original));
            assertThat(result.order().getFirst()).isZero();
            assertThat(result.order()).containsExactlyInAnyOrderElementsOf(original);
        }
    }

    @Test
    void tiesKeepTheOriginalOrder() {
        // Dos paradas a la misma distancia en cualquier orden: gana el orden original.
        List<Point> points = List.of(p(0, 0), p(1, 0), p(1, 0), p(1, 0));

        assertThat(StopOrdering.suggest(points).order()).containsExactly(0, 1, 2, 3);
    }

    @Test
    void fortyStopsFinishQuicklyAndDeterministically() {
        Random random = new Random(7);
        List<Point> points = new ArrayList<>();
        for (int i = 0; i < 40; i++) {
            points.add(new Point(random.nextDouble() * 10, random.nextDouble() * 10));
        }

        long start = System.nanoTime();
        StopOrdering.Result result = StopOrdering.suggest(points);
        long millis = (System.nanoTime() - start) / 1_000_000;

        assertThat(millis).isLessThan(1000);
        assertThat(result.order()).hasSize(40).doesNotHaveDuplicates();
        assertThat(StopOrdering.suggest(points)).isEqualTo(result);
    }
}
