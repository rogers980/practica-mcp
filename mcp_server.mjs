import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Documentos guardados en memoria (nada de base de datos, como pide la lección)
const documents = {
  'plan.md': '# Plan del proyecto\n\nFase 1: investigar herramientas.\nFase 2: construir el prototipo.\nFase 3: probarlo con datos reales.',
  'notas.md': '# Notas\n\n- Revisar el bug de process.cwd().\n- Probar NVIDIA como respaldo.\n- Pendiente: resolver el saldo de Anthropic.'
};

const server = new McpServer(
  { name: 'documentos-server', version: '1.0.0' },
  { capabilities: { logging: {} } }
);

// Roots: el SDK no aplica el permiso solo, hay que revisarlo a mano contra los roots que expone el cliente.
// Si la ruta es un archivo, se valida su carpeta contenedora (útil para herramientas que van a escribir un archivo nuevo).
async function isPathAllowed(requestedPath, roots) {
  let resolved = path.resolve(requestedPath);

  try {
    const stats = await stat(resolved);
    if (stats.isFile()) {
      resolved = path.dirname(resolved);
    }
  } catch {
    return false; // la ruta no existe
  }

  return roots.some((root) => {
    const rootDir = fileURLToPath(root.uri);
    const relative = path.relative(rootDir, resolved);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  });
}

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

// Muestreo (sampling): el servidor no tiene clave de API propia, le pide al CLIENTE que llame al LLM por él
server.registerTool(
  'summarize_document',
  {
    title: 'Resumir documento',
    description: 'Genera un resumen breve del documento pidiéndole al cliente que llame a su propio modelo (muestreo/sampling), sin que el servidor necesite clave de API ni pague el costo.',
    inputSchema: { doc_id: z.string().describe('id del documento a resumir') }
  },
  async ({ doc_id }, extra) => {
    const content = documents[doc_id];
    if (!content) {
      return { content: [{ type: 'text', text: `No existe ningún documento con id "${doc_id}".` }], isError: true };
    }

    // Registro de eventos + progreso: opcional, pero mejora mucho la experiencia en operaciones que tardan
    const progressToken = extra._meta?.progressToken;
    const notify = async (progress, message) => {
      await server.server.sendLoggingMessage({ level: 'info', data: message });
      if (progressToken !== undefined) {
        await extra.sendNotification({
          method: 'notifications/progress',
          params: { progressToken, progress, total: 100, message }
        });
      }
    };

    await notify(20, `Leyendo documento "${doc_id}"...`);
    await notify(50, 'Pidiendo resumen al modelo del cliente (sampling)...');

    const result = await server.server.createMessage({
      messages: [
        {
          role: 'user',
          content: { type: 'text', text: `Resume el siguiente documento en 2-3 frases:\n\n${content}` }
        }
      ],
      maxTokens: 500,
      systemPrompt: 'Eres un asistente que resume documentos de forma clara y breve.'
    });

    if (result.content.type !== 'text') {
      return { content: [{ type: 'text', text: 'El muestreo no devolvió texto.' }], isError: true };
    }

    await notify(100, 'Resumen listo.');

    return { content: [{ type: 'text', text: result.content.text }] };
  }
);

// Roots en acción: leer un archivo REAL del disco, solo si cae dentro de un directorio raíz aprobado por el cliente
server.registerTool(
  'read_local_file',
  {
    title: 'Leer archivo local',
    description: 'Lee un archivo del disco, respetando los directorios raíz (roots) que el cliente aprobó. Si el archivo está fuera de esos directorios, se rechaza.',
    inputSchema: { file_path: z.string().describe('ruta del archivo a leer, ej. "archivos/saludo.txt"') }
  },
  async ({ file_path }) => {
    const { roots } = await server.server.listRoots();

    if (!roots || roots.length === 0) {
      return { content: [{ type: 'text', text: 'El cliente no expuso ningún directorio raíz (root). Acceso denegado.' }], isError: true };
    }

    if (!(await isPathAllowed(file_path, roots))) {
      return {
        content: [{
          type: 'text',
          text: `Acceso denegado: "${file_path}" no existe o está fuera de los directorios raíz permitidos (${roots.map(r => r.name || r.uri).join(', ')}).`
        }],
        isError: true
      };
    }

    try {
      const text = await readFile(path.resolve(file_path), 'utf-8');
      return { content: [{ type: 'text', text }] };
    } catch (err) {
      return { content: [{ type: 'text', text: `No se pudo leer "${file_path}": ${err.message}` }], isError: true };
    }
  }
);

// Descubrimiento: para que el LLM resuelva "lee saludo.txt" sin que el usuario dé la ruta completa,
// primero necesita saber a qué directorios tiene acceso.
server.registerTool(
  'list_roots',
  {
    title: 'Listar directorios permitidos',
    description: 'Devuelve los directorios raíz (roots) que el cliente autorizó. Úsala antes de leer un archivo si no sabés en qué carpeta está.',
    inputSchema: {}
  },
  async () => {
    const { roots } = await server.server.listRoots();
    if (!roots || roots.length === 0) {
      return { content: [{ type: 'text', text: 'El cliente no expuso ningún directorio raíz.' }] };
    }
    const text = roots.map(r => `- ${r.name || '(sin nombre)'}: ${r.uri}`).join('\n');
    return { content: [{ type: 'text', text }] };
  }
);

// Y luego explorar un directorio permitido, para encontrar el archivo exacto antes de leerlo
server.registerTool(
  'list_directory',
  {
    title: 'Listar contenido de un directorio',
    description: 'Lista los archivos y carpetas dentro de un directorio, siempre que caiga dentro de un root permitido.',
    inputSchema: { dir_path: z.string().describe('ruta del directorio a explorar, ej. "archivos"') }
  },
  async ({ dir_path }) => {
    const { roots } = await server.server.listRoots();

    if (!roots || roots.length === 0 || !(await isPathAllowed(dir_path, roots))) {
      return {
        content: [{ type: 'text', text: `Acceso denegado: "${dir_path}" está fuera de los directorios raíz permitidos.` }],
        isError: true
      };
    }

    try {
      const entries = await readdir(path.resolve(dir_path), { withFileTypes: true });
      const text = entries.map(e => e.isDirectory() ? `${e.name}/` : e.name).join('\n') || '(vacío)';
      return { content: [{ type: 'text', text }] };
    } catch (err) {
      return { content: [{ type: 'text', text: `No se pudo listar "${dir_path}": ${err.message}` }], isError: true };
    }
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
