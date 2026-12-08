# ARCHITECTURE.md — Desktop Preview Studio

Fuente única de verdad de la arquitectura técnica de **Desktop Preview Studio**: módulos actuales y evolución modular hacia planificación IA (Sitemap/Wireframe), multimodalidad, **Nano Banana**, soporte progresivo de frameworks, **persistencia híbrida (IndexedDB + Supabase + Node.js)**, gestión de carpetas locales e integración bidireccional con **GitHub**.

---

## 1. Principios arquitectónicos

- **Separación estricta de capas:** UI de Studio, estado del proyecto, renderizado aislado del `iframe`, persistencia local/remota y backend Node.js desacoplados.
- **Aislamiento del código previsualizado:** el código del proyecto del usuario nunca se mezcla con el origen ni con los permisos de Studio (`sandbox="allow-scripts"` y `postMessage` cerrado en proyectos estáticos).
- **Control humano antes de mutar:** toda modificación de código (Unified Diff), activo generado, dependencia, integración o sincronización con riesgo de sobrescritura exige revisión y confirmación explícita.
- **Secretos solo en servidor:** `GEMINI_API_KEY`, futuras credenciales de **Nano Banana**, claves de servicio de **Supabase**, tokens de **GitHub** y secretos de integraciones residen exclusivamente en el backend Node.js.
- **Integridad y deduplicación:** archivos binarios deduplicados por **SHA-256** (`StoredBlobRecord`) con referencias compartidas entre versiones A/B y checkpoints.

---

## 2. Estructura actual vs. evolución de módulos

### 2.1 Estructura implementada actualmente
```text
server.ts                     # Entrada Express + montaje de middlewares Vite en desarrollo
server/
  config.ts                   # Configuración de modelos Gemini, cuotas y rate limits
  geminiClient.ts             # Cliente @google/genai, failover, reparación Unified Diff y grounding
  aiDesignRoutes.ts           # Rutas /api/ai/status, /api/ai/models/validate, /api/ai/edit
  rateLimiter.ts              # Rate limit por IP, cuota global diaria e idempotencia
  webSearch.ts                # Detección de intención web y respaldo de búsqueda HTTPS pública

src/
  version-b/                  # Aplicación principal activa (/version-b.html)
    VersionBApp.tsx           # Layout simultáneo móvil vertical (preview arriba / chat abajo), landscape y >=1024 px
    components/               # Home, Chat, DesktopBrowserPreview, Toolbar, DiffReviewDialog, Checkpoints, etc.
    services/projectStorage.ts# Persistencia IndexedDB (proyectos, variantes A/B, Blobs SHA-256, 20 checkpoints)
  features/
    preview/                  # Presets (1280..1920), escala Fit/zoom, bundler estático y puente postMessage cerrado
    projects/                 # Importador estático HTML/CSS/JS y exportador ZIP (fflate)
    versions/                 # Gestión y deduplicación de variantes A/B
    diff/                     # Parser/aplicador Unified Diff, validador temporal y detector destructivo
    ai/                       # Cliente HTTP hacia /api/ai/* y procesamiento resiliente de imágenes adjuntas
  utils/                      # Utilidades puras (cálculo SHA-256 y formateo)
```

*(Nota: existen directorios base heredados en `src/app/`, `src/components/`, `src/services/` y `src/design-alternative/` correspondientes a la versión inicial del proyecto; la evolución planificada continúa sobre la **Versión B**).*

### 2.2 Módulos previstos para las fases futuras
- **`planning/` (Fases 3–4):** flujo de descubrimiento conversacional, esquemas y editores de **Sitemap** y **Wireframe** con estado de aprobación independiente.
- **`multimodal/` y `media/` (Fases 5–6):** procesamiento/validación de archivos, audio y vídeo de entrada; conector backend para generación/edición visual con **Nano Banana** vía Gemini.
- **`runtimes/` (Fase 7):** adaptadores por tecnología (estático HTML/CSS/JS hoy; compilación/bundling y sandbox controlado para TypeScript, React, Next.js y frameworks compatibles en el futuro).
- **`sync/` y `supabase/` (Fase 8):** adaptador de sincronización híbrida **IndexedDB ↔ Backend Node.js ↔ Supabase (PostgreSQL + Storage)**.
- **`local-fs/` y `github/` (Fase 9):** proveedor de sistema de archivos local (File System Access API en desktop + alternativas móviles/backend) y cliente GitHub (repositorios, commits, push, historial, comparación de diffs y resolución de conflictos).
- **`integrations/` y `dependencies/` (Fase 10):** detector/gestor aprobado de dependencias y conectores controlados para SEO, correo, redes sociales, CRM y APIs externas.

---

## 3. Distribución responsive real (mobile-first)

