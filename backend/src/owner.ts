// Who is making a request, for ownership of drawings and alerts.
// A browser sends its random per-browser id (x-client-id header, or ?clientId= on the WebSocket).
// Callers without one (curl, agents, MCP) are identified by their IP address instead, so they no
// longer share one anonymous pool that anyone could list or delete from. The IP is only trustworthy
// when TRUST_PROXY is set correctly (see config.ts).
import type { FastifyRequest } from 'fastify';

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** The client id when it is valid, otherwise "ip:<address>". Ids can't contain ':', so the two never collide. */
export function ownerKey(clientId: unknown, ip: string | undefined): string {
  if (typeof clientId === 'string' && CLIENT_ID.test(clientId)) return clientId;
  return `ip:${ip || 'unknown'}`;
}

export function ownerOfRequest(req: FastifyRequest): string {
  return ownerKey(req.headers['x-client-id'], req.ip);
}
