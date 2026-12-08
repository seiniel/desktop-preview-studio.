# PRD — Desktop Preview Studio

**Versión:** 2.0  
**Estado:** Versión B funcional (fases base implementadas) + hoja de ruta ampliada en 10 fases  
**Plataforma objetivo:** Aplicación web **mobile-first** en español (`lang="es"`), optimizada para Android, conforme a **WCAG 2.2 AA**  
**Usuario principal:** Creador o desarrollador web que diseña y revisa proyectos desktop desde un teléfono móvil (uso personal inicial, sin registro público obligatorio)

---

## 1. Resumen del producto

Desktop Preview Studio es una aplicación web **mobile-first** con interfaz conversacional y vista previa simultánea que permite planificar, construir, editar e inspeccionar proyectos web con dimensiones reales de escritorio (`1280`, `1366`, `1440` y `1920 px`) desde un teléfono Android o escritorio.

El producto se enfoca inicialmente en **landing pages** y combina un simulador de viewport desktop aislado, comparación de variantes independientes (**Diseño A** y **Diseño B**), persistencia local en **IndexedDB**, un backend propio en **Node.js + Express + TypeScript** conectado a **Gemini API** y edición controlada mediante **Unified Diff**.

Sobre esa base ya operativa en **Versión B**, el producto evoluciona hacia un flujo guiado desde **vista previa completamente en blanco** con descubrimiento conversacional, **Sitemap** y **Wireframes** con aprobación independiente, **agente multimodal** (texto, imágenes, archivos, audio, vídeo y referencias visuales), **generación visual con Nano Banana**, soporte progresivo para **TypeScript, React, Next.js y frameworks compatibles**, **persistencia híbrida (IndexedDB + Supabase)**, **gestión de carpetas locales e integración bidireccional con GitHub**, así como **gestión de dependencias e integraciones externas** bajo aprobación humana explícita.

---

## 2. Estado actual implementado vs. funcionalidades futuras

Para evitar ambigüedades entre lo ya disponible en el repositorio y la evolución planificada, el producto distingue dos niveles:

### 2.1 Implementado actualmente (Versión B y `server/`)
- **Interfaz mobile-first (`lang="es"`):** vista previa arriba y chat debajo visibles simultáneamente en móvil vertical (`portrait`), chat lateral en móvil horizontal (`landscape`) y en escritorio (`>= 1024 px`) con divisor ajustable. Fuente `Inter` local (`@fontsource/inter`) y acento `#FF3B3B`.
- **Simulador desktop y vista previa aislada:** anchos CSS reales (`1280`, `1366`, `1440`, `1920 px`), `Fit` y zoom (`25 %`, `50 %`, `75 %`, `100 %`), los 7 controles de scroll, modo limpio, pantalla completa con salida accesible, `iframe` con `sandbox="allow-scripts"` y protocolo `postMessage` cerrado.
- **Proyectos estáticos y exportación:** importación de proyectos **HTML, CSS y JavaScript**, carga de **URLs externas** en modo solo visualización y exportación de variantes en **ZIP** (`fflate`).
- **Persistencia local deduplicada:** **IndexedDB** con deduplicación por **SHA-256** y referencias compartidas a `Blob`s, límite `50 MB` por proyecto (aviso a `40 MB`) y hasta `20 checkpoints` por variante.
- **Variantes A/B:** gestión aislada de **Diseño A** y **Diseño B**, duplicación independiente, pestañas A/B en `< 1024 px` y comparación dividida en `>= 1024 px`.
- **Agente IA y seguridad en servidor:** backend **Node.js + Express + TypeScript** con `GEMINI_API_KEY` exclusiva en servidor, modelos configurados en código (`gemini-4-hydrogen`, `gemini-3.1-flash-lite` y `gemini-3.6-flash`), *rate limit* (`10 req/min/IP`, `100 req/día/IP`), topes de tokens (`20.000` entrada / `8.000` salida), cuota global (`500.000` tokens/día con aviso `80 %` y bloqueo `100 %`), adjuntos de hasta 3 imágenes de referencia, búsqueda web opcional en el chat, **Unified Diff** revisable antes de aplicar, validación sobre copia temporal con botón de regeneración y detector de modificaciones destructivas.