- **Móvil vertical (`< 1024 px`, `portrait`):** **vista previa en la parte superior y chat debajo, ambos visibles simultáneamente**. No existen pestañas para alternar entre Chat y Vista previa.
- **Móvil horizontal (`< 1024 px`, `landscape`):** chat a la izquierda (`30 %` ajustable) y vista previa a la derecha, ambos visibles simultáneamente.
- **Escritorio (`>= 1024 px`):** chat lateral y vista previa simultáneos con divisor ajustable; permite **comparación dividida A/B** lado a lado.
- **Variantes A/B:** en `< 1024 px`, las variantes A y B alternan mediante pestañas dentro del panel de vista previa; en `>= 1024 px`, pueden visualizarse en modo único o dividido.

---

## 4. Modelo de datos (actual y extensión híbrida)

### 4.1 Modelo local actual en IndexedDB
- **`VersionBProject` / `StudioProject`:** metadatos, `sourceKind` (`sample` | `static` | `external-url`, evolucionando a `blank` en Fase 2), `activeVersion` (`A` | `B`), `versions` independientes, historial de `messages` (incluyendo adjuntos y fuentes web consultadas) y `totalSizeBytes` (aviso `40 MB`, límite `50 MB`).
- **`DesignVersion`:** lista de `ProjectFile` (`TextProjectFile` | `BinaryAssetRef`), `entryFile` y hasta **`20` `VersionCheckpoint`s** (política FIFO).
- **`StoredBlobRecord`:** clave primaria `sha256`, `blob`, `mimeType`, `sizeBytes` y conteo de referencias para limpiar huérfanos.

### 4.2 Extensión prevista del modelo (Fases 3–9)
- **Artefactos de planificación (Fases 3–4):**
  - `DiscoveryBrief`: respuestas recopiladas durante la entrevista inicial.
  - `SitemapPlan`: árbol de rutas/secciones con estado (`draft` | `approved` | `rejected`) y marca temporal de aprobación independiente.
  - `WireframePlan`: definición estructural opcional por sección con estado de aprobación independiente.
- **Metadatos tecnológicos (Fase 7):** `stackKind` (`static-html` | `typescript` | `react` | `nextjs` | `custom`), configuración de build/dependencias aprobadas.
- **Sincronización híbrida, local y GitHub (Fases 8–9):**
  - `SyncState`: `localRevisionHash`, `cloudRevisionHash`, `githubCommitSha`, `lastSyncedAt`, `conflictStatus` (`clean` | `pending-push` | `pending-pull` | `conflict`).
  - `LocalWorkspaceBinding`: vínculo a carpeta local (handle de File System Access API en desktop o ruta autorizada/paquete alternativo en móvil).
  - `GitHubRepoBinding`: propietario, repositorio, rama y último commit sincronizado (sin almacenar tokens en IndexedDB).

---

## 5. Simulación desktop, aislamiento y protocolo `postMessage`

- El `iframe` renderiza a ancho CSS real (`1280`, `1366`, `1440`, `1920 px`) dentro de un contenedor exterior escalado visualmente sin deformar el diseño interno.
- El ensamblador actual (`previewBundler.ts`) resuelve recursos locales HTML/CSS/JS incrustando activos binarios locales como `data:` URLs (con respaldo a `ObjectURL`) para funcionar dentro de `sandbox="allow-scripts"` sin `allow-same-origin`.
- **Protocolo `postMessage` cerrado** (validando `event.source === iframe.contentWindow`, discriminador `type` y esquema):
  - **Studio → `iframe`:** `SCROLL_TO`, `PREVIEW_REFRESH`.
  - **`iframe` → Studio:** `PREVIEW_READY`, `PREVIEW_ERROR`, `SCROLL_INFO`, `HEIGHT_CHANGE`.
- **Evolución en Fase 7 (React / Next.js):** cuando un proyecto requiera transpilación, bundling o SSR/preview de servidor, se diseñará un runtime de vista previa aislado manteniendo la prohibición de ejecutar código no verificado con acceso al origen principal de Studio.

---

## 6. Backend Node.js, modelos IA verificados y generación visual

### 6.1 Estado actual verificado en `server/`
- **Stack:** Node.js + Express + TypeScript (`server.ts`, `server/aiDesignRoutes.ts`, `server/geminiClient.ts`, `server/config.ts`, `server/rateLimiter.ts`, `server/webSearch.ts`).
- **Modelos verificados en el código actual (`server/config.ts` y `.env.example`):**
  - Principal por defecto: **`gemini-4-hydrogen`** (`GEMINI_PRIMARY_MODEL`).
  - Primer respaldo por defecto: **`gemini-3.1-flash-lite`** (`GEMINI_FALLBACK_MODEL_1`).
  - Segundo respaldo por defecto: **`gemini-3.6-flash`** (`GEMINI_FALLBACK_MODEL_2`; también actúa como respaldo efectivo si esa variable queda vacía o duplica al principal o al primer respaldo).
  - *Nota de estabilidad:* estos valores reflejan únicamente los identificadores configurados actualmente en el código del servidor; **no se asume que sean identificadores públicos o estables a futuro** y su disponibilidad efectiva depende siempre de la clave API, permisos y cuota del entorno de despliegue.
