import 'dotenv/config';
import OpenAI from 'openai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CreateMessageRequestSchema } from '@modelcontextprotocol/sdk/types.js';

// Prueba de sampling contra NUESTRO PROPIO servidor (test_everything_sampling.mjs prueba el mismo
// contrato contra el servidor "everything" de terceros). Usa NVIDIA (gratis).

const NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const llm = new OpenAI({ apiKey: process.env.NVIDIA_API_KEY, baseURL: 'https://integrate.api.nvidia.com/v1' });

const transport = new StdioClientTransport({ command: process.execPath, args: ['mcp_server.mjs'] });
const client = new Client({ name: 'sampling-tester', version: '1.0.0' }, { capabilities: { sampling: {} } });

client.setRequestHandler(CreateMessageRequestSchema, async (request) => {
  const { messages, systemPrompt, maxTokens } = request.params;
  const llmMessages = [
    ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
    ...messages.map((m) => ({ role: m.role, content: m.content.text }))
  ];
  console.log('  🧠 el servidor pidió sampling — llamando a NVIDIA...');
  const response = await llm.chat.completions.create({ model: NVIDIA_MODEL, max_tokens: maxTokens, messages: llmMessages });
  return { model: NVIDIA_MODEL, role: 'assistant', content: { type: 'text', text: response.choices[0].message.content } };
});

await client.connect(transport);
console.log('Conectado a mcp_server.mjs. Pidiendo summarize_document("plan.md")...\n');

const result = await client.callTool({ name: 'summarize_document', arguments: { doc_id: 'plan.md' } });
const ok = !result.isError && result.content[0]?.text?.length > 0;

console.log('Resumen recibido:\n', result.content.map(c => c.text).join('\n'));
console.log(ok ? '\n✅ Sampling contra nuestro servidor funcionó.' : '\n❌ Falló.');

await client.close();
process.exit(ok ? 0 : 1);
