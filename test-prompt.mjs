import 'dotenv/config';
import OpenAI from 'openai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const llm = new OpenAI({ apiKey: process.env.NVIDIA_API_KEY, baseURL: 'https://integrate.api.nvidia.com/v1' });

const transport = new StdioClientTransport({ command: process.execPath, args: ['mcp_server.mjs'] });
const mcpClient = new Client({ name: 'documentos-prompt-test', version: '1.0.0' });
await mcpClient.connect(transport);

console.log('--- Prompts disponibles ---');
const { prompts } = await mcpClient.listPrompts();
prompts.forEach(p => console.log(`- ${p.name}: ${p.description}`));

console.log('\n--- GetPromptRequest: format(doc_id="plan.md") ---');
const promptResult = await mcpClient.getPrompt({ name: 'format', arguments: { doc_id: 'plan.md' } });
console.log('Mensaje generado por el servidor:\n', promptResult.messages[0].content.text);

// Herramientas disponibles, para que el prompt pueda pedir edit_document de verdad
const { tools: mcpTools } = await mcpClient.listTools();
const llmTools = mcpTools.map(t => ({
  type: 'function',
  function: { name: t.name, description: t.description, parameters: t.inputSchema }
}));

const messages = promptResult.messages.map(m => ({ role: m.role, content: m.content.text }));

console.log('\n--- Usando ese mismo prompt para que NVIDIA reformatee plan.md de verdad ---');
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
    console.log(`🔧 ${toolCall.function.name}(${JSON.stringify(args)})`);
    const result = await mcpClient.callTool({ name: toolCall.function.name, arguments: args });
    const resultText = result.content.map(b => b.text).join('\n');
    messages.push({ role: 'tool', tool_call_id: toolCall.id, content: resultText });
  }
}

console.log('\n--- plan.md después del reformateo ---');
const finalDoc = await mcpClient.callTool({ name: 'read_document', arguments: { doc_id: 'plan.md' } });
console.log(finalDoc.content[0].text);

await mcpClient.close();
