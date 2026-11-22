# AGENTS.md — Instrucciones para Agentes de IA en Desktop Preview Studio

Este archivo define las reglas operativas para cualquier agente de IA que trabaje sobre este repositorio (arquitectura, código, documentación o pruebas) y alinea el desarrollo con la especificación del **AI Design Agent** del producto.

## 1. Principios fundamentales

1. **No inventes requisitos.** Consulta `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN_SYSTEM.md` y `docs/AI_AGENT.md` antes de proponer o implementar cambios.
2. **No elimines funcionalidades previstas.** Mantén siempre el soporte para simulación real de viewport desktop, importación, vista previa aislada, comparación A/B y preservación de funcionalidades.
3. **Prioriza TypeScript estricto, código limpio, accesibilidad y rendimiento móvil (Android).**
4. **Arquitectura sencilla y modular.** Separa UI, estado del proyecto, renderizado aislado de preview y comunicación con IA.
5. **Solicita aprobación antes de decisiones arquitectónicas importantes** (proveedor/modelo IA, backend, persistencia, permisos de sandbox, importación ZIP o cambios destructivos).

## 2. Convenciones de código y estructura

- **Lenguaje:** TypeScript (`strict: true`, sin `any` implícitos ni aserciones inseguras).
- **UI:** React funcional con hooks + Tailwind CSS (`@import "tailwindcss";` en `src/index.css`). Evita estilos en línea salvo donde sea estrictamente necesario (por ejemplo, escalado dinámico calculado del contenedor del viewport desktop).
- **Organización de carpetas:**
  - `src/app/`: punto de entrada, layout principal y gestión de orientación (`portrait` / `landscape`).
  - `src/components/`: componentes de interfaz reutilizables y contenedores visuales de Studio.
  - `src/features/preview/`: lógica de viewport presets (`1280`, `1366`, `1440`, `1920`), zoom (`25`, `50`, `75`, `100`, `fit`), scroll y fullscreen.
  - `src/features/projects/`: modelo de proyecto, importación HTML/ZIP/URL y persistencia.
  - `src/features/versions/`: gestión independiente de variantes A/B, duplicación, cambio y comparación.
  - `src/features/ai/`: cliente del agente, construcción de prompts, aplicación estructurada de patches/diffs y resumen de cambios.
  - `src/services/`: adaptadores de almacenamiento, lectura/importación de archivos y comunicación con el backend/proxy de IA.
  - `src/types/`: tipos compartidos del dominio (`StudioProject`, `DesignVersion`, `ProjectFile`, etc.).
  - `src/utils/`: utilidades puras y helpers sin efectos secundarios.

## 3. Reglas obligatorias de seguridad y aislamiento

- **Nunca expongas claves API privadas, tokens ni credenciales en el frontend.** Toda llamada a proveedores de IA debe pasar por un backend o proxy seguro.
- **Aislamiento estricto de la preview:** el código HTML/CSS/JS importado o generado por IA debe ejecutarse dentro de un `iframe` con `sandbox` de privilegios mínimos, separado del estado y origen de Studio.
- **Trata URLs, HTML y archivos ZIP externos como entrada no confiable.** Valida rutas, tamaños y tipos antes de procesarlos.
- **Informa claramente al usuario** qué contenido se envía al proveedor de IA y qué restricciones aplican (por ejemplo, sitios bloqueados por `X-Frame-Options`, CSP o CORS).

## 4. Reglas del flujo de edición asistida por IA (resumen de `docs/AI_AGENT.md`)

- **Preserva la funcionalidad existente:** no elimines botones, enlaces, formularios, validaciones, navegación ni lógica JS sin autorización explícita.
- **Edita lo mínimo necesario:** aplica cambios localizados (patches/diffs o archivos específicos) en lugar de regenerar el proyecto completo.
- **Aislamiento A/B:** modifica únicamente la variante indicada (`A` o `B`, o la activa informándolo). Nunca modifiques ambas simultáneamente sin petición explícita.
- **Confirmación previa:** antes de cambios destructivos (eliminar secciones, reemplazar páginas completas o alterar lógica crítica), explica el riesgo y pide confirmación.
- **Verificación honesta:** no afirmes que algo fue probado si no se ejecutó una comprobación real.

## 5. Verificación requerida antes de finalizar cambios

1. Ejecutar `npm run lint` (`tsc --noEmit`) sin errores.
2. Ejecutar `npm run build` (`vite build`) sin errores.
3. Cuando exista UI implementada, verificar comportamiento en viewport móvil Android (orientación `portrait` y `landscape`) y áreas táctiles mínimas (`44 × 44 px`).
