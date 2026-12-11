# 0005. Acceso con Google: OIDC hecho por el servidor

Fecha: 2026-12-11. Estado: aceptada.

## Contexto

Desde M1 se entra con contraseña o con Google (ADR 0004 y `PLAN.md`). La
sesión ya está decidida: token de acceso en memoria y refresh en cookie
`HttpOnly` que abre `SessionIssuer`. Hay que añadir Google sin abrir otra
sesión distinta, sin que los tokens de Google pasen por el navegador y sin que
el email sirva para quedarse con la cuenta de otro.

## Decisión

- **Flujo de código con PKCE, hecho por el servidor.** Spring Security
  (`oauth2Login`) con el cliente confidencial `google`, ámbitos
  `openid email profile` y PKCE S256 activado de forma explícita
  (`requireProofKey`) aunque el cliente tenga secreto. La SPA solo navega a
  `GET /oauth2/authorization/google`; la vuelta llega a
  `/login/oauth2/code/google`. Los tokens de Google se usan para validar el
  `id_token` y leer el usuario, y se descartan: el repositorio de clientes
  autorizados no guarda nada.
- **Desactivable.** Sin `tripmap.google.client-id`
  (`TRIPMAP_GOOGLE_CLIENT_ID`) no se registra el cliente ni la cadena: las
  dos rutas dan 404 y la API arranca igual, también en `prod`.
  `GET /api/v1/auth/providers` dice a la web si pintar el botón.
- **Descubrimiento perezoso.** La configuración de Google se lee de
  `/.well-known/openid-configuration` en el primer acceso, no al arrancar: si
  Google no responde en ese momento, la API arranca y solo falla (y se
  reintenta) el acceso con Google.
- **Sesión HTTP solo durante el baile.** Una cadena de seguridad propia, antes
  que la de la API, para `/oauth2/**` y `/login/oauth2/**`. Spring guarda en
  la sesión HTTP el `state`, el `nonce` y el verificador PKCE entre la ida y la
  vuelta; la autenticación no se guarda en ella y el manejador la invalida al
  terminar, bien o mal. Se eligió la sesión antes que una cookie cifrada
  propia porque es lo que Spring trae probado, hay una sola instancia y no
  añade código de cifrado que mantener. La cookie `JSESSIONID` es
  `HttpOnly`, `SameSite=Lax` (la vuelta desde Google es una navegación entre
  sitios, y con `Strict` no llegaría), `Secure` en `prod` y caduca a los 10
  minutos. La cadena de la API sigue sin sesión.
- **Qué cuenta es.** La identidad se busca siempre por (`GOOGLE`, `sub`) en
  `user_identity`, nunca por email:
  - existe: ese usuario, salvo que esté desactivado;
  - no existe: hace falta que Google marque el email como verificado
    (`email_verified`). Si hay un usuario con ese email (sin distinguir
    mayúsculas) se vincula y su email queda verificado; si no, se da de alta
    sin contraseña y con el email verificado, solo si el registro está abierto.
  - Un email no verificado no vincula ni da de alta: cualquiera puede poner
    en una cuenta de Google un email ajeno sin verificarlo.
- **Misma sesión.** Con el usuario, `SessionIssuer.issue` pone la cookie de
  refresh y la respuesta redirige a `/auth/callback`; la SPA pide allí el
  token de acceso con `POST /auth/refresh`. La cookie se puede fijar en esa
  respuesta aunque sea `SameSite=Strict`, porque es una navegación de primer
  nivel, y el `fetch` posterior desde la propia SPA es del mismo sitio.
- **Errores** como redirección a `/login?error=<código>`, con códigos estables
  para la web: `registration-closed`, `email-not-verified`,
  `account-disabled` y `oauth-failed` (`state` que no coincide, cancelación en
  Google, `id_token` inválido o cualquier otro fallo).
- **Tests** con un Google simulado en WireMock (descubrimiento, JWKS, token
  con un `id_token` RS256 firmado con una clave de test, y userinfo), sin
  llamar a Google.

## Consecuencias

- La web (1.9) solo necesita un enlace a `/oauth2/authorization/google`, la
  ruta `/auth/callback` que renueva la sesión y los mensajes de los códigos de
  error en `/login`.
- Una cuenta puede tener contraseña y Google a la vez; quien solo entra con
  Google no tiene contraseña (el login con contraseña le da el error genérico).
- Si cambia el email de la cuenta de Google, se sigue entrando en la misma
  cuenta (`sub`); `email_at_signup` guarda con qué email se vinculó.
- Dos primeras entradas simultáneas con la misma cuenta de Google: la segunda
  choca con la restricción única y acaba en `oauth-failed`; basta con
  reintentar.
- Con varias instancias habría que compartir las sesiones del baile o pasar a
  una cookie firmada; hoy hay una.
