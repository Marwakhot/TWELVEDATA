// /openapi.json, /llms.txt, /docs
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { buildLlmsTxt } from '../docs/llms.js';
import { buildOpenApi } from '../docs/openapi.js';

/**
 * Base URL for links in the docs. PUBLIC_BASE_URL wins. Otherwise the request's own protocol and
 * host: Fastify reads X-Forwarded-Proto/Host only from trusted proxies (TRUST_PROXY), so a client
 * can't make the docs link to another site, and the host must look like a host name.
 */
function makeBaseUrl(publicBaseUrl: string) {
  const fixed = publicBaseUrl.replace(/\/+$/, '');
  return (req: FastifyRequest): string => {
    if (fixed) return fixed;
    const proto = req.protocol === 'https' ? 'https' : 'http';
    const host = /^[A-Za-z0-9.\-]+(:\d{1,5})?$|^\[[0-9a-fA-F:.]+\](:\d{1,5})?$/.test(req.host) ? req.host : 'localhost';
    return `${proto}://${host}`;
  };
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

type Op = { summary?: string; description?: string; parameters?: { name: string; in: string; description?: string }[]; requestBody?: { content: Record<string, { example?: unknown }> }; responses?: Record<string, { content?: Record<string, { example?: unknown }> }> };

function renderDocs(spec: Record<string, unknown>, base: string): string {
  const paths = spec.paths as Record<string, Record<string, Op>>;
  const sections: string[] = [];
  for (const [path, methods] of Object.entries(paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const params = (op.parameters ?? []).map((p) => `<li><code>${esc(p.name)}</code> <small>(${esc(p.in)})</small> ${esc(p.description)}</li>`).join('');
      const reqEx = op.requestBody ? Object.values(op.requestBody.content)[0]?.example : undefined;
      const okResp = op.responses?.['200'] ?? op.responses?.['201'];
      const resEx = okResp?.content ? Object.values(okResp.content)[0]?.example : undefined;
      sections.push(`<section>
<h3><span class="m ${method}">${method.toUpperCase()}</span> <code>${esc(path)}</code></h3>
<p><b>${esc(op.summary)}</b></p><p>${esc(op.description).replace(/\n\n/g, '</p><p>')}</p>
${params ? `<ul>${params}</ul>` : ''}
${reqEx !== undefined ? `<details><summary>Request example</summary><pre>${esc(JSON.stringify(reqEx, null, 2))}</pre></details>` : ''}
${resEx !== undefined ? `<details><summary>Response example</summary><pre>${esc(typeof resEx === 'string' ? resEx : JSON.stringify(resEx, null, 2))}</pre></details>` : ''}
</section>`);
    }
  }
  const info = spec.info as { title: string; description: string };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>API docs</title>
<style>
:root{--bg:#fff;--fg:#1a1a1a;--muted:#666;--card:#f6f7f9;--line:#e3e5e8}
@media (prefers-color-scheme:dark){:root{--bg:#111316;--fg:#e8e8e8;--muted:#9aa0a6;--card:#1a1d21;--line:#2a2e34}}
body{background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif;margin:0 auto;max-width:960px;padding:16px}
code,pre{font-family:ui-monospace,Menlo,monospace}pre{background:var(--card);padding:12px;overflow:auto;border-radius:6px;font-size:13px}
section{border-top:1px solid var(--line);padding:8px 0}.m{display:inline-block;padding:1px 8px;border-radius:4px;font-size:12px;color:#fff;background:#555}
.get{background:#1f7a4d}.post{background:#1d5fbf}.patch{background:#a86b00}.delete{background:#b3261e}small{color:var(--muted)}
</style></head><body>
<h1>${esc(info.title)}</h1><p>${esc(info.description)}</p>
<p>Spec: <a href="${esc(base)}/openapi.json">/openapi.json</a> · Agent guide: <a href="${esc(base)}/llms.txt">/llms.txt</a> · WebSocket: <code>/ws</code> · MCP: <code>/mcp</code></p>
${sections.join('\n')}
</body></html>`;
}

export async function docsRoutes(app: FastifyInstance, publicBaseUrl = '') {
  const baseUrl = makeBaseUrl(publicBaseUrl);
  app.get('/openapi.json', async (req) => buildOpenApi(baseUrl(req)));
  app.get('/llms.txt', async (req, reply) => {
    reply.type('text/plain; charset=utf-8');
    return buildLlmsTxt(baseUrl(req));
  });
  app.get('/docs', async (req, reply) => {
    reply.type('text/html; charset=utf-8');
    return renderDocs(buildOpenApi(baseUrl(req)), baseUrl(req));
  });
  app.get('/', async (req) => ({
    name: 'Live Market Charts API',
    docs: `${baseUrl(req)}/docs`,
    openapi: `${baseUrl(req)}/openapi.json`,
    llms: `${baseUrl(req)}/llms.txt`,
    websocket: '/ws',
    mcp: '/mcp',
    asOf: Date.now(),
  }));
}