- **Límites vigentes en servidor:** `10 req/min/IP`, `100 req/día/IP`, `20.000` tokens entrada, `8.000` salida, cuota global `500.000` tokens/día (aviso `80 %` / bloqueo `100 %`), idempotencia por `requestId` y failover automático.
- **Búsqueda web actual:** integración con `googleSearch` grounding cuando la consulta lo requiere, con respaldo en endpoints HTTPS públicos de solo lectura (`server/webSearch.ts`) cuando la cuota de grounding del entorno se agota.

### 6.2 Evolución multimodal y Nano Banana (Fases 5 y 6)
- **Multimodalidad (Fase 5):** validación estricta de MIME, firmas binarias y tamaño máximo por tipo (imágenes, archivos, audio y vídeo) antes de enviarse al backend, con gestión explícita de cuotas y timeouts extendidos.
- **Generación visual con Nano Banana (Fase 6):** endpoint dedicado en `server/` que invoca **Nano Banana mediante Gemini** para generar fotografías, ilustraciones, logotipos, identidad visual o editar imágenes existentes. El identificador exacto de modelo y los límites de cuota quedan **pendientes de validación** al iniciar la Fase 6.

---

## 7. Arquitectura híbrida de persistencia y sincronización (Fase 8)

```text
+-------------------+       caché / trabajo offline      +----------------------+
|    Navegador      | <--------------------------------> |      IndexedDB       |
|  Desktop Preview  |                                    | (SHA-256 Blobs, A/B) |
|      Studio       |       HTTPS autenticado            +----------------------+
+---------+---------+       (uso personal)
          |
          +----------------------------------------------+
          |                                              |
          v                                              v
+-------------------+   service_role / sync    +------------------------------+
|  Backend Node.js  | <----------------------> |           Supabase           |
| (Express + TS)    |                          | - PostgreSQL (proyectos,     |
| - Operaciones     |                          |   sitemap, wireframe, sync)  |
|   sensibles       |                          | - Storage (activos y media)  |
+---------+---------+                          +------------------------------+
          |
          +---> GitHub API (repos, commits, push, historial, pull/sync)
```

- **Responsabilidades:**
  - **IndexedDB:** respuesta instantánea en móvil, edición sin latencia, historial local de hasta 20 checkpoints y deduplicación por SHA-256.
  - **Supabase PostgreSQL:** fuente persistente en la nube para proyectos, Sitemaps, Wireframes, historial de chat, configuración de integraciones y estado de sincronización.
  - **Supabase Storage:** almacenamiento persistente de imágenes, audios/vídeos de referencia y activos generados con Nano Banana.
  - **Backend Node.js:** ejecuta operaciones sensibles (firma de sincronización, uso de `service_role`, tokens GitHub, instalación/validación controlada cuando aplique, y proxy hacia APIs externas).

---

## 8. Gestión local de archivos y compatibilidad móvil (Fase 9)

### Limitaciones de File System Access API en móviles
- La **File System Access API** (`window.showDirectoryPicker`, `window.showOpenFilePicker`, permisos persistentes sobre directorios) presenta soporte sólido en navegadores Chromium de escritorio, pero **no está disponible o está fuertemente restringida en la mayoría de navegadores móviles** (incluyendo Android Chrome en múltiples versiones/dispositivos, Android WebView e iOS Safari), además de requerir contexto seguro (`HTTPS`) y no operar dentro de iframes restringidos.

### Estrategia híbrida de compatibilidad móvil y desktop
1. **Desktop compatible:** lectura/escritura directa sobre carpeta local elegida mediante File System Access API con verificación explícita de permisos por sesión.
2. **Navegadores móviles sin File System Access API (alternativas obligatorias):**
   - Selección de archivos/carpetas mediante inputs estándar (`<input type="file" multiple>` y `webkitdirectory` donde el navegador móvil lo soporte).
   - Espacio de trabajo local completo en **IndexedDB** con importación/exportación **ZIP**.
   - Sincronización bidireccional mediante **Backend Node.js ↔ GitHub / Supabase** como puente persistente cuando el navegador móvil no permita escritura directa en disco.
3. **Sincronización bidireccional Carpeta local ↔ GitHub:** comparación previa archivo por archivo (hashes SHA-256 y diffs), detección de conflictos de tres vías (base común, local, remoto) y **confirmación obligatoria antes de sobrescribir** cualquier archivo.

---

## 9. Decisiones técnicas pendientes

1. **Validación en vivo de Nano Banana (Fase 6):** comprobar identificador de modelo exacto, capacidades de edición y límites de cuota en Gemini API antes de implementar.
2. **Runtime de preview para React / Next.js (Fase 7):** definir si la compilación/ejecución de proyectos Next.js correrá en entorno Node.js aislado en backend o mediante bundler controlado, manteniendo la seguridad frente al origen de Studio.
3. **Esquema SQL y políticas RLS en Supabase (Fase 8):** diseñar tablas y reglas de acceso privado para uso personal (sin registro público).
4. **Protocolo de conflictos local ↔ GitHub (Fase 9):** definir granularidad de resolución por archivo (conservar local, conservar remoto o combinar mediante diff asistido).
