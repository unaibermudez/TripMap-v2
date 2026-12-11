package com.unaibermudez.tripmap.trips;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

class ItineraryValidationExceptionHandlerTest {

    @RestController
    static class Failing {
        @GetMapping("/boom")
        String boom() {
            throw new ItineraryValidationException(List.of(
                    new ItineraryViolation("/chapters/1/stops/0/dayEnd", "day-end-before-day-start", "mal"),
                    new ItineraryViolation("/chapters/0/color", "color-invalid", "peor")));
        }
    }

    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new Failing())
            .setControllerAdvice(new ItineraryValidationExceptionHandler())
            .build();

    @Test
    void answersWith422AndEveryViolation() throws Exception {
        mvc.perform(get("/boom"))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.type").value("urn:tripmap:problem:invalid-itinerary"))
                .andExpect(jsonPath("$.title").value("Itinerario no válido"))
                .andExpect(jsonPath("$.status").value(422))
                .andExpect(jsonPath("$.errors.length()").value(2))
                .andExpect(jsonPath("$.errors[0].pointer").value("/chapters/1/stops/0/dayEnd"))
                .andExpect(jsonPath("$.errors[0].code").value("day-end-before-day-start"))
                .andExpect(jsonPath("$.errors[1].message").value("peor"));
    }
}
