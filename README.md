# Desktop Preview Studio

Aplicación web **mobile-first** en español (`lang="es"`), optimizada para Android y conforme a **WCAG 2.2 AA**, orientada a crear, editar e inspeccionar proyectos web —enfocados inicialmente en **landing pages**— con dimensiones reales de escritorio (`1280`, `1366`, `1440` y `1920 px`) desde un teléfono móvil o computadora.

> **Estado actual del proyecto:** La **Versión B** (`/version-b.html`) y el backend inicial (`server.ts` y `server/`) ya se encuentran operativos en fase de **consolidación (Fase 1)** con simulador desktop, layout simultáneo, IndexedDB (SHA-256), comparación A/B, Unified Diff, imágenes de referencia y búsqueda web. Las capacidades ampliadas de planificación en blanco, Sitemap/Wireframe, multimodalidad completa, Nano Banana, nuevos frameworks, Supabase, GitHub e integraciones externas corresponden a las **Fases 2 a 10** de [`docs/ROADMAP.md`](./docs/ROADMAP.md).

---

## Qué existe hoy en la aplicación (Versión B y `server/`)

- **Distribución mobile-first sin ocultamiento en móvil vertical:** en móvil vertical (`< 1024 px`, `portrait`), la **vista previa permanece arriba y el chat debajo, ambos visibles simultáneamente** (sin pestañas para alternar entre Chat y Preview). En móvil horizontal y escritorio (`>= 1024 px`), el chat y la vista previa se muestran lado a lado con divisor ajustable.
- **Simulador de escritorio aislado:** anchos CSS reales (`1280`, `1366`, `1440`, `1920 px`), escala automática `Fit`, zoom (`25 %`, `50 %`, `75 %`, `100 %`), 7 controles de scroll (`arriba`, `abajo`, `arrastre`, `inicio`, `final`, `reinicio`, `porcentaje`), modo limpio, pantalla completa con salida accesible, `iframe` con `sandbox="allow-scripts"` y protocolo **`postMessage` cerrado**.
- **Proyectos estáticos y URLs externas:** importación y edición de proyectos **HTML, CSS y JavaScript**, exportación **ZIP**, política de recursos externos (locales prioritarios, imágenes/fuentes HTTPS, CSS en lista blanca y JS externo bloqueado salvo autorización) y visualización de URLs externas en modo solo lectura.
- **Persistencia local deduplicada:** **IndexedDB** hasta **50 MB** por proyecto (aviso a **40 MB**), deduplicación por **SHA-256** con referencias compartidas a `Blob`s y hasta **20 checkpoints** independientes por variante (**Diseño A** y **Diseño B**).
- **Agente IA y Unified Diff:** backend **Node.js + Express + TypeScript** (`GEMINI_API_KEY` exclusiva en servidor, *rate limits*, topes de tokens y cuota diaria `500.000` con aviso `80 %` y bloqueo `100 %`), modelos configurados actualmente en servidor (`gemini-4-hydrogen` principal, `gemini-3.1-flash-lite` primer respaldo y `gemini-3.6-flash` segundo respaldo, sujetos a validación/cuota del entorno), adjuntos de imágenes de referencia, búsqueda web opcional, revisión previa de **Unified Diff**, validación en copia temporal y detector de modificaciones destructivas.

---

## Evolución planificada (Fases 2 a 10)

- **Creación desde cero y planificación guiada:** inicio con vista previa completamente en blanco, entrevista conversacional, **Sitemap** con aprobación independiente y **Wireframe** opcional con aprobación independiente.
- **Agente multimodal y generación visual:** soporte ampliado para texto, imágenes, archivos, audio y vídeo, e integración con **Nano Banana mediante Gemini** para fotografías, ilustraciones, logotipos, identidad visual y edición de imágenes *(pendiente de validación de modelo y cuota)*.
- **Nuevas tecnologías y frameworks:** soporte progresivo para **TypeScript, React, Next.js y frameworks compatibles**, manteniendo inicialmente el enfoque en landing pages.
- **Persistencia híbrida y gestión local/GitHub:** sincronización **IndexedDB + Supabase PostgreSQL + Supabase Storage + backend Node.js** (uso personal inicial sin registro público), gestión de carpetas locales (con alternativas en navegadores móviles ante limitaciones de File System Access API) e integración bidireccional con **GitHub** con detección de conflictos y confirmación antes de sobrescribir.
- **Dependencias e integraciones externas:** recomendación, instalación y configuración de dependencias e integraciones (**SEO, correo electrónico, RRSS, CRM, APIs externas**) siempre bajo aprobación humana explícita.

---

## Stack actual

- **Frontend:** React 19 + TypeScript (`strict`) + Vite 6 + Tailwind CSS v4 + `@fontsource/inter` + `fflate`
- **Backend:** Node.js + Express 5 + TypeScript (`tsx` en desarrollo)
- **IA configurada actualmente:** `@google/genai` (`gemini-4-hydrogen` / `gemini-3.1-flash-lite` / `gemini-3.6-flash`, configurables vía entorno)
- **Persistencia actual:** IndexedDB local con deduplicación SHA-256 (`Supabase` planificado en Fase 8)

---

## Instalación y comandos del entorno

### Requisitos previos

- Node.js 22+
- npm

### Comandos

```bash
npm install
npm run dev      # Servidor Express + Vite en http://0.0.0.0:3000
npm run lint     # Verificación TypeScript (tsc --noEmit)
npm run build    # Compilación de producción en dist/
npm start        # Ejecución de producción con node server.ts
```

*(Configura `GEMINI_API_KEY` únicamente en el entorno del servidor; nunca la expongas en el frontend ni uses variables `VITE_*` para secretos).*

---

## Documentación del proyecto (fuentes de verdad)

| Documento | Alcance |
| :--- | :--- |
| [`AGENTS.md`](./AGENTS.md) | Instrucciones y resumen operativo para agentes de IA |
| [`docs/PRD.md`](./docs/PRD.md) | Requisitos funcionales, estado actual vs. futuro y criterios de aceptación |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Módulos actuales, arquitectura híbrida, modelos IA verificados y compatibilidad móvil |
| [`docs/AI_AGENT.md`](./docs/AI_AGENT.md) | Flujo de planificación, Sitemap/Wireframe, multimodalidad, Nano Banana y Unified Diff |
| [`docs/SECURITY.md`](./docs/SECURITY.md) | Aislamiento, API keys, autenticación personal, permisos locales, GitHub y conflictos |
| [`docs/ROADMAP.md`](./docs/ROADMAP.md) | Hoja de ruta priorizada en 10 fases |
| [`docs/DESIGN_SYSTEM.md`](./docs/DESIGN_SYSTEM.md) | Sistema visual, tokens oscuros, `Inter` local y WCAG 2.2 AA *(referencia de diseño base)* |
| [`docs/CONTRIBUTING.md`](./docs/CONTRIBUTING.md) | Convenciones de código, capas, rendimiento y Git *(referencia de desarrollo)* |