### 2.2 Funcionalidades futuras planificadas (Fases 1 a 10)
- Consolidación final de Versión B (estabilidad móvil, accesibilidad y visor Unified Diff en `portrait`).
- Creación de proyectos con **vista previa completamente en blanco** al inicio.
- **Planificación conversacional** (recopilación de información del proyecto y landing page).
- Generación de **Sitemap** (con aprobación independiente) y **Wireframes opcionales** (con aprobación independiente).
- **Agente multimodal completo** (archivos adicionales, audio, vídeo y análisis avanzado de referencias visuales).
- **Generación y edición visual con Nano Banana mediante Gemini** (fotografías, ilustraciones, logotipos, identidad visual y edición de imágenes; pendiente de validación de modelo y cuota).
- Soporte progresivo para **TypeScript, React, Next.js y otros frameworks compatibles**.
- **Persistencia híbrida** con **Supabase PostgreSQL**, **Supabase Storage** y sincronización vía backend **Node.js**.
- **Gestión avanzada de carpetas locales** (considerando restricciones móviles de File System Access API) e **integración bidireccional con GitHub** (repositorios, commits, push, historial, comparación de cambios, detección de conflictos y confirmación antes de sobrescribir).
- **Gestión de dependencias** e **integraciones externas** (SEO, correo electrónico, redes sociales, CRM y APIs externas) siempre con aprobación previa del usuario.

---

## 3. Problema y objetivos

### Problema
Diseñar, revisar y mantener landing pages o aplicaciones web desde un teléfono móvil presenta tres fricciones principales: los navegadores móviles adaptan las páginas a pantallas estrechas en lugar de mostrar dimensiones desktop reales; alternar entre editor, archivos, terminal y vista previa es lento en pantallas pequeñas; y las herramientas generativas sin control suelen sobrescribir código, romper diseño o introducir dependencias sin supervisión.

### Objetivos
- Simular con precisión un viewport desktop real (`1280`–`1920 px`) manteniendo simultáneamente visibles vista previa y chat en móvil vertical.
- Guiar la creación de proyectos desde un lienzo en blanco mediante entrevista conversacional, **Sitemap** aprobado por separado y **Wireframe** opcional aprobado por separado.
- Mantener al usuario como **autoridad final** en toda decisión arquitectónica, visual, de código, dependencias, integraciones o sincronización.
- Proteger secretos, sistema de archivos local, repositorios e historial mediante validación previa, confirmaciones explícitas y arquitectura híbrida segura.

---

## 4. Requisitos funcionales detallados

### 4.1 Distribución responsive y simulador desktop (vigente)
- **Móvil vertical (`< 1024 px`, `portrait`):** **vista previa en la parte superior y chat debajo, ambos visibles simultáneamente**. **No** se introducen pestañas para alternar entre Chat y Vista previa.
- **Móvil horizontal (`< 1024 px`, `landscape`) y escritorio (`>= 1024 px`):** panel de chat lateral y vista previa a la derecha con divisor redimensionable; en escritorio la comparación **A/B** puede mostrarse dividida lado a lado, mientras en `< 1024 px` las variantes A/B alternan mediante pestañas dentro de la vista previa.
- **Presets y controles:** anchos CSS reales `1280`, `1366`, `1440` y `1920 px`; zoom `25 %`, `50 %`, `75 %`, `100 %` y `Fit`; 7 controles de scroll (`arriba`, `abajo`, `arrastre`, `inicio`, `final`, `reinicio`, `porcentaje`); modo limpio y pantalla completa con salida accesible.
- **Orientación:** adaptación automática a `portrait` / `landscape` sin depender exclusivamente de Screen Orientation API.

