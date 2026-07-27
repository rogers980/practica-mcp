import 'dotenv/config';
import OpenAI from 'openai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const llm = new OpenAI({ apiKey: process.env.NVIDIA_API_KEY, baseURL: 'https://integrate.api.nvidia.com/v1' });

const transport = new StdioClientTransport({ command: process.execPath, args: ['mcp_server.mjs'] });
const mcpClient = new Client({ name: 'documentos-chatbot-test', version: '1.0.0' });
await mcpClient.connect(transport);

const { tools: mcpTools } = await mcpClient.listTools();
const llmTools = mcpTools.map(t => ({
  type: 'function',
  function: { name: t.name, description: t.description, parameters: t.inputSchema }
}));

const messages = [
  { role: 'system', content: 'Ayudas al usuario a leer y editar documentos usando las herramientas disponibles. Usa list_documents si no sabes qué documentos existen.' },
  { role: 'user', content: process.argv.slice(2).join(' ') || '¿Qué documentos hay disponibles, y qué dice notas.md?' }
];

while (true) {
  const response = await llm.chat.completions.create({ model: NVIDIA_MODEL, max_tokens: 1024, messages, tools: llmTools });
  const choice = response.choices[0].message;
  messages.push(choice);

  if (!choice.tool_calls || choice.tool_calls.length === 0) {
    console.log('🤖 Respuesta final:', choice.content);
    break;
  }

  for (const toolCall of choice.tool_calls) {
    const args = JSON.parse(toolCall.function.arguments || '{}');
    console.log(`🔧 llamando a ${toolCall.function.name}(${JSON.stringify(args)}) vía MCP...`);
    const result = await mcpClient.callTool({ name: toolCall.function.name, arguments: args });
    const resultText = result.content.map(b => b.text).join('\n');
    console.log(`   resultado: ${resultText.replace(/\n/g, ' | ')}`);
    messages.push({ role: 'tool', tool_call_id: toolCall.id, content: resultText });
  }
}

await mcpClient.close();
