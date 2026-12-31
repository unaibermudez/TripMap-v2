import { Link } from 'react-router';
import { ExternalLink, List, Section } from '@/components/LegalText';
import { PageShell } from '@/components/SiteHeader';

const CONTACT = 'privacidad@unaibermudez.dev';
const UPDATED = '31 de diciembre de 2026';

/** Si cambia lo que se guarda, un proveedor o un plazo, se cambia aquí, y también la fecha. */
export function PrivacyPage() {
  return (
    <PageShell>
      <main className="mx-auto flex w-full max-w-[42rem] flex-col gap-9 px-5 pt-10 pb-20 leading-relaxed text-body sm:px-6">
        <header className="flex flex-col gap-3">
          <h1 className="font-serif text-4xl leading-tight font-medium text-title">Política de privacidad</h1>
          <p className="text-sm text-muted">Última actualización: {UPDATED}</p>
          <p>
            TripMap guarda lo necesario para que tengas una cuenta y publiques tus viajes. No lleva publicidad ni analítica, y tus datos no se venden.
          </p>
        </header>

        <Section title="Quién es el responsable">
          <p>
            Unai Bermúdez, de Bilbao (España). TripMap es un proyecto personal. Para cualquier duda sobre tus datos, escribe a{' '}
            <ExternalLink href={`mailto:${CONTACT}`}>{CONTACT}</ExternalLink>.
          </p>
        </Section>

        <Section title="Qué datos se guardan">
          <List>
            <li>
              <strong className="text-title">Tu cuenta:</strong> la dirección de correo, la fecha de alta y, si usas contraseña, un resumen
              cifrado del que no se puede recuperar. Si entras con Google, también el identificador de tu cuenta de Google. Google envía
              además los datos básicos de tu perfil, como el nombre, que no se guardan.
            </li>
            <li>
              <strong className="text-title">Tu perfil:</strong> el nombre visible y el nombre de usuario que eliges, los que hayas usado antes
              y los viajes que destaques.
            </li>
            <li>
              <strong className="text-title">Tus viajes:</strong> los textos, las fechas, los lugares y los enlaces para compartir que crees.
            </li>
            <li>
              <strong className="text-title">Tus fotos:</strong> una copia reducida, sin los metadatos del original. La fecha y las coordenadas
              que traiga la foto se guardan aparte, para proponerte paradas.
            </li>
            <li>
              <strong className="text-title">Asistentes de IA:</strong> si conectas un asistente, cuál es, los permisos que le das, cuándo lo
              conectaste, cuándo caduca, la última vez que se usó y, si lo desconectas, cuándo. Para que pueda entrar se guardan unos códigos,
              solo como resumen. Tus conversaciones con él no le llegan a TripMap.
            </li>
            <li>
              <strong className="text-title">Datos técnicos:</strong> las sesiones abiertas y los registros del servidor, que incluyen la
              dirección a la que se envía cada correo. La dirección IP se usa en memoria para frenar abusos.
            </li>
          </List>
        </Section>

        <Section title="Para qué se usan">
          <List>
            <li>Para darte el servicio que pides al crear la cuenta: guardar y mostrar tus viajes, y enviarte los correos de la cuenta. La base legal es la ejecución de ese acuerdo.</li>
            <li>Para proteger el servicio de abusos y resolver fallos. La base legal es el interés legítimo en que funcione de forma segura.</li>
          </List>
        </Section>

        <Section title="Qué es público">
          <p>
            Tu nombre visible, tu nombre de usuario y tu perfil son públicos: el perfil reúne tus viajes públicos, sus estadísticas y los que
            destaques. Tu correo no se enseña.
          </p>
        </Section>

        <Section title="Quién puede ver tus viajes">
          <p>
            Tú eliges si cada viaje es privado, si se abre con un enlace o si es público. Un viaje público lo puede ver cualquiera, con sus fotos y
            sus lugares. Tenlo en cuenta antes de publicar dónde estás o fotos de otras personas.
          </p>
        </Section>

        <Section title="Si conectas un asistente de IA">
          <p>
            Conectar un asistente, como Claude o ChatGPT, es opcional. Si lo haces, recibe lo que lee de tus viajes, también de los privados,
            porque tú lo has conectado, y lo trata según sus propias condiciones y su política de privacidad, que pueden llevar esos datos fuera
            de la Unión Europea. Hasta dónde puede llegar lo decides al aprobarlo, y puedes desconectarlo en Mi cuenta. Lo que ya haya recibido
            no se borra al desconectarlo.
          </p>
        </Section>

        <Section title="Con quién se comparten">
          <p>Con los proveedores que hacen falta para que TripMap funcione:</p>
          <List>
            <li>
              <strong className="text-title">Amazon Web Services:</strong> el servidor, la base de datos y las fotos, en París.
            </li>
            <li>
              <strong className="text-title">Backblaze:</strong> guarda en Ámsterdam una copia de seguridad cifrada de la base de datos, sin las
              fotos. No tiene la clave para leerla.
            </li>
            <li>
              <strong className="text-title">Resend:</strong> envía los correos de la cuenta. Recibe tu dirección y el contenido del mensaje, y los
              guarda en Estados Unidos durante 30 días. No registra si abres el correo ni si pulsas el enlace.
            </li>
            <li>
              <strong className="text-title">Google:</strong> solo si eliges entrar con tu cuenta de Google o al pulsar «Abrir en Maps», que abre Google Maps.
            </li>
            <li>
              <strong className="text-title">Carto y Esri:</strong> sirven las imágenes del mapa. Tu navegador se las pide directamente, así que
              ven tu dirección IP y la zona que miras.
            </li>
            <li>
              <strong className="text-title">OpenStreetMap (Nominatim) y OSRM:</strong> buscan lugares y calculan rutas. Reciben el texto que
              buscas o las coordenadas, pero la petición la hace el servidor, sin tu IP ni tu cuenta.
            </li>
          </List>
          <p>
            Alguno de estos proveedores puede tratar datos fuera de la Unión Europea. En ese caso se aplican las garantías que recogen sus propias
            condiciones.
          </p>
        </Section>

        <Section title="Cuánto tiempo se guardan">
          <List>
            <li>
              La cuenta, los viajes y las fotos, hasta que los borres. Un viaje que borres se guarda hasta 30 días en la papelera, con sus fotos,
              por si quieres recuperarlo; borrar la cuenta lo elimina todo.
            </li>
            <li>
              Los nombres de usuario que hayas usado antes quedan reservados para ti mientras exista la cuenta, para que nadie se haga pasar
              por ti, y se borran con ella.
            </li>
            <li>Las copias de seguridad de la base de datos, unas 5 semanas. Lo que borres desaparece de ellas al pasar ese plazo.</li>
            <li>
              La conexión con un asistente deja de valer a los 90 días, antes si pasa 30 sin usarse o si la desconectas. Sus datos se eliminan a
              los 90 días de crearla, o antes si borras la cuenta.
            </li>
            <li>Las sesiones caducan a los 30 días sin usarse, o a los 90 como máximo, y se eliminan una semana después.</li>
            <li>Los registros del servidor se sobrescriben al llegar a un tamaño máximo.</li>
          </List>
        </Section>

        <Section title="Cookies y almacenamiento del navegador">
          <p>Solo se usa lo imprescindible, por eso no hay aviso de cookies:</p>
          <List>
            <li>Una cookie que mantiene tu sesión abierta y otra temporal mientras entras con Google.</li>
            <li>Un par de marcas en tu navegador: si has tenido sesión y qué ayudas del mapa has visto ya.</li>
            <li>Mientras confirmas tu correo, el código de verificación, en esa pestaña.</li>
            <li>La última parada que has visto de cada viaje, para ofrecerte seguir por ella. No se envía, y en los enlaces secretos no se guarda.</li>
          </List>
        </Section>

        <Section title="Tus derechos">
          <p>
            En{' '}
            <Link to="/mi-cuenta" className="text-accent underline">
              Mi cuenta
            </Link>{' '}
            puedes descargar tus datos y borrar la cuenta con todo su contenido. También puedes pedir acceder a tus datos, corregirlos, borrarlos,
            limitar su uso, oponerte a él o llevártelos, escribiendo a{' '}
            <ExternalLink href={`mailto:${CONTACT}`}>{CONTACT}</ExternalLink>.
          </p>
          <p>
            Si crees que no se han respetado, puedes reclamar ante la{' '}
            <ExternalLink href="https://www.aepd.es">Agencia Española de Protección de Datos</ExternalLink>.
          </p>
        </Section>
      </main>
    </PageShell>
  );
}
