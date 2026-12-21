package com.unaibermudez.tripmap.identity;

import java.net.URI;

/**
 * Un correo transaccional: asunto, HTML mínimo (marca en serif, un botón y el enlace en claro debajo)
 * y la alternativa en texto plano. Sin imágenes ni seguimiento. Los textos son los de la maqueta de 4.2.
 * El enlace lleva el token: ninguno de los cuerpos se escribe nunca en el log.
 */
record MailMessage(String subject, String html, String text, URI link) {

    /** Nunca el cuerpo ni el enlace: llevan el token y un log o un mensaje de error los copiaría. */
    @Override
    public String toString() {
        return "MailMessage[subject=" + subject + "]";
    }

    static MailMessage verifyEmail(URI link) {
        return new MailMessage("Confirma tu correo en TripMap",
                html("Para confirmar tu dirección de correo en TripMap, abre el enlace en el navegador donde entraste en tu cuenta.",
                        "Confirmar mi correo",
                        "El enlace caduca en 48 horas y solo sirve una vez. Si no creaste una cuenta en TripMap, ignora este correo.",
                        link),
                "Confirma tu correo en TripMap\n\n"
                        + "Abre este enlace en el navegador donde entraste en tu cuenta:\n" + link + "\n\n"
                        + "Caduca en 48 horas. Si no creaste una cuenta, ignora este correo.\n",
                link);
    }

    static MailMessage resetPassword(URI link) {
        return new MailMessage("Cambia tu contraseña de TripMap",
                html("Hemos recibido una petición para cambiar la contraseña de tu cuenta de TripMap.",
                        "Elegir una contraseña nueva",
                        "El enlace caduca en 1 hora y solo sirve una vez. Si no lo pediste, ignora este correo: tu contraseña no cambia.",
                        link),
                "Cambia tu contraseña de TripMap\n\n"
                        + "Abre este enlace para elegir una nueva:\n" + link + "\n\n"
                        + "Caduca en 1 hora. Si no lo pediste, ignora este correo.\n",
                link);
    }

    static MailMessage signInWithGoogle(URI link) {
        return new MailMessage("Tu cuenta de TripMap entra con Google",
                html("Alguien (quizá tú) ha pedido cambiar la contraseña de esta cuenta. Pero tu cuenta entra con Google "
                        + "y no tiene contraseña, así que no hay nada que cambiar.",
                        "Entrar con Google", "Si no fuiste tú, no tienes que hacer nada.", link),
                "Tu cuenta de TripMap entra con Google\n\n"
                        + "Alguien (quizá tú) ha pedido cambiar la contraseña, pero esta cuenta entra con Google y no tiene contraseña.\n"
                        + "Entra desde: " + link + "\n\n"
                        + "Si no fuiste tú, no tienes que hacer nada.\n",
                link);
    }

    private static String html(String intro, String button, String small, URI link) {
        String href = escape(link.toString());
        return "<!doctype html><html lang=\"es\"><body style=\"margin:0;padding:24px;background:#f6f4ef;"
                + "font-family:Arial,Helvetica,sans-serif;color:#222\">"
                + "<div style=\"max-width:32rem;margin:0 auto;background:#fff;padding:28px;border-radius:6px\">"
                + "<p style=\"font-family:Georgia,'Times New Roman',serif;font-size:24px;margin:0 0 16px\">TripMap</p>"
                + "<p>Hola,</p><p>" + escape(intro) + "</p>"
                + "<p><a href=\"" + href + "\" style=\"display:inline-block;padding:10px 18px;background:#1f2a2c;"
                + "color:#fff;text-decoration:none;border-radius:3px\">" + escape(button) + "</a></p>"
                + "<p style=\"font-size:13px;color:#555\">" + escape(small) + "</p>"
                + "<p style=\"font-size:12px;color:#555;word-break:break-all\">" + href + "</p>"
                + "</div></body></html>";
    }

    private static String escape(String value) {
        return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }
}
