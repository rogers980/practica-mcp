import 'dotenv/config';
import OpenAI from 'openai';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const llm = new OpenAI({ apiKey: process.env.NVIDIA_API_KEY, baseURL: 'https://integrate.api.nvidia.com/v1' });

const transport = new StdioClientTransport({ command: process.execPath, args: ['mcp_server.mjs'] });
const mcpClient = new Client({ name: 'documentos-mentions', version: '1.0.0' });
await mcpClient.connect(transport);

/** Lee un recurso MCP y lo parsea según su mimeType (igual que la lección) */
async function readResourceContent(uri) {
  const result = await mcpClient.readResource({ uri });
  const resource = result.contents[0];
  if (resource.mimeType === 'application/json') {
    return JSON.parse(resource.text);
  }
  return resource.text;
}

/** Busca @doc_id en el texto del usuario y mete el contenido real del documento en el mensaje */
async function expandMentions(userText) {
  const mentionPattern = /@([\w.-]+)/g;
  const mentions = [...userText.matchAll(mentionPattern)].map(m => m[1]);

  if (mentions.length === 0) return userText;

  let expanded = userText;
  for (const docId of mentions) {
    console.log(`  📎 Resolviendo @${docId} como recurso MCP (docs://documents/${docId}), sin usar herramientas...`);
    try {
      const content = await readResourceContent(`docs://documents/${docId}`);
      expanded += `\n\n<documento id="${docId}">\n${content}\n</documento>`;
    } catch (error) {
      expanded += `\n\n(No se pudo cargar @${docId}: ${error.message})`;
    }
  }
  return expanded;
}

const rawInput = process.argv.slice(2).join(' ') || '¿Qué dice @notas.md?';
console.log(`👤 Usuario escribió: "${rawInput}"\n`);

const expandedMessage = await expandMentions(rawInput);

const response = await llm.chat.completions.create({
  model: NVIDIA_MODEL,
  max_tokens: 500,
  messages: [
    { role: 'system', content: 'Responde la pregunta del usuario basándote en el contenido de los documentos que te haya incluido.' },
    { role: 'user', content: expandedMessage }
  ]
});

console.log('\n🤖 Respuesta:', response.choices[0].message.content);

await mcpClient.close();
