import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['mcp_server.mjs']
});

const client = new Client({ name: 'documentos-client-test', version: '1.0.0' });
await client.connect(transport);

console.log('--- ListToolsRequest ---');
const { tools } = await client.listTools();
tools.forEach(t => console.log(`- ${t.name}: ${t.description}`));

console.log('\n--- CallToolRequest: list_documents ---');
const listResult = await client.callTool({ name: 'list_documents', arguments: {} });
console.log(listResult.content[0].text);

console.log('\n--- CallToolRequest: read_document(plan.md) ---');
const readResult = await client.callTool({ name: 'read_document', arguments: { doc_id: 'plan.md' } });
console.log(readResult.content[0].text);

console.log('\n--- CallToolRequest: edit_document(plan.md) ---');
const editResult = await client.callTool({
  name: 'edit_document',
  arguments: { doc_id: 'plan.md', old_str: 'Fase 1: investigar herramientas.', new_str: 'Fase 1: COMPLETADA - herramientas investigadas.' }
});
console.log(editResult.content[0].text);

console.log('\n--- Confirmando el cambio con read_document de nuevo ---');
const readAgain = await client.callTool({ name: 'read_document', arguments: { doc_id: 'plan.md' } });
console.log(readAgain.content[0].text);

await client.close();
