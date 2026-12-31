import { Link } from 'react-router';
import { useNewTrip } from '@/api/newTrip';

/** Bajo el error de límite de viajes: lo borrado sigue ocupando sitio. */
export function TripLimitHint() {
  return (
    <p className="text-sm text-body">
      Los viajes de la papelera también cuentan.{' '}
      {/* El fallo se olvida al irse: al volver, con sitio libre, ya no sería verdad. */}
      <Link to="/mis-viajes/papelera" className="text-accent underline" onClick={() => useNewTrip.getState().clear()}>
        Ir a la papelera
      </Link>
    </p>
  );
}
