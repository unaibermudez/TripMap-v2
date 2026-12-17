package com.unaibermudez.tripmap.platform;

import java.util.List;
import java.util.Set;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.Resource;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.PathResourceResolver;
import org.springframework.web.servlet.resource.ResourceResolverChain;

/**
 * Sirve la SPA: los ficheros estáticos que existan y, para el resto de rutas,
 * su {@code index.html} (el router del cliente decide qué pintar). Las rutas
 * del servidor no caen en el fallback: responden 404 como siempre.
 */
@Configuration
class SpaConfig implements WebMvcConfigurer {

    private static final Set<String> SERVER_PREFIXES = Set.of("api", "actuator", "swagger-ui", "v3", "oauth2", "media");

    private final SpaIndex spa;

    SpaConfig(SpaIndex spa) {
        this.spa = spa;
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/**")
                .addResourceLocations(spa.locations().toArray(Resource[]::new))
                .resourceChain(true)
                .addResolver(new SpaFallbackResolver());
    }


    static boolean isSpaRoute(String path) {
        String clean = path.startsWith("/") ? path.substring(1) : path;
        String first = clean.contains("/") ? clean.substring(0, clean.indexOf('/')) : clean;
        // La vuelta de Google (/login/oauth2/code/google) es del servidor aunque /login sea de la SPA.
        if (SERVER_PREFIXES.contains(first) || clean.startsWith("login/oauth2/")) {
            return false;
        }
        // Un asset que falta (`/assets/x.js`) tiene que dar 404, no HTML.
        String last = clean.substring(clean.lastIndexOf('/') + 1);
        return !last.contains(".");
    }

    static class SpaFallbackResolver extends PathResourceResolver {

        @Override
        protected Resource resolveResourceInternal(HttpServletRequest request, String requestPath,
                List<? extends Resource> locations, ResourceResolverChain chain) {
            Resource found = super.resolveResourceInternal(request, requestPath, locations, chain);
            if (found != null || !isSpaRoute(requestPath)) {
                return found;
            }
            return super.resolveResourceInternal(request, "index.html", locations, chain);
        }
    }
}
