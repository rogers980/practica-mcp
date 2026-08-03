import 'dotenv/config';
import OpenAI from 'openai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CreateMessageRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const llm = new OpenAI({ apiKey: process.env.NVIDIA_API_KEY, baseURL: 'https://integrate.api.nvidia.com/v1' });

// Nos conectamos a un servidor MCP de TERCEROS (el "everything" oficial), no al nuestro
const transport = new StdioClientTransport({ command: 'npx', args: ['-y', '@modelcontextprotocol/server-everything'] });

const client = new Client(
  { name: 'everything-tester', version: '1.0.0' },
  { capabilities: { sampling: {} } }
);

// El mismo callback de sampling que usamos en main.mjs: no importa qué servidor lo pida, el contrato es el mismo
client.setRequestHandler(CreateMessageRequestSchema, async (request) => {
  const { messages, systemPrompt, maxTokens } = request.params;
  const llmMessages = [
    ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
    ...messages.map((m) => ({ role: m.role, content: m.content.text }))
  ];
  console.log('  🧠 el servidor "everything" pidió sampling — llamando a NVIDIA...');
  const response = await llm.chat.completions.create({ model: NVIDIA_MODEL, max_tokens: maxTokens, messages: llmMessages });
  return { model: NVIDIA_MODEL, role: 'assistant', content: { type: 'text', text: response.choices[0].message.content } };
});

console.log('Conectando al servidor "everything"...');
await client.connect(transport);
console.log('Conectado.\n');

const { tools } = await client.listTools();
console.log('Tools disponibles:', tools.map((t) => t.name).join(', '), '\n');

const result = await client.callTool({
  name: 'trigger-sampling-request',
  arguments: { prompt: '¿Qué es MCP en una sola frase?', maxTokens: 150 }
});

console.log('Resultado de trigger-sampling-request:\n', result.content.map((c) => c.text).join('\n'));

await client.close();
process.exit(0);
