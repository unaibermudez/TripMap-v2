import { Outlet, useLocation } from 'react-router';
import { NewTripNotice } from '@/components/NewTrip';
import { useAuth } from '@/lib/auth';
import { needsProfile, requiresProfile } from '@/lib/profile';
import { ProfileSetupPage } from '@/routes/ProfileSetupPage';

/** Envuelve todas las rutas: sin @usuario, lo que no es público enseña antes la primera entrada. */
export function ProfileGate() {
  const user = useAuth((s) => s.user);
  const { pathname, search } = useLocation();
  return (
    <>
      {needsProfile(user) && requiresProfile(pathname, search) ? <ProfileSetupPage /> : <Outlet />}
      <NewTripNotice />
    </>
  );
}
