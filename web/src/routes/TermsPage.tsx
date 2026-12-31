import { Link } from 'react-router';
import { ExternalLink, List, Section } from '@/components/LegalText';
import { PageShell } from '@/components/SiteHeader';

const CONTACT = 'avisos@unaibermudez.dev';
const UPDATED = '31 de diciembre de 2026';

/** Si cambia algo importante, además de la fecha hay que avisar por correo: lo prometen las propias condiciones. */
export function TermsPage() {
  return (
    <PageShell>
      <main className="mx-auto flex w-full max-w-[42rem] flex-col gap-9 px-5 pt-10 pb-20 leading-relaxed text-body sm:px-6">
        <header className="flex flex-col gap-3">
          <h1 className="font-serif text-4xl leading-tight font-medium text-title">Condiciones de uso</h1>
          <p className="text-sm text-muted">Última actualización: {UPDATED}</p>
          <p>
            TripMap es un proyecto personal y gratuito de Unai Bermúdez, de Bilbao (España), para guardar y compartir viajes sobre un mapa. Al
            crear una cuenta aceptas estas condiciones.
          </p>
        </header>

        <Section title="Tu cuenta">
          <p>
            Necesitas tener al menos 14 años. Usa un correo tuyo y no compartas la contraseña. Puedes borrar la cuenta cuando quieras desde{' '}
            <Link to="/mi-cuenta" className="text-accent underline">
              Mi cuenta
            </Link>
            .
          </p>
          <p>
            Tu nombre visible, tu nombre de usuario y tu perfil, con tus viajes públicos, sus estadísticas y los destacados, los puede ver
            cualquiera. Tu correo no se enseña. No uses un nombre que suplante a otra persona. Si cambias de usuario, el anterior queda
            reservado para ti mientras exista tu cuenta y se borra con ella.
          </p>
        </Section>

        <Section title="Lo que subes es tuyo">
          <p>
            Tus textos y tus fotos siguen siendo tuyos. Solo me das permiso para guardarlos, adaptar su tamaño y mostrarlos en TripMap según la
            visibilidad que elijas. El permiso termina cuando los borras, salvo en las copias de seguridad, que se eliminan en el plazo que indica
            la{' '}
            <Link to="/privacidad" className="text-accent underline">
              política de privacidad
            </Link>
            . Un viaje borrado deja de verse al momento y se guarda hasta 30 días en la papelera, solo para que puedas recuperarlo; borrar la cuenta lo elimina todo.
          </p>
        </Section>

        <Section title="Viajes públicos">
          <p>
            Si publicas un viaje, otras personas pueden copiarlo y adaptarlo en su cuenta. De tu viaje se copian la ruta, las paradas y los
            días, sin tus fotos ni tu relato. Las ideas de viaje de TripMap, creadas con IA, se copian enteras.
          </p>
        </Section>

        <Section title="Asistentes de IA">
          <p>
            Si conectas un asistente de IA a tu cuenta, actúa en tu nombre con los permisos que le des. Eres responsable de lo que haga con tus
            viajes, así que revisa lo que te proponga antes de aceptarlo. Puedes desconectarlo cuando quieras en{' '}
            <Link to="/mi-cuenta" className="text-accent underline">
              Mi cuenta
            </Link>
            .
          </p>
          <p>Estas condiciones y los límites de uso se aplican también a lo que haga el asistente.</p>
        </Section>

        <Section title="Qué no puedes subir">
          <List>
            <li>Textos o fotos que no tengas derecho a usar.</li>
            <li>Imágenes de otras personas sin su permiso, o sus datos privados.</li>
            <li>Contenido ilegal, de odio, violento o sexual.</li>
            <li>Publicidad.</li>
          </List>
          <p>Tampoco puedes intentar saltarte los límites de uso ni dañar el servicio.</p>
        </Section>

        <Section title="Si algo no cumple estas condiciones">
          <p>
            Puedo retirar un contenido o desactivar una cuenta. Te diré el motivo por correo, salvo que la ley no lo permita, y puedes responder si
            crees que es un error.
          </p>
          <p>
            Para avisar de un contenido que no debería estar, escribe a <ExternalLink href={`mailto:${CONTACT}`}>{CONTACT}</ExternalLink> con el
            enlace y el motivo.
          </p>
        </Section>

        <Section title="Sin garantías">
          <p>
            TripMap puede fallar, cambiar o cerrar. Se hacen copias de seguridad de los datos, pero guarda siempre tus fotos originales. Si cierro
            el servicio, avisaré por correo con al menos 30 días para que descargues tus datos.
          </p>
          <p>Las rutas, las distancias y los consejos son orientativos: compruébalos antes de viajar.</p>
        </Section>

        <Section title="Cambios y ley aplicable">
          <p>
            Si cambia algo importante, avisaré por correo antes de que se aplique. Se aplica la ley española, sin quitarte los derechos que tengas
            como consumidor en tu país.
          </p>
        </Section>
      </main>
    </PageShell>
  );
}
