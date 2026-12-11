import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource/schibsted-grotesk/400.css';
import '@fontsource/schibsted-grotesk/500.css';
import '@fontsource/schibsted-grotesk/600.css';
import '@fontsource/schibsted-grotesk/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@/styles/global.css';
import { HomePage } from '@/routes/HomePage';

const router = createBrowserRouter([
  { path: '/', element: <HomePage />, HydrateFallback: () => null },
  {
    path: '/t/:slug',
    HydrateFallback: () => null,
    // El visor (MapLibre incluido) va en su propio chunk: la portada no lo descarga.
    lazy: async () => ({ Component: (await import('@/routes/TripPage')).TripPage }),
  },
]);

const root = document.getElementById('root');
if (root === null) throw new Error('Falta el elemento #root en index.html.');

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
