import 'dotenv/config';
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import OpenAI from 'openai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const llm = new OpenAI({ apiKey: process.env.NVIDIA_API_KEY, baseURL: 'https://integrate.api.nvidia.com/v1' });

// 1. Cliente MCP: se conecta al servidor de documentos (subproceso, transporte stdio)
const transport = new StdioClientTransport({ command: process.execPath, args: ['mcp_server.mjs'] });
const mcpClient = new Client({ name: 'documentos-chatbot', version: '1.0.0' });
await mcpClient.connect(transport);

// 2. Pedimos al servidor MCP su lista de herramientas y la convertimos al formato que espera el LLM
const { tools: mcpTools } = await mcpClient.listTools();
const llmTools = mcpTools.map(t => ({
  type: 'function',
  function: { name: t.name, description: t.description, parameters: t.inputSchema }
}));

// 2b. Lo mismo con los prompts predefinidos del servidor, para el modo "/comando"
const { prompts: mcpPrompts } = await mcpClient.listPrompts();

console.log(`Conectado al servidor MCP. Herramientas disponibles: ${mcpTools.map(t => t.name).join(', ')}`);
console.log(`Prompts disponibles con "/": ${mcpPrompts.map(p => p.name).join(', ')}\n`);

const messages = [
  { role: 'system', content: 'Ayudas al usuario a leer y editar documentos usando las herramientas disponibles. Usa list_documents si no sabes qué documentos existen.' }
];

const rl = readline.createInterface({ input: stdin, output: stdout });

/** Maneja "/nombre_prompt" — pregunta los argumentos que falten y pide el prompt interpolado al servidor MCP */
async function handleSlashCommand(input) {
  const [cmd, ...rest] = input.slice(1).trim().split(/\s+/);
  const prompt = mcpPrompts.find(p => p.name === cmd);

  if (!prompt) {
    console.log(`No existe el prompt "${cmd}". Disponibles: ${mcpPrompts.map(p => p.name).join(', ')}`);
    return null;
  }

  const args = {};
  for (const argDef of prompt.arguments || []) {
    const inline = rest.find(r => r.startsWith(`${argDef.name}=`));
    args[argDef.name] = inline
      ? inline.slice(argDef.name.length + 1)
      : await rl.question(`  ${argDef.description || argDef.name}: `);
  }

  const result = await mcpClient.getPrompt({ name: cmd, arguments: args });
  return result.messages.map(m => ({ role: m.role, content: m.content.text }));
}

async function runCompletionLoop() {
  while (true) {
    const response = await llm.chat.completions.create({
      model: NVIDIA_MODEL,
      max_tokens: 1024,
      messages,
      tools: llmTools
    });

    const choice = response.choices[0].message;
    messages.push(choice);

    if (!choice.tool_calls || choice.tool_calls.length === 0) {
      return choice.content;
    }

    // 3. Por cada tool_call que pida el modelo, se lo mandamos al servidor MCP real (CallToolRequest)
    for (const toolCall of choice.tool_calls) {
      const args = JSON.parse(toolCall.function.arguments || '{}');
      console.log(`  🔧 llamando a ${toolCall.function.name}(${JSON.stringify(args)}) vía MCP...`);

      const result = await mcpClient.callTool({ name: toolCall.function.name, arguments: args });
      const resultText = result.content.map(b => b.text).join('\n');

      messages.push({ role: 'tool', tool_call_id: toolCall.id, content: resultText });
    }
  }
}

console.log('Chatbot de documentos listo. Escribe tu pregunta, "/nombre_prompt" para usar un prompt predefinido, o "salir" para terminar.\n');

while (true) {
  const userText = await rl.question('> ');
  const trimmed = userText.trim();
  if (trimmed.toLowerCase() === 'salir') break;

  if (trimmed.startsWith('/')) {
    const promptMessages = await handleSlashCommand(trimmed);
    if (!promptMessages) continue;
    messages.push(...promptMessages);
  } else {
    messages.push({ role: 'user', content: userText });
  }

  const answer = await runCompletionLoop();
  console.log(`\n🤖 ${answer}\n`);
}

rl.close();
await mcpClient.close();
