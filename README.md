# Práctica: cliente y servidor MCP (chatbot de documentos)

Proyecto de práctica del curso "Claude con la API" de Anthropic, sección de Model Context Protocol (MCP). Implementa **ambos lados** del protocolo (cliente y servidor) con fines educativos — en un proyecto real normalmente se implementa solo uno de los dos.

## Qué hace

Un chatbot de línea de comandos que lee y edita documentos guardados en memoria, usando el SDK oficial `@modelcontextprotocol/sdk`.

## Arquitectura

- **`mcp_server.mjs`** — servidor MCP con 6 herramientas (`read_document`, `edit_document`, `list_documents`, `summarize_document`, `read_local_file`, `list_roots`, `list_directory`), 2 recursos (`docs://documents` y `docs://documents/{doc_id}`, uno directo y otro con plantilla) y 1 prompt predefinido (`format`, para reformatear un documento a Markdown).
- **`main.mjs`** — cliente MCP interactivo (`npm start`): se conecta al servidor por stdio (subproceso), convierte las herramientas MCP al formato que espera el LLM, y corre un chat con **NVIDIA** (modelo `nemotron`, gratis) que llama a las herramientas reales cuando el modelo lo pide. Soporta además comandos `/nombre_prompt` para usar los prompts predefinidos del servidor.
- **`test-server-only.mjs`** — prueba el protocolo MCP puro, sin ningún LLM de por medio (gratis).
- **`test-resources.mjs`** / **`test-prompt.mjs`** / **`test-mentions.mjs`** — prueban recursos, prompts, y la funcionalidad de @menciones (resolver `@doc_id` como recurso MCP e insertarlo en el mensaje sin gastar una llamada a herramienta).
- **`test-roots.mjs`** — prueba roots de punta a punta y sin LLM (gratis): lee un archivo y lista un directorio dentro del root permitido, y confirma que un acceso fuera del root se rechaza.
- **`test-sampling.mjs`** — prueba sampling contra nuestro propio servidor (gasta una llamada a NVIDIA). `test_everything_sampling.mjs` prueba el mismo contrato de sampling contra el servidor oficial `@modelcontextprotocol/server-everything`, para confirmar que no es algo específico de nuestro servidor.

## Funcionalidad avanzada de MCP

- **Sampling**: el servidor no tiene su propia clave de API — la herramienta `summarize_document` le pide al *cliente* que llame al LLM por él (`server.createMessage`). El cliente decide con qué modelo responder; en `main.mjs` responde con NVIDIA.
- **Roots**: al arrancar el cliente (`node main.mjs <carpeta>`), el usuario decide a qué directorios del disco puede acceder el servidor. Las herramientas `list_roots`, `list_directory` y `read_local_file` respetan ese límite — piden la lista de roots al cliente y rechazan cualquier ruta fuera de ellos.
- **Progreso y logging**: `summarize_document` manda notificaciones de progreso y de log mientras trabaja, que el cliente imprime en tiempo real.

**Transporte HTTP (`mcp_server_http.mjs`)**: la misma idea de sampling pero sobre HTTP en vez de stdio, en 3 modos (`stateful`, `stateless`, `json`) — `http_client_test.mjs` confirma que sampling **falla** en modo stateless/json porque esos modos no mantienen la sesión persistente que el servidor necesita para poder pedirle algo de vuelta al cliente.

## Cómo correrlo

```
npm install
npm start archivos
```

El argumento (`archivos`) es el directorio raíz (root) que le das permiso al servidor de leer — sin él, `main.mjs` no arranca.

Requiere una `NVIDIA_API_KEY` gratuita en un archivo `.env` (ver [build.nvidia.com](https://build.nvidia.com)).

## Probado con éxito

- El modelo llama `list_documents` antes de `read_document` cuando no sabe qué documentos existen, sin que se le diga el orden explícito.
- Antes de editar un documento, lo lee primero para verificar el texto exacto — sin que se le pida.
- Las @menciones (`@notas.md`) resuelven el contenido real vía recurso MCP, sin ciclo de herramientas.
- `test-roots.mjs`: acceso permitido dentro del root, acceso denegado fuera de él (incluyendo un bug real que se encontró y corrigió — `list_directory` no esperaba la promesa de la validación de permisos, así que nunca bloqueaba nada).
- `test-sampling.mjs` y `test_everything_sampling.mjs`: el mismo callback de sampling del cliente funciona igual contra nuestro servidor y contra el servidor oficial "everything".
