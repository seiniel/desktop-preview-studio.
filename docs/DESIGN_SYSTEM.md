# DESIGN_SYSTEM.md — Desktop Preview Studio

Fuente única de verdad del sistema visual **mobile-first**, interfaz conversacional, controles de vista previa y scroll, breakpoint `1024 px` y accesibilidad **WCAG 2.2 AA** en español (`lang="es"`).

## 1. Dirección visual y tokens

Interfaz tecnológica, minimalista y oscura. La prioridad visual es el sitio que el usuario está previsualizando, no los controles de la aplicación.

- Fondo principal: `#080808`
- Superficies: `#151515`
- Superficie elevada: `#202020`
- Bordes: `#2A2A2A`
- Texto principal: `#F5F5F5`
- Texto secundario: `#A1A1AA`
- Acento: `#FF3B3B`
- Éxito: `#22C55E`
- Advertencia: `#F59E0B`
- Error: `#EF4444`

### Regla de `#FF3B3B` y contraste WCAG 2.2 AA
- Todo texto normal debe cumplir contraste mínimo **`4.5:1`** y texto grande / componentes UI **`3:1`** (`WCAG 2.2 AA`).
- El rojo **`#FF3B3B` se utiliza exclusivamente como acento** (bordes activos, indicadores, focos visuales, subrayados o iconos gráficos) siempre que no cumpla contraste `>= 4.5:1` para texto normal sobre fondos oscuros o con texto blanco encima. Los botones de acción principal deben emplear combinaciones con contraste `>= 4.5:1` en su texto.

## 2. Tipografía

- Idioma principal de la interfaz: español (`lang="es"`).
- **Fuente principal:** **`Inter` cargada mediante archivos locales** (sin dependencia de CDNs externos), con respaldo `system-ui, sans-serif`.
- Títulos: peso `600–700`; texto normal: peso `400–500`; controles: `13–15 px`.

## 3. Espaciado, formas y objetivos táctiles

- Escala coherente basada en `4 px`: `4, 8, 12, 16, 24, 32`.
- Radios: `8 px` para controles; `12 px` para paneles; `16 px` para ventanas grandes.
- **Botones y áreas táctiles:** mínimo **`44 × 44 px`** en controles interactivos móviles (criterio *Target Size* de WCAG 2.2 AA).

## 4. Layout mobile-first y breakpoint `1024 px`

- **Móvil vertical (`< 1024 px`, `portrait`):**
  - **Vista previa en la parte superior y chat debajo, ambos visibles simultáneamente** (sin pestañas para alternar entre Chat y Vista previa).
  - Dentro de la vista previa, comparación mediante **pestañas A/B**.
- **Móvil horizontal (`< 1024 px`, `landscape`) y pantallas grandes (`>= 1024 px`):**
  - **Chat y vista previa simultáneos** en disposición lado a lado con divisor ajustable.
  - Comparación A/B mediante **pestañas A/B** en `< 1024 px` y **comparación dividida** en `>= 1024 px` cuando esté activa.

## 5. Componentes y controles de vista previa

### Barra superior (`TopBar`)
Contiene nombre/logo, estado del proyecto (guardado / sin guardar / uso respecto a `40 MB`–`50 MB`), indicador de cuota IA si alcanza el `80 %`, acceso a **checkpoints** (hasta 20 por versión) y acciones globales como importar o respaldar/exportar.

### Barra de herramientas del preview (`PreviewToolbar`)
Controles dedicados a la simulación desktop y navegación del documento:
- **Selector de viewport:** `1280`, `1366`, `1440`, `1920 px`.
- **Zoom y ajuste:** `25 %`, `50 %`, `75 %`, `100 %` y `Fit`.
- **Controles de scroll completos:**
  - **Arriba** (desplazamiento incremental hacia arriba),
  - **Abajo** (desplazamiento incremental hacia abajo),
  - **Arrastre** (pan/drag táctil o por puntero sobre el viewport),
  - **Inicio** (ir al principio del documento),
  - **Final** (ir al final del documento),
  - **Reinicio** (volver a posición `0, 0`),
  - **Porcentaje** (selector/control directo por `%` sincronizado con `SCROLL_INFO` / `SCROLL_TO`).
- **Fullscreen / modo limpio:** oculta barras secundarias con control accesible de salida por teclado y lector de pantalla fuera del `iframe`.
- **Selector A/B (`VersionSwitcher`):** alterna pestañas A/B en `< 1024 px` o activa comparación dividida en `>= 1024 px`.

