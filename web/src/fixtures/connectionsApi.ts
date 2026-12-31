import type { components } from '../api/schema';

/** Lo que responde la API al conectar y listar asistentes, para el e2e. */
export const connectionRequestId = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';

export const connectionRequest: components['schemas']['ConnectionRequestView'] = {
  clientHost: 'claude.ai',
  clientName: 'Claude',
  redirectHost: 'claude.ai',
  local: false,
  expiresAt: '2026-12-31T10:10:00Z',
};

export const connections: components['schemas']['McpConnectionView'][] = [
  {
    id: '00000000-0000-4000-8000-000000000c01',
    clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
    clientName: 'Claude',
    canPublish: true,
    canDelete: false,
    createdAt: '2026-12-02T12:00:00Z',
    expiresAt: '2027-03-02T12:00:00Z',
    lastUsedAt: '2026-12-31T09:12:00Z',
  },
  {
    id: '00000000-0000-4000-8000-000000000c02',
    clientId: 'https://chatgpt.com/oauth/client.json',
    clientName: 'ChatGPT',
    canPublish: false,
    canDelete: false,
    createdAt: '2026-11-14T12:00:00Z',
    expiresAt: '2027-02-12T12:00:00Z',
    lastUsedAt: '2026-12-21T12:00:00Z',
  },
];
