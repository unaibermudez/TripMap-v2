import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { disconnectAssistant, fetchConnections, type Connection } from '@/api/connections';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Dialog } from '@/components/Dialog';
import { FormError } from '@/components/Field';
import { assistantAddress, clientDomain, lastUsedText, permissionChips, validityText } from '@/lib/connections';
import { inputClass } from '@/lib/fieldClass';

function HowToConnect() {
  const address = assistantAddress(window.location.origin);
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const id = useId();

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      // Sin permiso para el portapapeles: queda seleccionada, para copiarla a mano.
      input.current?.select();
    }
  }

  return (
    <>
      <p className="text-body">
        Conecta Claude o ChatGPT para leer, crear y editar tus viajes hablando con ellos. Todavía no tienes ninguno.
      </p>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-body">
        <li>En los ajustes de tu asistente, añade un conector nuevo.</li>
        <li>Pega esta dirección.</li>
        <li>Te traerá a TripMap para que lo apruebes.</li>
      </ol>
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor={id} className="sr-only">
          Dirección para tu asistente
        </label>
        <input ref={input} id={id} readOnly value={address} onFocus={(e) => e.target.select()} className={`${inputClass} min-w-0 font-mono text-[13px] sm:flex-1`} />
        <Button onClick={() => void copy()}>{copied ? 'Dirección copiada' : 'Copiar dirección'}</Button>
      </div>
      <span role="status" className="sr-only">
        {copied ? 'Dirección copiada' : ''}
      </span>
    </>
  );
}

function Item({ connection, onDisconnect }: { connection: Connection; onDisconnect: (connection: Connection) => void }) {
  return (
    <li className="flex flex-col items-start gap-2 border-b border-hairline pb-3">
      <h3 className="flex max-w-full flex-wrap items-baseline gap-x-2 font-semibold text-title">
        <span className="min-w-0 break-words">{connection.clientName}</span>
        <span className="min-w-0 font-mono text-xs font-normal break-all text-muted">{clientDomain(connection.clientId)}</span>
      </h3>
      <div className="flex flex-wrap gap-1.5">
        {permissionChips(connection).map((chip) => (
          <Chip key={chip.label} tone={chip.tone}>
            {chip.label}
          </Chip>
        ))}
      </div>
      <p className="text-sm">
        <span className="block text-body">{lastUsedText(connection.lastUsedAt, new Date())}</span>
        <span className="block text-muted">{validityText(connection.createdAt, connection.expiresAt)}</span>
      </p>
      <Button variant="danger" size="sm" aria-label={`Desconectar ${connection.clientName}`} onClick={() => onDisconnect(connection)}>
        Desconectar
      </Button>
    </li>
  );
}

interface ConnectedAssistantsProps {
  className: string;
  /** Si se pueden conectar más. Apagado, solo queda ver y desconectar los que haya. */
  enabled: boolean;
  /** Apagado, al quitar el último desaparece la tarjeta: el foco tiene que ir a otro sitio. */
  onEmptied: () => void;
}

/** La tarjeta de Mi cuenta con los asistentes de IA conectados. */
export function ConnectedAssistants({ className, enabled, onEmptied }: ConnectedAssistantsProps) {
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<Connection | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    setError(null);
    const found = await fetchConnections();
    if (found === null) setError('No se han podido cargar tus asistentes.');
    else setConnections(found);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function disconnect(connection: Connection): Promise<void> {
    setBusy(true);
    setError(null);
    setDone('');
    const gone = await disconnectAssistant(connection.id);
    // El diálogo se cierra antes de mover el foco: la fila de la que salió ya no está.
    flushSync(() => {
      setBusy(false);
      setAsking(null);
      if (gone) {
        setConnections((current) => current?.filter((item) => item.id !== connection.id) ?? null);
        setDone(`Se ha desconectado ${connection.clientName}.`);
      } else {
        setError(`No se ha podido desconectar ${connection.clientName}. Inténtalo de nuevo.`);
      }
    });
    if (!gone) return;
    if (heading.current === null) onEmptied();
    else heading.current.focus();
  }

  // Fuera de la tarjeta: el aviso de la última desconexión tiene que oírse aunque ella se vaya.
  const status = (
    <span role="status" className="sr-only">
      {done}
    </span>
  );
  if (!enabled && (connections === null || connections.length === 0)) return status;

  return (
    <>
      {status}
      <section aria-labelledby="assistants-title" className={className}>
        <h2 id="assistants-title" ref={heading} tabIndex={-1} className="font-serif text-xl text-title outline-none">
          Asistentes conectados
        </h2>
        <FormError message={error} />
        {connections === null ? (
          error === null ? (
            <p role="status" className="text-sm text-muted">
              Cargando…
            </p>
          ) : (
            <div>
              <Button onClick={() => void load()}>Reintentar</Button>
            </div>
          )
        ) : connections.length === 0 ? (
          <HowToConnect />
        ) : (
          <>
            <ul className="flex flex-col gap-3">
              {connections.map((connection) => (
                <Item key={connection.id} connection={connection} onDisconnect={setAsking} />
              ))}
            </ul>
            {enabled ? (
              <p className="text-sm text-muted">
                Para conectar otro, usa esta dirección:{' '}
                {/* En bloque aparte: baja entera de línea en vez de partirse a la mitad. */}
                <code className="inline-block max-w-full font-mono text-xs break-all text-title">{assistantAddress(window.location.origin)}</code>
              </p>
            ) : null}
          </>
        )}
        <Dialog
          open={asking !== null}
          onClose={() => setAsking(null)}
          alert
          sheet
          size="sm"
          title={asking === null ? '' : `¿Desconectar ${asking.clientName}?`}
          description="Desde ahora no podrá leer ni cambiar tus viajes. Lo que ya haya hecho se queda como está."
          actions={
            <>
              <Button onClick={() => setAsking(null)} data-autofocus>
                Cancelar
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => asking !== null && void disconnect(asking)}>
                Desconectar
              </Button>
            </>
          }
        />
      </section>
    </>
  );
}
