import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

// node mcp_server_http.mjs [stateful|stateless|json]
const MODE = process.argv[2] || 'stateful';
const PORT = 3333;

const documents = {
  'plan.md': '# Plan del proyecto\n\nFase 1: investigar herramientas.\nFase 2: construir el prototipo.\nFase 3: probarlo con datos reales.'
};

function buildServer() {
  const server = new McpServer({ name: 'http-demo-server', version: '1.0.0' }, { capabilities: { logging: {} } });

  // Misma tool de sampling que en mcp_server.mjs: el servidor le PIDE al cliente que llame al LLM.
  // Esto es justo lo que la lección dice que se rompe con stateless_http / json_response.
  server.registerTool(
    'summarize_document',
    {
      description: 'Resume un documento pidiéndole al cliente que llame a su LLM (sampling/createMessage).',
      inputSchema: { doc_id: z.string() }
    },
    async ({ doc_id }) => {
      const content = documents[doc_id];
      if (!content) return { content: [{ type: 'text', text: `No existe "${doc_id}".` }], isError: true };

      const result = await server.server.createMessage({
        messages: [{ role: 'user', content: { type: 'text', text: `Resume esto en una frase:\n\n${content}` } }],
        maxTokens: 200
      });

      return { content: [{ type: 'text', text: result.content.type === 'text' ? result.content.text : '(sin texto)' }] };
    }
  );

  return server;
}

const transports = {}; // sessionId -> transport (solo se usa en modo stateful/json)

const httpServer = http.createServer((req, res) => {
  if (req.url !== '/mcp') {
    res.writeHead(404).end();
    return;
  }

  if (req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      let parsed;
      try { parsed = body ? JSON.parse(body) : undefined; } catch { parsed = undefined; }

      try {
        if (MODE === 'stateless') {
          // stateless_http=True equivalente: servidor y transporte NUEVOS en cada request, sin sesión persistente
          const server = buildServer();
          const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
          await server.connect(transport);
          await transport.handleRequest(req, res, parsed);
          return;
        }

        const sessionId = req.headers['mcp-session-id'];

        if (sessionId && transports[sessionId]) {
          await transports[sessionId].handleRequest(req, res, parsed);
          return;
        }

        if (!sessionId && isInitializeRequest(parsed)) {
          const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            enableJsonResponse: MODE === 'json', // json_response=True equivalente
            onsessioninitialized: (sid) => { transports[sid] = transport; }
          });
          const server = buildServer();
          await server.connect(transport);
          await transport.handleRequest(req, res, parsed);
          return;
        }

        res.writeHead(400, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Bad Request: falta session ID' }, id: null }));
      } catch (err) {
        console.error('Error manejando request MCP:', err);
        if (!res.headersSent) res.writeHead(500).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null }));
      }
    });
    return;
  }

  if (req.method === 'GET') {
    // El canal GET/SSE es por donde el servidor empuja mensajes que él inicia (sampling, roots, progress...)
    const sessionId = req.headers['mcp-session-id'];
    if (MODE === 'stateless' || !sessionId || !transports[sessionId]) {
      res.writeHead(405, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }));
      return;
    }
    transports[sessionId].handleRequest(req, res);
    return;
  }

  res.writeHead(405).end();
});

httpServer.listen(PORT, () => {
  console.log(`Servidor HTTP MCP (modo: ${MODE}) escuchando en http://localhost:${PORT}/mcp`);
});
