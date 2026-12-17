import { api } from '@/api/client';

/** Los datos de la cuenta como fichero JSON, o `null` si no se han podido leer. */
export async function exportMyData(): Promise<Blob | null> {
  try {
    const { data, response } = await api.GET('/api/v1/me/export', { parseAs: 'blob' });
    return response.ok && data instanceof Blob ? data : null;
  } catch {
    return null;
  }
}
