import 'dotenv/config';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import OpenAI from 'openai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  CreateMessageRequestSchema,
  ListRootsRequestSchema,
  ElicitRequestSchema,
  LoggingMessageNotificationSchema
} from '@modelcontextprotocol/sdk/types.js';

const NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const llm = new OpenAI({ apiKey: process.env.NVIDIA_API_KEY, baseURL: 'https://integrate.api.nvidia.com/v1' });

const transport = new StdioClientTransport({ command: 'npx', args: ['-y', '@modelcontextprotocol/server-everything'] });

// Declaramos TODAS las capacidades que este servidor sabe aprovechar, para que registre sus 19 tools
const client = new Client(
  { name: 'everything-explorer', version: '1.0.0' },
  { capabilities: { sampling: {}, roots: { listChanged: true }, elicitation: { form: {}, url: {} } } }
);

// Roots: le damos la carpeta "archivos" que ya usamos en la lección de roots
const rootPath = path.join(process.cwd(), 'archivos');
client.setRequestHandler(ListRootsRequestSchema, async () => ({
  roots: [{ uri: pathToFileURL(rootPath).href, name: 'archivos' }]
}));

// Sampling: mismo callback de siempre, resuelto con NVIDIA
client.setRequestHandler(CreateMessageRequestSchema, async (request) => {
  const { messages, systemPrompt, maxTokens } = request.params;
  const llmMessages = [
    ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
    ...messages.map((m) => ({ role: m.role, content: m.content.text }))
  ];
  const response = await llm.chat.completions.create({ model: NVIDIA_MODEL, max_tokens: maxTokens, messages: llmMessages });
  return { model: NVIDIA_MODEL, role: 'assistant', content: { type: 'text', text: response.choices[0].message.content } };
});

// Elicitación: autocompleta el formulario que pida el servidor con valores razonables y acepta
client.setRequestHandler(ElicitRequestSchema, async (request) => {
  const { mode, message, url, requestedSchema } = request.params;
  console.log(`     📝 elicitation (${mode || 'form'}): ${message || ''}${url ? ` -> ${url}` : ''}`);

  if (mode === 'url') return { action: 'accept' };

  const content = {};
  for (const [key, schema] of Object.entries(requestedSchema?.properties || {})) {
    if (schema.default !== undefined) { content[key] = schema.default; continue; }
    if (schema.type === 'string') content[key] = schema.enum?.[0] ?? schema.oneOf?.[0]?.const ?? 'Roger';
    else if (schema.type === 'boolean') content[key] = true;
    else if (schema.type === 'integer' || schema.type === 'number') content[key] = schema.minimum ?? 1;
    else if (schema.type === 'array') content[key] = [schema.items?.enum?.[0] ?? schema.items?.anyOf?.[0]?.const ?? 'x'];
  }
  return { action: 'accept', content };
});

// Logging: solo lo imprimimos, para ver los logs simulados cuando probemos toggle-simulated-logging
client.setNotificationHandler(LoggingMessageNotificationSchema, (n) => {
  console.log(`     🪵 log[${n.params.level}]: ${JSON.stringify(n.params.data)}`);
});

console.log('Conectando al servidor "everything"...');
await client.connect(transport);

const { tools } = await client.listTools();
console.log(`Conectado. ${tools.length} tools registradas: ${tools.map((t) => t.name).join(', ')}\n`);

function summarize(result) {
  if (!result?.content) return '(sin content)';
  return result.content
    .map((c) => (c.type === 'text' ? c.text : `[${c.type}]`))
    .join(' | ')
    .slice(0, 300);
}

async function run(name, args = {}, opts = {}) {
  process.stdout.write(`\n=== ${name}(${JSON.stringify(args)}) ===\n`);
  try {
    const result = await client.callTool({ name, arguments: args }, undefined, opts);
    console.log('  ->', summarize(result));
  } catch (err) {
    console.log('  ❌ ERROR:', err.message);
  }
}

// --- Herramientas básicas ---
await run('echo', { message: 'Hola desde practica-mcp' });
await run('get-sum', { a: 4, b: 7 });
await run('get-env', {});
await run('get-annotated-message', { messageType: 'success', includeImage: false });
await run('get-tiny-image', {});
await run('get-structured-content', { temperature: 22 });

// --- Recursos ---
await run('get-resource-links', { count: 2 });
await run('get-resource-reference', { resourceType: 'text', resourceId: 1 });
await run('gzip-file-as-resource', { outputType: 'resourceLink' });

// --- Progreso / logging ---
await run('trigger-long-running-operation', { duration: 2, steps: 2 }, {
  onprogress: ({ progress, total, message }) => console.log(`     📊 progreso: ${progress}/${total} — ${message || ''}`)
});
await run('toggle-simulated-logging', {}); // enciende logs simulados
await new Promise((r) => setTimeout(r, 1500));
await run('toggle-simulated-logging', {}); // los apaga

await run('toggle-subscriber-updates', {}); // enciende updates simulados
await new Promise((r) => setTimeout(r, 500));
await run('toggle-subscriber-updates', {}); // los apaga

// --- Sampling / roots (ya probados antes, los repetimos para el inventario completo) ---
await run('trigger-sampling-request', { prompt: 'Decí "ok" nada más.', maxTokens: 20 });

// --- Elicitación (form y url) ---
await run('trigger-elicitation-request', {});
await run('trigger-url-elicitation', { url: 'https://example.com', message: 'Prueba de URL elicitation' });

// --- Tasks / async (más complejas, puede que devuelvan un descriptor de tarea en vez de un resultado final) ---
await run('simulate-research-query', { topic: 'MCP', ambiguous: false });
await run('trigger-sampling-request-async', { prompt: 'Decí "listo".', maxTokens: 20 });
await run('trigger-elicitation-request-async', {});

console.log('\nHecho.');
await client.close();
process.exit(0);
