# ROADMAP.md — Fases de Desarrollo

Este roadmap organiza la construcción de **Desktop Preview Studio** por etapas incrementales, respetando el alcance definido en `docs/PRD.md`, la arquitectura en `docs/ARCHITECTURE.md` y el flujo recomendado en la documentación inicial.

---

## Fase 0: Preparación del repositorio y decisiones arquitectónicas *(Actual)*

- [x] Estructura de carpetas modular bajo `src/`.
- [x] Documentación fundacional (`AGENTS.md`, `README.md`, `docs/*`).
- [x] Configuración inicial de TypeScript, Vite, Tailwind CSS y Git (`.gitignore`).
- [ ] Aprobación de decisiones técnicas pendientes (proveedor/modelo IA, backend proxy, persistencia local/nube, permisos de `sandbox`, alcance ZIP, estrategia de patches y comparación A/B).

---

## Fase 1: Interfaz base y adaptación móvil Android

- Implementar el shell principal dark minimalista (`#080808`, `#151515`, `#202020`, `#FF3B3B`, Inter / `system-ui`).
- Construir `TopBar`, `PreviewToolbar` y contenedores adaptables a orientación `portrait` y `landscape`.
- Implementar detección/adaptación de orientación y alternativa manual cuando `Screen Orientation API` o `Fullscreen API` no estén disponibles.
- Garantizar áreas táctiles mínimas aproximadas de `44 × 44 px` y todos los estados base de interfaz.

---

## Fase 2: Simulador de preview desktop real

- Implementar `PreviewStage` y `PreviewFrame` con anchos CSS reales (`1280`, `1366`, `1440`, `1920 px`).
- Calcular escala visual independiente (`Fit` y zoom manual `25 %`, `50 %`, `75 %`, `100 %`) aplicada al contenedor, sin transformar el ancho CSS interno.
- Asegurar scroll horizontal y vertical fluido, indicador discreto de dimensiones/escala y modo limpio / pantalla completa.
- Verificar comportamiento en Chrome/Chromium Android (`portrait` y `landscape`).

---

## Fase 3: Importación, proyectos y persistencia MVP

- Definir el modelo `StudioProject`, `DesignVersion` y `ProjectFile`.
- Implementar carga de proyecto desde cero, importación de archivo HTML individual y vista previa de URL externa con manejo claro de errores (`X-Frame-Options`, CSP, CORS).
- Implementar soporte de importación ZIP (si se aprueba el alcance en Fase 0) con resolución de rutas relativas y validación de tamaño/tipos.
- Implementar guardado local en el navegador, indicador de cambios sin guardar y exportación de respaldo.

---

## Fase 4: Variantes independientes y comparación A/B

- Implementar gestión de variantes **Diseño A** y **Diseño B** con archivos y estado aislados.
- Permitir duplicar una variante sin vincular referencias (cambios en B no alteran A).
- Implementar `VersionSwitcher` y `ABCompare` (alternancia en pantallas pequeñas y vista lado a lado cuando el espacio lo permita, manteniendo legibilidad).

---

## Fase 5: Integración del AI Design Agent

- Implementar backend/proxy seguro para el proveedor de IA (sin exponer API keys en frontend).
- Construir `AIChatPanel`, `promptBuilder`, `patchApplier` y sistema de checkpoints/restauración antes de cambios grandes.
- Permitir seleccionar la variante objetivo (`A`, `B` o ambas bajo petición explícita).
- Validar patches/diffs sobre copia temporal, comprobar preservación de funcionalidades existentes, actualizar la preview en vivo y mostrar resumen de cambios/errores.
- Informar al usuario qué contenido se envía al proveedor de IA y solicitar confirmación ante acciones destructivas.

---

## Fuera del alcance del MVP (evolución futura)

Según `docs/PRD.md` (sección 10):
- Editor visual drag-and-drop completo.
- Colaboración multiusuario en tiempo real.
- Publicación y hosting de sitios.
- Editor de código avanzado equivalente a VS Code.
- Gestión completa de repositorios Git.
- Comparación visual pixel-perfect automatizada.
- Almacenamiento y sincronización en la nube (solo si se aprueba backend + autenticación).
