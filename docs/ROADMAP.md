# ROADMAP.md — Hoja de Ruta y Fases de Desarrollo

Fuente única de verdad de la secuencia incremental de entrega de **Desktop Preview Studio**. El alcance funcional reside en [`docs/PRD.md`](./PRD.md) y la arquitectura técnica en [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md).

> **Estado actual realista del repositorio:** la **Versión B** (`/version-b.html`) y el backend inicial en `server/` ya implementan la base funcional de la plataforma (simulador desktop, vista previa arriba y chat debajo simultáneos en móvil vertical, `postMessage` cerrado, IndexedDB con deduplicación SHA-256 y 20 checkpoints, comparación A/B, exportación ZIP, integración Gemini con modelos configurados `gemini-4-hydrogen` / `gemini-3.1-flash-lite` / `gemini-3.6-flash`, Unified Diff, detector destructivo, imágenes de referencia y búsqueda web).  
> La hoja de ruta siguiente organiza la **consolidación actual y las nuevas capacidades en 10 fases priorizadas**, sin asumir implementación inmediata de todas ellas.

---

## Fase 1: Consolidación de la versión B *(En curso / prioridad inmediata)*

*Depende de: base actual implementada en `src/version-b/` y `server/`.*

- Estabilizar y pulir la **Versión B** como experiencia principal en móvil Android (`portrait` y `landscape`) y escritorio (`>= 1024 px`).
- Garantizar en **móvil vertical (`portrait`)** la disposición simultánea **vista previa arriba y chat debajo**, sin pestañas para alternar entre Chat y Preview.
- Refinar la presentación móvil del visor **Unified Diff**, accesibilidad **WCAG 2.2 AA**, manejo de errores temporales de modelos IA y cierre limpio de diferencias pendientes respecto al cascarón heredado.

---

## Fase 2: Creación y gestión de proyectos *(Planificada)*

*Depende de: Fase 1.*

- Al crear un proyecto nuevo, iniciar con **vista previa completamente en blanco** (eliminando la carga automática de plantillas de ejemplo al crear proyectos nuevos).
- Mejorar creación, renombrado, duplicación, apertura y eliminación de proyectos locales, diferenciando claramente proyectos en blanco, estáticos importados y URLs externas de solo visualización.

---

## Fase 3: Planificación mediante IA *(Planificada)*

*Depende de: Fase 2.*

- Incorporar flujo conversacional de descubrimiento inicial donde el agente recopila información estructurada del proyecto mediante preguntas breves (objetivo, público, propuesta de valor, secciones, estilo y requisitos, enfocado inicialmente en **landing pages**).
- Guardar el resumen de requisitos del proyecto como artefacto estructurado editable por el usuario antes de pasar a estructura o código.

---

## Fase 4: Sitemap y Wireframe *(Planificada)*

*Depende de: Fase 3.*

- **Generación de Sitemap:** construir propuesta visual/estructurada de páginas y secciones a partir del plan conversacional, con **aprobación independiente del usuario**.
- **Generación opcional de Wireframes:** generar estructura visual de bloques/secciones cuando el usuario la solicite u opte por ella, con **aprobación independiente del usuario**.
- Garantizar que el usuario conserve siempre la decisión final y pueda aprobar, ajustar o descartar cada etapa antes de generar código real.

---

## Fase 5: Agente multimodal *(Planificada)*

*Depende de: Fase 1 y Fase 3.*

- Ampliar las entradas del chat más allá de texto e imágenes de referencia actuales para soportar progresivamente:
  - **archivos** adjuntos relevantes al proyecto,
  - **audio** (notas de voz / especificaciones dictadas),
  - **vídeo** (referencias visuales o de interacción),
  - **análisis estructurado de referencias visuales** (paleta, tipografía, jerarquía y composición).
- Validar tipos MIME, firmas binarias y límites de tamaño/tokens antes de procesar en backend.

---

## Fase 6: Generación visual con Nano Banana *(Planificada)*

*Depende de: Fase 1 y validación previa de acceso/cuota.*

- **Validación obligatoria al iniciar la fase:** verificar el identificador exacto del modelo, capacidades y cuotas de **Nano Banana mediante Gemini** (actualmente pendiente de validación).
- Implementar generación y edición visual desde el backend para:
  - **fotografías**,
  - **ilustraciones**,
  - **logotipos**,
  - **identidad visual**,
  - **edición de imágenes** existentes.
- Exigir aprobación del usuario antes de insertar activos en el proyecto y almacenarlos deduplicados por SHA-256.

---

## Fase 7: Nuevas tecnologías y frameworks *(Planificada)*

*Depende de: Fases 1, 2 y 4.*

- Soportar progresivamente más allá de **HTML, CSS y JavaScript**:
  - **TypeScript**,
  - **React**,
  - **Next.js**,
  - **otros frameworks compatibles**.
- Mantener inicialmente el foco principal en **landing pages**, incorporando un pipeline controlado de compilación/preview que preserve el aislamiento frente a Studio.

---

## Fase 8: Supabase y sincronización híbrida *(Planificada)*

*Depende de: Fases 2 y 4.*

- Implementar arquitectura de persistencia híbrida:
  - **IndexedDB** para caché y trabajo local inmediato,
  - **Supabase PostgreSQL** para proyectos, versiones, sitemaps, wireframes e historial,
  - **Supabase Storage** para archivos y activos multimedia,
  - **Backend Node.js** para operaciones sensibles, autenticación personal (sin registro público obligatorio) y sincronización.
- Incorporar respaldos/checkpoints previos y detección básica de desincronización local ↔ nube.

---

## Fase 9: GitHub y gestión local avanzada *(Planificada)*

*Depende de: Fase 7 y Fase 8.*

- **Gestión de carpetas locales:** crear proyectos como carpetas locales, abrir proyectos existentes, leer/modificar archivos y guardar localmente.
  - Implementar **File System Access API** en navegadores de escritorio compatibles y **alternativas obligatorias para navegadores móviles** (selector de archivos/carpetas compatible, IndexedDB, ZIP y sincronización vía backend Node.js/GitHub) ante las limitaciones de dicha API en móvil.
- **Integración con GitHub:**
  - conectar repositorios existentes y crear nuevos repositorios,
  - realizar **commits y push**, y consultar historial,
  - **sincronización bidireccional** entre carpeta local y GitHub,
  - **detección de conflictos**, **comparación de cambios antes de sincronizar** y **confirmación explícita antes de sobrescribir archivos**.

---

## Fase 10: Integraciones externas y dependencias *(Planificada)*

*Depende de: Fases 7, 8 y 9.*

- **Gestión de dependencias:** permitir que el agente detecte necesidades, recomiende paquetes e **instale o configure dependencias previa aprobación explícita**, con validación de seguridad.
- **Integraciones externas:** asistentes y conectores seguros en backend Node.js para **SEO**, **correo electrónico**, **redes sociales**, **CRM** y **APIs externas**. El agente recomienda opciones y arquitectura, pero **requiere aprobación explícita antes de ejecutar cambios o activar credenciales**.
