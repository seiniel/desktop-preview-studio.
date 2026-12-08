# AGENTS.md — Instrucciones para Agentes de IA en Desktop Preview Studio

Este archivo es el punto de entrada operativo para cualquier agente de IA que trabaje en este repositorio. Para evitar duplicidades, cada especificación detallada reside en una única fuente de verdad dentro de `docs/`.

---

## 1. Fuentes de verdad del proyecto

| Tema | Fuente única de verdad |
| :--- | :--- |
| Requisitos funcionales, alcance actual vs. futuro y criterios de aceptación | [`docs/PRD.md`](./docs/PRD.md) |
| Arquitectura técnica actual e híbrida (IndexedDB/Supabase/GitHub), modelos verificados y compatibilidad móvil | [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) |
| Reglas operativas, planificación (Sitemap/Wireframe), multimodalidad, Nano Banana y Unified Diff | [`docs/AI_AGENT.md`](./docs/AI_AGENT.md) |
| Seguridad (`sandbox="allow-scripts"`, `postMessage`, API keys, permisos locales, GitHub y conflictos) | [`docs/SECURITY.md`](./docs/SECURITY.md) |
| Hoja de ruta priorizada en 10 fases y estado del proyecto | [`docs/ROADMAP.md`](./docs/ROADMAP.md) |
| Sistema visual, tokens oscuros, `Inter` local, layout simultáneo y WCAG 2.2 AA | [`docs/DESIGN_SYSTEM.md`](./docs/DESIGN_SYSTEM.md) |
| Convenciones de código, capas y flujo Git | [`docs/CONTRIBUTING.md`](./docs/CONTRIBUTING.md) |

---

## 2. Resumen de decisiones aprobadas

- **Estado real actual (Versión B y `server/`):** ya operan la interfaz en `/version-b.html`, simulador desktop (`1280`–`1920 px`), protocolo `postMessage` cerrado, `iframe` con `sandbox="allow-scripts"`, IndexedDB (límite `50 MB`, aviso `40 MB`, deduplicación SHA-256/`Blob`, `20 checkpoints` por versión), variantes A/B, exportación ZIP, búsqueda web, imágenes de referencia y backend Express (`Node.js + Express + TypeScript`) con Unified Diff y detector destructivo. El cascarón inicial en `src/app/` / `src/components/` no debe modificarse sin indicación explícita.
- **Producto y distribución mobile-first:** interfaz en español (`lang="es"`), **WCAG 2.2 AA**, fuente `Inter` local y `#FF3B3B` únicamente como acento. **En móvil vertical (`< 1024 px`, `portrait`), la vista previa se mantiene en la parte superior y el chat debajo, ambos visibles simultáneamente; no introducir pestañas para alternar entre Chat y Vista previa.** En `< 1024 px`, las variantes A/B usan pestañas dentro de la vista previa; desde `1024 px`, el chat y la vista previa son simultáneos en horizontal con comparación dividida A/B opcional.
- **Modelos de IA verificados:** en el código actual (`server/config.ts` y `.env.example`) están verificados en orden de respaldo los identificadores configurados **`gemini-4-hydrogen`** (`GEMINI_PRIMARY_MODEL`), **`gemini-3.1-flash-lite`** (`GEMINI_FALLBACK_MODEL_1`) y **`gemini-3.6-flash`** (`GEMINI_FALLBACK_MODEL_2`, también usado como respaldo automático si esa variable queda vacía o duplica los anteriores), configurables vía entorno. **No asumir que dichos identificadores son públicos ni estables**; dependen de acceso y cuota del despliegue. **Nano Banana** queda **pendiente de validación** hasta la Fase 6.
- **Creación y planificación futura (Fases 2–4):** al crear proyecto nuevo (Fase 2+), vista previa inicialmente **en blanco**, descubrimiento conversacional, **Sitemap** con **aprobación independiente** y **Wireframes opcionales** con **aprobación independiente**. El usuario conserva siempre la decisión final.
- **Multimodalidad, Nano Banana y frameworks (Fases 5–7):** soporte progresivo para texto, imágenes, archivos, audio, vídeo y referencias visuales; generación/edición visual con **Nano Banana** vía Gemini; evolución progresiva desde HTML/CSS/JS hacia **TypeScript, React, Next.js y compatibles**, manteniendo inicialmente el enfoque en **landing pages**.
- **Persistencia híbrida, archivos locales, GitHub e integraciones (Fases 8–10):** evolución hacia **IndexedDB + Supabase PostgreSQL + Supabase Storage + backend Node.js** (uso personal sin registro público obligatorio), gestión de carpetas locales (documentando limitaciones de **File System Access API** en móviles y sus alternativas), integración bidireccional con **GitHub** (detección de conflictos, comparación previa y confirmación antes de sobrescribir), y gestión de **dependencias** e **integraciones** (SEO, correo, RRSS, CRM, APIs) siempre previa aprobación humana.
- **Seguridad e integridad:** secretos exclusivos en backend, protección de credenciales GitHub/Supabase, validación de dependencias, revisión previa de Unified Diff, confirmación obligatoria ante modificaciones destructivas (`> 30 %`, eliminaciones, configuración/seguridad) o edición **A+B**, y prevención de pérdida de datos mediante checkpoints previos.

---

## 3. Reglas obligatorias de trabajo

1. **Distingue claramente entre lo implementado y lo futuro.** No marques como implementadas las funcionalidades de Fases 2–10 que aún no existen en el código.
2. **No inventes modelos ni disponibilidad.** Cita solo modelos verificados en el código o marcados como pendientes de validación (`Nano Banana`).
3. **Respeta las compuertas humanas.** Nunca omitas aprobaciones para Sitemap, Wireframe, Unified Diff, cambios destructivos, edición A+B, activos generados, dependencias, integraciones o sobrescrituras de sincronización.
4. **Cumple las reglas de capas y seguridad** (`docs/ARCHITECTURE.md`, `docs/SECURITY.md` y `docs/CONTRIBUTING.md`), manteniendo cualquier secreto exclusivamente en servidor.
5. **Verificación honesta:** no afirmes que algo fue probado sin ejecutar comprobaciones reales; en cambios exclusivamente documentales no modifiques código fuente ni dependencias.
