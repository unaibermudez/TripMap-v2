import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource/schibsted-grotesk/400.css';
import '@fontsource/schibsted-grotesk/500.css';
import '@fontsource/schibsted-grotesk/600.css';
import '@fontsource/schibsted-grotesk/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@/styles/global.css';
import { LoadingPage, MessagePage } from '@/components/MessagePage';
import { initAuth, settleSignOut } from '@/lib/auth';
import { AuthCallbackPage } from '@/routes/AuthCallbackPage';
import { HomeFallback, HomePage, loader as homeLoader, shouldRevalidate as homeShouldRevalidate } from '@/routes/HomePage';
import { AccountPage } from '@/routes/AccountPage';
import { ConnectPage } from '@/routes/ConnectPage';
import { EditProfilePage } from '@/routes/EditProfilePage';
import { ProfilePage } from '@/routes/ProfilePage';
import { ProfileGate } from '@/routes/ProfileGate';
import { AdminPage } from '@/routes/AdminPage';
import { ForgotPasswordPage } from '@/routes/ForgotPasswordPage';
import { LoginPage } from '@/routes/LoginPage';
import { PrivacyPage } from '@/routes/PrivacyPage';
import { TermsPage } from '@/routes/TermsPage';
import { ResetPasswordPage } from '@/routes/ResetPasswordPage';
import { VerifyEmailPage } from '@/routes/VerifyEmailPage';
import { RegisterPage } from '@/routes/RegisterPage';
import { TrashPage } from '@/routes/TrashPage';
import { loader as tripsLoader, TripsPage } from '@/routes/TripsPage';

const routes: RouteObject[] = [
  { path: '/', Component: HomePage, loader: homeLoader, shouldRevalidate: homeShouldRevalidate, HydrateFallback: HomeFallback },
  { path: '/login', element: <LoginPage />, HydrateFallback: () => null },
  { path: '/recuperar-contrasena', element: <ForgotPasswordPage />, HydrateFallback: () => null },
  { path: '/restablecer', element: <ResetPasswordPage />, HydrateFallback: () => null },
  { path: '/verificar-email', element: <VerifyEmailPage />, HydrateFallback: () => null },
  { path: '/registro', element: <RegisterPage />, HydrateFallback: () => null },
  { path: '/privacidad', element: <PrivacyPage />, HydrateFallback: () => null },
  { path: '/condiciones', element: <TermsPage />, HydrateFallback: () => null },
  {
    path: '/creditos',
    HydrateFallback: () => <LoadingPage label="Cargando los créditos…" />,
    // Lleva dentro la lista completa de fotos, que nadie más necesita.
    lazy: async () => {
      const page = await import('@/routes/CreditsPage');
      return { Component: page.CreditsPage };
    },
  },
  { path: '/auth/callback', element: <AuthCallbackPage />, HydrateFallback: () => null },
  { path: '/mis-viajes', element: <TripsPage />, loader: tripsLoader, HydrateFallback: () => null },
  { path: '/mis-viajes/papelera', element: <TrashPage />, HydrateFallback: () => null },
  { path: '/mi-cuenta', element: <AccountPage />, HydrateFallback: () => null },
  { path: '/conectar', element: <ConnectPage />, HydrateFallback: () => null },
  { path: '/editar-perfil', element: <EditProfilePage />, HydrateFallback: () => null },
  { path: '/u/:username', element: <ProfilePage />, HydrateFallback: () => null },
  { path: '/admin', element: <AdminPage />, HydrateFallback: () => null },
  {
    path: '/t/:slug',
    // urlSync escribe ?stop= con pushState por fuera del router, y el router revalida en popstate:
    // sin esto, atrás volvería a pedir el viaje y rehacería el mapa. Solo cambia el viaje con el slug.
    shouldRevalidate: ({ currentParams, nextParams }) => currentParams['slug'] !== nextParams['slug'],
    HydrateFallback: () => <LoadingPage label="Cargando el viaje…" />,
    // El visor (MapLibre incluido) va en su propio chunk: la portada no lo descarga.
    lazy: async () => {
      const page = await import('@/routes/TripPage');
      return { Component: page.TripPage, loader: page.loader, ErrorBoundary: page.TripError };
    },
  },
  {
    path: '/s/:token',
    // Como en /t/:slug: ?stop= se escribe por fuera del router y no debe volver a pedir el viaje.
    shouldRevalidate: ({ currentParams, nextParams }) => currentParams['token'] !== nextParams['token'],
    HydrateFallback: () => <LoadingPage label="Cargando el viaje…" />,
    lazy: async () => {
      const page = await import('@/routes/SharedTripPage');
      return { Component: page.SharedTripPage, loader: page.loader, ErrorBoundary: page.SharedTripError };
    },
  },
  {
    path: '/mis-viajes/:id/editar',
    // Un PATCH de los datos del viaje no debe volver a pedirlo: el editor tiene su propio estado.
    shouldRevalidate: ({ currentParams, nextParams }) => currentParams['id'] !== nextParams['id'],
    HydrateFallback: () => <LoadingPage label="Cargando el editor…" />,
    lazy: async () => {
      const page = await import('@/routes/TripEditorPage');
      return { Component: page.TripEditorPage, loader: page.loader, ErrorBoundary: page.TripEditorError };
    },
  },
  {
    path: '/mis-viajes/:id/ver',
    // Como en /t/:slug: ?stop= se escribe por fuera del router y no debe volver a pedir el viaje.
    shouldRevalidate: ({ currentParams, nextParams }) => currentParams['id'] !== nextParams['id'],
    HydrateFallback: () => <LoadingPage label="Cargando el viaje…" />,
    lazy: async () => {
      const page = await import('@/routes/OwnerTripPage');
      return { Component: page.OwnerTripPage, loader: page.loader, ErrorBoundary: page.OwnerTripError };
    },
  },
  {
    path: '*',
    element: <MessagePage title="Página no encontrada" />,
    HydrateFallback: () => null,
  },
];

const router = createBrowserRouter([{ Component: ProfileGate, children: routes }]);

let lastPath = router.state.location.pathname;
router.subscribe((state) => {
  if (state.navigation.state !== 'idle') return;
  settleSignOut(lastPath, state.location.pathname);
  lastPath = state.location.pathname;
});

void initAuth();

const root = document.getElementById('root');
if (root === null) throw new Error('Falta el elemento #root en index.html.');

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
