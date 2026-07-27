# Práctica: cliente y servidor MCP (chatbot de documentos)

Proyecto de práctica del curso "Claude con la API" de Anthropic, sección de Model Context Protocol (MCP). Implementa **ambos lados** del protocolo (cliente y servidor) con fines educativos — en un proyecto real normalmente se implementa solo uno de los dos.

## Qué hace

Un chatbot de línea de comandos que lee y edita documentos guardados en memoria, usando el SDK oficial `@modelcontextprotocol/sdk`.

## Arquitectura

- **`mcp_server.mjs`** — servidor MCP con 3 herramientas (`read_document`, `edit_document`, `list_documents`), 2 recursos (`docs://documents` y `docs://documents/{doc_id}`, uno directo y otro con plantilla) y 1 prompt predefinido (`format`, para reformatear un documento a Markdown).
- **`main.mjs`** — cliente MCP interactivo (`npm start`): se conecta al servidor por stdio (subproceso), convierte las herramientas MCP al formato que espera el LLM, y corre un chat con **NVIDIA** (modelo `nemotron`, gratis) que llama a las herramientas reales cuando el modelo lo pide. Soporta además comandos `/nombre_prompt` para usar los prompts predefinidos del servidor.
- **`test-server-only.mjs`** — prueba el protocolo MCP puro, sin ningún LLM de por medio (gratis).
- **`test-resources.mjs`** / **`test-prompt.mjs`** / **`test-mentions.mjs`** — prueban recursos, prompts, y la funcionalidad de @menciones (resolver `@doc_id` como recurso MCP e insertarlo en el mensaje sin gastar una llamada a herramienta).

## Cómo correrlo

```
npm install
npm start
```

Requiere una `NVIDIA_API_KEY` gratuita en un archivo `.env` (ver [build.nvidia.com](https://build.nvidia.com)).

## Probado con éxito

- El modelo llama `list_documents` antes de `read_document` cuando no sabe qué documentos existen, sin que se le diga el orden explícito.
- Antes de editar un documento, lo lee primero para verificar el texto exacto — sin que se le pida.
- Las @menciones (`@notas.md`) resuelven el contenido real vía recurso MCP, sin ciclo de herramientas.
