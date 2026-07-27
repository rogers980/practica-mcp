import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

// Documentos guardados en memoria (nada de base de datos, como pide la lección)
const documents = {
  'plan.md': '# Plan del proyecto\n\nFase 1: investigar herramientas.\nFase 2: construir el prototipo.\nFase 3: probarlo con datos reales.',
  'notas.md': '# Notas\n\n- Revisar el bug de process.cwd().\n- Probar NVIDIA como respaldo.\n- Pendiente: resolver el saldo de Anthropic.'
};

const server = new McpServer({ name: 'documentos-server', version: '1.0.0' });

server.registerTool(
  'read_document',
  {
    title: 'Leer documento',
    description: 'Lee el contenido completo de un documento guardado, dado su id (nombre de archivo).',
    inputSchema: { doc_id: z.string().describe('id del documento, ej. "plan.md"') }
  },
  async ({ doc_id }) => {
    const content = documents[doc_id];
    if (!content) {
      return { content: [{ type: 'text', text: `No existe ningún documento con id "${doc_id}". Documentos disponibles: ${Object.keys(documents).join(', ')}` }], isError: true };
    }
    return { content: [{ type: 'text', text: content }] };
  }
);

server.registerTool(
  'edit_document',
  {
    title: 'Editar documento',
    description: 'Reemplaza un fragmento de texto exacto dentro de un documento existente por uno nuevo.',
    inputSchema: {
      doc_id: z.string().describe('id del documento a editar'),
      old_str: z.string().describe('texto exacto a reemplazar'),
      new_str: z.string().describe('texto nuevo')
    }
  },
  async ({ doc_id, old_str, new_str }) => {
    const content = documents[doc_id];
    if (!content) {
      return { content: [{ type: 'text', text: `No existe ningún documento con id "${doc_id}".` }], isError: true };
    }
    if (!content.includes(old_str)) {
      return { content: [{ type: 'text', text: `El texto "${old_str}" no se encontró en "${doc_id}". No se hizo ningún cambio.` }], isError: true };
    }
    documents[doc_id] = content.replace(old_str, new_str);
    return { content: [{ type: 'text', text: `Documento "${doc_id}" actualizado correctamente.` }] };
  }
);

server.registerTool(
  'list_documents',
  {
    title: 'Listar documentos',
    description: 'Devuelve la lista de ids de todos los documentos disponibles.',
    inputSchema: {}
  },
  async () => {
    return { content: [{ type: 'text', text: Object.keys(documents).join(', ') }] };
  }
);

// Recurso directo: lista estática de documentos (equivalente a docs://documents de la lección)
server.registerResource(
  'documents-list',
  'docs://documents',
  { title: 'Lista de documentos', mimeType: 'application/json' },
  async (uri) => ({
    contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(Object.keys(documents)) }]
  })
);

// Recurso con plantilla: contenido de un documento específico (docs://documents/{doc_id})
server.registerResource(
  'document',
  new ResourceTemplate('docs://documents/{doc_id}', { list: undefined }),
  { title: 'Documento', mimeType: 'text/plain' },
  async (uri, { doc_id }) => {
    const content = documents[doc_id];
    if (!content) {
      throw new Error(`No existe ningún documento con id "${doc_id}"`);
    }
    return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: content }] };
  }
);

// Prompt: plantilla de alta calidad, ya escrita y probada por el servidor, en vez de que el usuario la invente
server.registerPrompt(
  'format',
  {
    title: 'Formatear documento',
    description: 'Reescribe el contenido del documento en formato Markdown.',
    argsSchema: { doc_id: z.string().describe('Id del documento a formatear') }
  },
  ({ doc_id }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Tu objetivo es reformatear un documento para que esté escrito con sintaxis Markdown.

El id del documento que necesitas reformatear es:

${doc_id}

Agrega encabezados, viñetas, tablas, etc. según sea necesario. Siéntete libre de agregar formato extra.
Usa la herramienta 'edit_document' para editar el documento. Después de reformatearlo, confirma con una frase corta.`
        }
      }
    ]
  })
);

const transport = new StdioServerTransport();
await server.connect(transport);