### Área de preview (`PreviewStage` / `PreviewFrame`)
- Fondo neutro oscuro alrededor del sitio.
- El `iframe` (`sandbox="allow-scripts"`) conserva el ancho CSS real seleccionado (`1280..1920 px`) dentro de un contenedor exterior escalado visualmente, manteniendo desplazamiento horizontal y vertical.
- Indicador discreto con dimensiones reales (`px`), escala actual (`%`) y posición de scroll (`%` reportado vía `SCROLL_INFO`).

### Interfaz conversacional (`AIChatPanel` y `DiffReviewDialog`)
- Mensajes en español claro accesibles para lectores de pantalla.
- Selector explícito de variante objetivo (**A**, **B** o **ambas**).
- Campo de texto persistente y botón de enviar (`>= 44 × 44 px`).
- Regiones `aria-live="polite"` (y `"assertive"` en errores críticos) para anunciar estados: preparando, consultando Gemini, failover a respaldo, revisando **Unified Diff**, alerta destructiva, validando, aplicando, error, advertencia `80 %` de cuota o bloqueo `100 %`.
- **Revisión obligatoria de Unified Diff:** mostrar las diferencias antes de aplicarlas.
- **Diálogos de confirmación obligatoria:** ante modificaciones destructivas detectadas (archivos, componentes, funciones importantes, `> 30 %` de líneas de un archivo, cambios de configuración/seguridad) y siempre que se vayan a editar **ambas** variantes (A y B).
- Aviso claro cuando el proyecto activo es una URL externa (solo visualización, no editable) o cuando se bloquea JS externo por defecto.

### Comparación A/B (`ABCompare`)
- **Móvil (`< 1024 px`):** **pestañas A/B**.
- **Pantallas grandes (`>= 1024 px`):** **comparación dividida** (sin reducir previews hasta volverlos ilegibles).
- Cada variante muestra etiqueta, estado, acceso a sus hasta **20 checkpoints** y duplicación aislada.

## 6. Adaptación por orientación (Android)

- **Landscape:** priorizar vista previa en disposición horizontal simultánea (chat lateral y vista previa a la derecha), reducir barras y mantener acceso rápido a zoom, viewport, scroll y pestañas A/B (`< 1024 px`) o comparación dividida (`>= 1024 px`).
- **Portrait:** mantener vista previa arriba y chat debajo visibles simultáneamente (sin pestañas `Chat / Vista previa`), con pestañas A/B dentro de la vista previa y controles táctiles sin depender de `hover`.

## 7. Estados de interfaz

Todos los estados comunican mediante texto e icono (nunca solo color):
- proyecto vacío / preview cargando (`PREVIEW_READY` pendiente) / preview listo / error de runtime (`PREVIEW_ERROR`)
- importación en curso / fallida / JS externo bloqueado pendiente de autorización
- advertencia de almacenamiento (`>= 40 MB`) y límite alcanzado (`50 MB`)
- sitio externo bloqueado por `X-Frame-Options` / CSP / CORS
- AI trabajando / conmutación a respaldo / revisando **Unified Diff** / alerta destructiva / validación fallida
- advertencia cuota global IA (`>= 80 %` / `400.000` tokens) y bloqueo (`100 %` / `500.000` tokens) o *rate limit* IP
- confirmación pendiente (destructiva o A+B)
- vista simultánea (`portrait` vertical / `landscape` y `>= 1024 px` horizontal) / variante A / B / comparación dividida (`>= 1024 px`)
- fullscreen / modo limpio / cambios guardados / sin guardar / checkpoint restaurado

## 8. Accesibilidad (WCAG 2.2 AA)

- Cumplimiento obligatorio: **WCAG 2.2 nivel AA**.
- Atributo raíz `<html lang="es">` y textos en español claro.
- Contraste `>= 4.5:1` en texto normal y `>= 3:1` en texto grande, iconos y componentes UI.
- Navegación completa por **teclado** (`focus-visible` visible sin quedar oculto) y compatibilidad con **lectores de pantalla** (TalkBack en Android, `aria-live`, `aria-label` descriptivos y salida accesible fuera del `iframe`).
- Objetivos táctiles `>= 44 × 44 px` y cero dependencia de `hover`.

## 9. Detalles visuales pendientes de aprobación

- Diseño de presentación del visor **Unified Diff** optimizado para pantallas móviles estrechas (`portrait`).
- Reparto exacto de proporciones en `>= 1024 px` cuando coexisten chat simultáneo y comparación dividida A/B.
