import 'dotenv/config';
import OpenAI from 'openai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CreateMessageRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const llm = new OpenAI({ apiKey: process.env.NVIDIA_API_KEY, baseURL: 'https://integrate.api.nvidia.com/v1' });

const client = new Client({ name: 'http-test-client', version: '1.0.0' }, { capabilities: { sampling: {} } });

client.setRequestHandler(CreateMessageRequestSchema, async (request) => {
  const { messages, maxTokens } = request.params;
  const llmMessages = messages.map((m) => ({ role: m.role, content: m.content.text }));
  console.log('  🧠 el servidor pidió sampling — llamando a NVIDIA...');
  const response = await llm.chat.completions.create({ model: NVIDIA_MODEL, max_tokens: maxTokens, messages: llmMessages });
  return { model: NVIDIA_MODEL, role: 'assistant', content: { type: 'text', text: response.choices[0].message.content } };
});

const transport = new StreamableHTTPClientTransport(new URL('http://localhost:3333/mcp'));

console.log('Conectando al servidor HTTP...');
await client.connect(transport);
console.log('Conectado. Llamando a summarize_document (requiere sampling)...');

try {
  const result = await client.callTool({ name: 'summarize_document', arguments: { doc_id: 'plan.md' } });
  console.log('✅ ÉXITO. Resultado:', result.content.map((c) => c.text).join('\n'));
} catch (err) {
  console.log('❌ FALLÓ:', err.message);
}

await transport.close();
process.exit(0);
