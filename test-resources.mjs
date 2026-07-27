import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({ command: process.execPath, args: ['mcp_server.mjs'] });
const client = new Client({ name: 'documentos-client-resources', version: '1.0.0' });
await client.connect(transport);

console.log('--- Recursos directos ---');
const { resources } = await client.listResources();
resources.forEach(r => console.log(`- ${r.uri} (${r.mimeType}): ${r.name}`));

console.log('\n--- Plantillas de recursos ---');
const { resourceTemplates } = await client.listResourceTemplates();
resourceTemplates.forEach(r => console.log(`- ${r.uriTemplate}: ${r.name}`));

console.log('\n--- ReadResourceRequest: docs://documents ---');
const listResult = await client.readResource({ uri: 'docs://documents' });
console.log(listResult.contents[0].text);

console.log('\n--- ReadResourceRequest: docs://documents/notas.md ---');
const docResult = await client.readResource({ uri: 'docs://documents/notas.md' });
console.log(docResult.contents[0].text);

console.log('\n--- ReadResourceRequest con id inválido (esperando error) ---');
try {
  await client.readResource({ uri: 'docs://documents/no_existe.md' });
} catch (error) {
  console.log('Error esperado:', error.message);
}

await client.close();