### 4.2 Creación y planificación guiada (Fases 2, 3 y 4)
- **Inicio en blanco:** al crear un proyecto nuevo, la vista previa debe iniciar **completamente en blanco** (sin rellenar con contenido de demostración ni generar código unilateralmente).
- **Descubrimiento conversacional (Fase 3):** el agente recopila mediante conversación objetivos del sitio, público, propuesta de valor, secciones, tono, referencias y necesidades técnicas (enfocado inicialmente en **landing pages**).
- **Sitemap (Fase 4):** generación estructurada de páginas, secciones y jerarquía de contenidos. Exige **aprobación independiente del usuario** antes de pasar a wireframe o implementación.
- **Wireframes opcionales (Fase 4):** generación opcional de estructura visual de bloques, jerarquía y flujos sin estilo definitivo. Exige **aprobación independiente del usuario** antes de generar código final.
- **Control total:** el usuario puede editar, rechazar, regenerar o saltar directamente al código manteniendo siempre la decisión final.

### 4.3 Agente multimodal y generación visual (Fases 5 y 6)
- **Entradas multimodales (progresivas):**
  - *Implementado actualmente:* texto e imágenes de referencia (`PNG`, `JPEG`, `WEBP`, `GIF`, hasta 3 por mensaje).
  - *Planificado (Fase 5):* archivos estructurados/documentos, audio, vídeo y análisis guiado de referencias visuales (composición, paleta, tipografía y layout), sujeto a límites de tamaño, formato y tokens.
- **Generación y edición visual con Nano Banana (Fase 6):**
  - Integración mediante **Gemini** con **Nano Banana** para generar **fotografías**, **ilustraciones**, **logotipos**, **piezas de identidad visual** y realizar **edición de imágenes**.
  - Todo activo generado requiere **revisión y aprobación del usuario** antes de incorporarse al proyecto y se almacena deduplicado por SHA-256 en IndexedDB y/o Supabase Storage.
  - Identificador exacto del modelo y disponibilidad/cuota en la API quedan sujetos a validación al iniciar la Fase 6.

### 4.4 Tecnologías web y edición controlada (actual + Fase 7)
- **Actual:** proyectos estáticos **HTML, CSS y JavaScript**, más visualización de **URLs externas** en solo lectura.
- **Evolución progresiva (Fase 7):** soporte incremental para **TypeScript**, **React**, **Next.js** y otros frameworks compatibles manteniendo inicialmente el enfoque principal en **landing pages**.
- **Edición mediante Unified Diff:** todo cambio de código propuesto por el agente se presenta en formato **Unified Diff** para revisión previa, pasa por el **detector destructivo** (eliminación de archivos/componentes/funciones importantes, `> 30 %` de líneas o cambios de configuración/seguridad) y se valida sobre copia temporal antes de persistir.
- **Variantes A/B:** edición independiente de **Diseño A**, **Diseño B** o **ambas** (con confirmación explícita para ambas) y hasta **20 checkpoints** por variante.

### 4.5 Persistencia híbrida y uso personal (actual + Fase 8)
- **Actual:** almacenamiento local en **IndexedDB** (`50 MB` máx. por proyecto, aviso a `40 MB`, `Blob`s deduplicados por **SHA-256**, máx. `20 checkpoints` por versión).
- **Arquitectura híbrida futura (Fase 8):**
  - **IndexedDB:** caché rápida, trabajo offline y checkpoints locales inmediatos.
  - **Supabase PostgreSQL:** persistencia en la nube de proyectos, versiones, sitemaps, wireframes, historial conversacional y metadatos de sincronización.
  - **Supabase Storage:** almacenamiento en la nube de activos binarios, imágenes generadas y archivos de proyecto.
  - **Backend Node.js:** intermediario obligatorio para operaciones sensibles, validación de permisos y sincronización controlada.
- **Modelo de acceso:** orientado inicialmente a **uso personal**, sin registro público abierto obligatorio.

### 4.6 Gestión de archivos locales y GitHub (Fase 9)
- **Carpetas locales:** crear proyectos como carpetas locales, abrir proyectos existentes, leer/modificar archivos y guardar cambios localmente.
  - *Compatibilidad móvil:* debido a que la **File System Access API** no está disponible de forma uniforme en navegadores móviles (especialmente Android Chrome / WebViews e iOS Safari), en móviles se contemplan alternativas explícitas (selector de archivos/carpetas soportado por el navegador, importación/exportación ZIP, espacio de trabajo en IndexedDB y sincronización asistida mediante backend Node.js / GitHub / Supabase).
