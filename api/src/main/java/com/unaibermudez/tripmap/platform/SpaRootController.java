package com.unaibermudez.tripmap.platform;

import java.nio.charset.StandardCharsets;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/** La raíz no es un fichero para el handler de recursos: se sirve el index a mano. */
@Controller
class SpaRootController {

    private final SpaIndex spa;

    SpaRootController(SpaIndex spa) {
        this.spa = spa;
    }

    @GetMapping(value = "/", produces = "text/html;charset=UTF-8")
    ResponseEntity<String> root() {
        return spa.html()
                .map(html -> ResponseEntity.ok()
                        .contentType(new MediaType("text", "html", StandardCharsets.UTF_8)).body(html))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}
