package com.unaibermudez.tripmap.identity;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;
import org.springframework.security.web.authentication.AuthenticationSuccessHandler;

/**
 * El final del baile con Google. Con el usuario de Google decide la cuenta,
 * abre la sesión propia (la misma cookie de refresh que el login con
 * contraseña) y vuelve a la SPA, que pide el token de acceso con
 * {@code /auth/refresh}. Los tokens de Google se descartan aquí: ni se
 * guardan ni llegan al navegador. La sesión HTTP del baile se invalida
 * siempre, haya ido bien o mal.
 */
class GoogleLoginHandler implements AuthenticationSuccessHandler, AuthenticationFailureHandler {

    static final String CALLBACK = "/auth/callback";
    static final String LOGIN_ERROR = "/login?error=";

    private static final Logger log = LoggerFactory.getLogger(GoogleLoginHandler.class);

    private final GoogleAccountService accounts;
    private final SessionIssuer sessions;

    GoogleLoginHandler(GoogleAccountService accounts, SessionIssuer sessions) {
        this.accounts = accounts;
        this.sessions = sessions;
    }

    @Override
    public void onAuthenticationSuccess(HttpServletRequest request, HttpServletResponse response,
            Authentication authentication) throws IOException {
        invalidateSession(request);
        if (!(authentication.getPrincipal() instanceof OidcUser google)) {
            fail(response, GoogleAccountService.GoogleLoginException.OAUTH_FAILED);
            return;
        }
        AppUser user;
        try {
            user = accounts.resolve(google);
        } catch (GoogleAccountService.GoogleLoginException e) {
            fail(response, e.code());
            return;
        } catch (RuntimeException e) {
            // Por ejemplo, dos primeras entradas simultáneas con la misma cuenta: la segunda choca
            // con la restricción única y basta con volver a intentarlo. Sin la traza: el mensaje
            // de una excepción de JPA o JDBC puede llevar el email o el sub.
            log.warn("No se pudo resolver la cuenta de Google ({})", e.getClass().getSimpleName());
            fail(response, GoogleAccountService.GoogleLoginException.OAUTH_FAILED);
            return;
        }
        sessions.issue(user, response);
        response.sendRedirect(CALLBACK);
    }

    /** {@code state} que no coincide, el usuario cancela en Google, el token no valida... */
    @Override
    public void onAuthenticationFailure(HttpServletRequest request, HttpServletResponse response,
            AuthenticationException exception) throws IOException {
        invalidateSession(request);
        // Solo la clase: el mensaje puede llevar parte de la respuesta de Google.
        log.info("Acceso con Google fallido ({})", exception.getClass().getSimpleName());
        fail(response, GoogleAccountService.GoogleLoginException.OAUTH_FAILED);
    }

    private static void fail(HttpServletResponse response, String code) throws IOException {
        response.sendRedirect(LOGIN_ERROR + code);
    }

    private static void invalidateSession(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
    }
}
