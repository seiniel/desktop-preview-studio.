# CONTRIBUTING.md — Convenciones de Código y Contribución

Fuente única de verdad de convenciones de desarrollo, reglas entre capas, rendimiento en Android, deduplicación en IndexedDB y flujo Git para **Desktop Preview Studio**.

---

## 1. Organización y reglas entre capas

La estructura oficial de módulos (`server/` y `src/`) se define en [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) (§2). Sus reglas de frontera son:

- `src/features/` no debe mezclar código del sitio previsualizado con el estado interno de Studio.
- `src/services/` encapsula I/O (IndexedDB con `StoredBlobRecord` SHA-256, lectura de archivos HTML/CSS/JS y cliente HTTP hacia Express); los componentes UI no deben acceder directamente a IndexedDB ni a la red.
- `src/types/` y `src/utils/` deben permanecer libres de dependencias hacia `src/components/`, `src/app/` o `server/`.
- `server/` (**Node.js + Express + TypeScript**) es el único módulo autorizado a leer `GEMINI_API_KEY`, validar acceso a modelos Gemini, gestionar failover y aplicar *rate limiting* (`10/min/IP`, `100/día/IP`), topes de tokens (`20.000` / `8.000`) y cuota diaria (`500.000` con aviso `80 %` y bloqueo `100 %`).

---

## 2. Convenciones de TypeScript y estilo de código

- **TypeScript estricto:** mantener `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true` y `"noFallthroughCasesInSwitch": true`. Evitar `any`; usar tipos explícitos, uniones discriminadas (`TextProjectFile | BinaryAssetRef`, mensajes cerrados `postMessage`) o `unknown` con *type guards*.
- **React funcional:** componentes pequeños con hooks enfocados en una sola responsabilidad.
- **Estilos y tipografía local:** usar Tailwind CSS v4 en `src/index.css` (`@import "tailwindcss";`), tokens de [`docs/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) (`#FF3B3B` solo como acento si no cumple contraste) y archivos locales para la fuente **`Inter`**. Evitar estilos en línea, **salvo** en el cálculo dinámico de dimensiones y `transform: scale(...)` del contenedor del viewport desktop en `PreviewStage` / `PreviewFrame`.
- **Idioma del código vs. UI:** identificadores y tipos en inglés técnico; textos de interfaz, avisos (`40 MB` / `50 MB`, cuota `80 %`), diálogos de confirmación (Unified Diff, cambios destructivos, edición A+B, permiso de JS externo) y atributos `aria-*` en **español** (`lang="es"`).
- **Nomenclatura de archivos:**
  - Componentes React: `PascalCase.tsx` (ej. `DiffReviewDialog.tsx`, `ABCompare.tsx`).
  - Hooks: `useCamelCase.ts` (ej. `useViewportScale.ts`).
  - Lógica, servicios, tipos, utilidades y backend: `camelCase.ts` (ej. `patchApplier.ts`, `postMessageBridge.ts`, `blobStore.ts`).
  - Constantes globales: `UPPER_SNAKE_CASE`.

---

## 3. Accesibilidad (WCAG 2.2 AA)

- Toda contribución de UI debe cumplir [`docs/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) (§8): contraste `>= 4.5:1` / `>= 3:1`, `lang="es"`, navegación por teclado, compatibilidad con lectores de pantalla (`aria-live`, etiquetas claras), áreas táctiles `>= 44 × 44 px` y salida accesible del foco fuera del `iframe`.

---

## 4. Rendimiento en Android e IndexedDB

- Evitar re-renderizados en el `iframe` de preview cuando solo cambian el zoom, el scroll (`SCROLL_TO` / `SCROLL_INFO`) o el borrador del chat.
- Aplicar `transform: scale(...)` al contenedor envolvente sin mutar el documento interno.
- Deduplicar archivos binarios mediante **SHA-256** con referencias compartidas a **`Blob`s** (`StoredBlobRecord`), limpiar `Blob`s sin referencias al rotar checkpoints (máximo **20** por versión) y revocar siempre las `ObjectURL` (`URL.revokeObjectURL`) al actualizar o desmontar la preview.
- Vigilar el tamaño deduplicado del proyecto en IndexedDB: advertir al alcanzar **`40 MB`** y bloquear al llegar a **`50 MB`**.
- En `< 1024 px`, mantener **chat y vista previa visibles simultáneamente** (vertical en `portrait`, lateral en `landscape`, sin pestañas Chat/Vista previa) y usar **pestañas A/B** evitando renderizar dos iframes desktop simultáneamente; habilitar comparación dividida A/B desde **`1024 px`**.

---

## 5. Flujo de trabajo con Git

- **Rama principal:** `main` siempre debe compilar (`npm run build`) y pasar verificación de tipos (`npm run lint`).
- **Ramas de trabajo:** `feat/<nombre>`, `fix/<nombre>`, `docs/<nombre>`, `chore/<nombre>`.
- **Commits:** Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`).
- **Archivos prohibidos en Git:** nunca hacer commit de `.env`, claves API, `node_modules/`, `dist/` ni artefactos temporales (`.DS_Store`, `bun.lock`).

---

## 6. Lista de verificación antes de commit / PR

1. `npm run lint` (`tsc --noEmit`) pasa sin errores.
2. `npm run build` (`vite build`) completa correctamente.
3. Los cambios cumplen [`docs/PRD.md`](./PRD.md), [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md), [`docs/DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) y [`docs/SECURITY.md`](./SECURITY.md).
4. En cambios de UI, verificar comportamiento y **WCAG 2.2 AA** en viewport móvil (`< 1024 px`, `portrait`/`landscape`) y pantalla amplia (`>= 1024 px`).
