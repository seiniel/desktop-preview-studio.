# ARCHITECTURE.md — Desktop Preview Studio

## 1. Principios
- Separar interfaz, estado del proyecto, preview y AI.
- Mantener cada versión A/B independiente.
- No mezclar código del sitio importado con la interfaz de Studio.
- Evitar regenerar el proyecto completo cuando un cambio puntual sea suficiente.
- Nunca incluir secretos o API keys privadas en el frontend.

## 2. Módulos sugeridos
```text
src/
  app/
    App
    layout
    orientation
  components/
    TopBar
    PreviewToolbar
    PreviewStage
    PreviewFrame
    AIChatPanel
    VersionSwitcher
    ABCompare
    ImportDialog
    StatusMessage
  features/
    preview/
      viewportPresets
      zoom
      fitScale
      scroll
      fullscreen
    projects/
      projectModel
      importHTML
      importZIP
      persistence
    versions/
      versionModel
      duplicateVersion
      switchVersion
      compareVersions
    ai/
      agentClient
      promptBuilder
      patchApplier
      changeSummary
      errorHandling
  services/
    storage
    fileImport
    aiProvider
  types/
  utils/
```
La estructura es orientativa; puede adaptarse al framework elegido.

## 3. Modelo de datos conceptual
```ts
type ViewportPreset = 1280 | 1366 | 1440 | 1920;

type ProjectFile = {
  path: string;
  content: string;
  type: "html" | "css" | "js" | "asset" | "other";
};

type DesignVersion = {
  id: "A" | "B" | string;
  name: string;
  files: ProjectFile[];
  entryFile: string;
  updatedAt: number;
};

type StudioProject = {
  id: string;
  name: string;
  activeVersionId: string;
  versions: DesignVersion[];
  viewportWidth: ViewportPreset;
  zoomMode: "fit" | "manual";
  zoomPercent: 25 | 50 | 75 | 100;
};
```
El modelo puede ampliarse para historial, assets y preferencias.

## 4. Preview desktop real
- El iframe debe tener el ancho CSS elegido, por ejemplo `1440px`.
- No cambiar ese ancho a 100 % del teléfono.
- Calcular una escala visual independiente para que el viewport quepa en el contenedor.
- Aplicar transformaciones visuales al contenedor del iframe, no al documento del sitio.
- Mantener scroll interno o un mecanismo equivalente para recorrer la página completa.
- Mostrar claramente el ancho real y el zoom visual.

## 5. Aislamiento del sitio
- Renderizar HTML importado o generado dentro de un iframe.
- Usar `srcdoc` o una URL local/blob según la estrategia de importación.
- Establecer `sandbox` con los permisos mínimos necesarios.
- No conceder permisos como popups, navegación superior o acceso a origen padre sin una razón concreta.
- Si se necesita ejecutar JavaScript, definir y documentar los permisos mínimos; evaluar riesgos antes de habilitarlos.
- El sitio preview no debe acceder al estado interno de Studio.

## 6. AI y cambios de código
Flujo recomendado:
1. Recoger la instrucción del usuario y la versión objetivo.
2. Enviar al servicio AI el contexto necesario: archivos relevantes, estructura, petición y reglas.
3. Recibir un cambio estructurado (patch/diff o archivos modificados), no una respuesta de texto que se inserte directamente sin validación.
4. Validar formato y rutas de archivos.
5. Aplicar el cambio a una copia temporal.
6. Comprobar que los archivos no esenciales permanecen intactos.
7. Guardar checkpoint.
8. Actualizar preview.
9. Mostrar resumen de cambios y errores.

La API AI debe estar detrás de un backend/proxy seguro. No almacenar una API key privada en JavaScript del navegador.

## 7. Persistencia
MVP:
- Guardado local del proyecto en el navegador, si el tamaño y la compatibilidad lo permiten.
- Indicador de cambios guardados/no guardados.
- Exportación del proyecto como respaldo.

Evolución:
- almacenamiento en nube y sincronización, solo si se decide implementar autenticación y backend.
- historial de versiones/checkpoints.

## 8. Importación
- HTML individual.
- ZIP con HTML, CSS, JS y assets, si se implementa.
- Resolver rutas relativas de assets.
- Validar tamaño y tipos de archivo.
- Mostrar errores de estructura y archivos faltantes.
- No asumir que una URL externa permite ser embebida.

## 9. Compatibilidad
- Prioridad: Chrome/Chromium Android.
- Probar orientación portrait/landscape.
- Evitar depender de hover, ventanas emergentes o APIs exclusivas de escritorio.
- Considerar memoria y rendimiento en dispositivos móviles.

## 10. Decisiones pendientes
- Framework final.
- Proveedor/modelo AI.
- Backend y autenticación.
- Formato de almacenamiento.
- Alcance exacto de importación ZIP.
- Permisos de sandbox.
- Estrategia de historial y recuperación.