- **GitHub:**
  - Conectar repositorios existentes y crear repositorios nuevos.
  - Realizar `commits` y `push`, y consultar historial de cambios.
  - **Sincronización bidireccional** entre carpeta local y repositorio GitHub.
  - **Detección de conflictos**, **comparación visual/diff de cambios antes de sincronizar** y **confirmación explícita antes de sobrescribir archivos**.

### 4.7 Dependencias e integraciones externas (Fase 10)
- **Dependencias:** el agente podrá **detectar, recomendar, instalar y configurar dependencias** (paquetes npm u equivalentes) **siempre previa aprobación explícita del usuario**, mostrando propósito, versión y archivos afectados antes de modificar `package.json` o ejecutar instalaciones.
- **Integraciones externas:** soporte guiado para **SEO**, **correo electrónico**, **redes sociales**, **CRM** y **APIs externas**. El agente puede analizar necesidades y **recomendar soluciones**, pero **requiere aprobación explícita del usuario** antes de generar configuraciones, modificar archivos o activar credenciales.

---

## 5. Alcance, limitaciones y criterios de aceptación

### Alcance actual (Versión B consolidada)
- Simulador desktop (`1280`–`1920 px`), móvil vertical simultáneo (vista previa arriba, chat debajo, sin pestañas Chat/Preview), comparación A/B, HTML/CSS/JS estático, URLs externas en solo lectura, exportación ZIP, IndexedDB SHA-256 (`50 MB` / `20 checkpoints`), `iframe` con `sandbox="allow-scripts"`, `postMessage` cerrado y backend Express + Gemini con Unified Diff, detector destructivo, imágenes de referencia y búsqueda web.

### Limitaciones conocidas
- URLs externas pueden bloquearse por `X-Frame-Options`, `Content-Security-Policy` o CORS del sitio remoto.
- En navegadores móviles, el acceso directo a carpetas del sistema de archivos mediante File System Access API es limitado o inexistente.
- Los modelos Gemini configurados en el código (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `gemini-3.6-flash`) y el futuro conector **Nano Banana** dependen de cuotas, permisos de clave API y disponibilidad del proveedor.

### Criterios de aceptación generales (MVP actual + evolución)
- [ ] En móvil vertical (`< 1024 px`), vista previa arriba y chat debajo visibles simultáneamente sin pestañas para alternar entre ambos.
- [ ] Al crear un proyecto nuevo (Fase 2+), la vista previa comienza completamente en blanco.
- [ ] El Sitemap y los Wireframes opcionales (Fase 4) cuentan con compuertas de aprobación independientes antes de pasar a código.
- [ ] Toda operación sensible (cambios destructivos, edición A+B, generación/inserción visual, instalación de dependencias, integraciones externas, sobrescritura en sincronización local/GitHub) exige confirmación humana previa.
- [ ] Ninguna API key, secreto de Supabase, token de GitHub o credencial externa se expone en el cliente.

---

## 6. Decisiones que continúan pendientes

1. **Identificadores y disponibilidad real de Nano Banana y capacidades multimodales de audio/vídeo** al iniciar Fases 5 y 6 (sin asumir nombres públicos o cuotas estables por adelantado).
2. **Estrategia definitiva de compilación/preview para React y Next.js (Fase 7):** ejecución controlada en servidor/sandbox frente a empaquetado cliente para mantener el aislamiento del `iframe`.
3. **Mecanismo de autenticación personal en Fase 8:** sesión privada única (p. ej. acceso restringido por usuario autorizado en Supabase Auth / backend) sin abrir registro público.
4. **Flujo UX móvil para carpetas locales cuando File System Access API no exista (Fase 9):** prioridad entre puente local Node.js, repositorio GitHub como fuente intermedia o paquetes ZIP incrementales.
5. **Lista blanca ampliada de dominios CSS autorizados y diálogo de permiso para scripts externos** en proyectos estáticos actuales.
6. **Diseño optimizado del visor Unified Diff en pantallas móviles estrechas (`portrait`)** durante Fase 1.
