import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Prueba de roots pura, sin LLM de por medio (gratis): confirma que el servidor respeta
// los directorios raíz que el cliente expone, tanto para leer un archivo como para listar un directorio.

const archivosDir = path.resolve('archivos');
const roots = [{ uri: pathToFileURL(archivosDir).href, name: 'archivos' }];

const transport = new StdioClientTransport({ command: process.execPath, args: ['mcp_server.mjs'] });
const client = new Client({ name: 'roots-tester', version: '1.0.0' }, { capabilities: { roots: { listChanged: true } } });
client.setRequestHandler(ListRootsRequestSchema, async () => ({ roots }));

await client.connect(transport);
console.log(`Conectado. Root expuesto: archivos (${archivosDir})\n`);

// 1. list_roots debe devolver el root que expusimos
const rootsResult = await client.callTool({ name: 'list_roots', arguments: {} });
console.log('list_roots ->', rootsResult.content.map(c => c.text).join('\n'));

// 2. list_directory sobre el root permitido debe funcionar
const dirResult = await client.callTool({ name: 'list_directory', arguments: { dir_path: 'archivos' } });
console.log('\nlist_directory("archivos") ->', dirResult.content.map(c => c.text).join('\n'));

// 3. read_local_file sobre un archivo dentro del root debe funcionar
const fileResult = await client.callTool({ name: 'read_local_file', arguments: { file_path: 'archivos/saludo.txt' } });
console.log('\nread_local_file("archivos/saludo.txt") ->', fileResult.content.map(c => c.text).join('\n'));

// 4. read_local_file FUERA del root debe ser rechazado
const deniedFile = await client.callTool({ name: 'read_local_file', arguments: { file_path: 'package.json' } });
console.log('\nread_local_file("package.json", fuera del root) -> isError:', deniedFile.isError, '-', deniedFile.content.map(c => c.text).join('\n'));

// 5. list_directory FUERA del root debe ser rechazado (este era el bug: faltaba un await)
const deniedDir = await client.callTool({ name: 'list_directory', arguments: { dir_path: '.' } });
console.log('\nlist_directory(".", fuera del root) -> isError:', deniedDir.isError, '-', deniedDir.content.map(c => c.text).join('\n'));

const ok = rootsResult.content[0].text.includes('archivos')
  && !dirResult.isError
  && !fileResult.isError
  && deniedFile.isError === true
  && deniedDir.isError === true;

console.log(ok ? '\n✅ Todas las pruebas de roots pasaron.' : '\n❌ Alguna prueba falló.');

await client.close();
process.exit(ok ? 0 : 1);
