# CONTRIBUTING.md — Convenciones de Código y Contribución

Este documento define las convenciones de organización, estilo, accesibilidad, rendimiento y flujo Git para mantener **Desktop Preview Studio** limpio, predecible y escalable.

---

## 1. Estructura de carpetas y responsabilidades

```text
src/
  app/                  # Bootstrap de aplicación, layout principal y orientación
  components/           # Componentes UI de Studio (TopBar, Toolbars, Dialogs, etc.)
  features/
    preview/            # Presets de viewport, zoom, escala Fit, scroll y fullscreen
    projects/           # Modelo de proyecto, importación HTML/URL/ZIP y persistencia
    versions/           # Variantes A/B independientes, duplicación y comparación
    ai/                 # Cliente del agente, prompts, patchApplier y resúmenes
  services/             # Integraciones externas (storage, fileImport, aiProvider)
  types/                # Tipos e interfaces TypeScript compartidos
  utils/                # Funciones puras y utilidades reutilizables
```

### Reglas de dependencia entre capas
- `features/` no debe mezclar código de renderizado del sitio importado con el estado global de Studio.
- `services/` encapsula detalles de I/O (navegador, archivos, red/backend); los componentes UI no deben llamar directamente a APIs externas ni manipular detalles de red.
- `types/` y `utils/` deben mantenerse libres de dependencias hacia `components/` o `app/`.

---

## 2. Convenciones de TypeScript y estilo de código

- **TypeScript estricto:** mantener `"strict": true`, `"noUnusedLocals": true` y `"noUnusedParameters": true`. Evitar `any`; usar tipos explícitos, uniones discriminadas o `unknown` con *type guards*.
- **Componentes funcionales:** React funcional con hooks pequeños y enfocados en una sola responsabilidad.
- **Estilos:** usar Tailwind CSS v4 en `src/index.css` (`@import "tailwindcss";`) y tokens consistentes con `docs/DESIGN_SYSTEM.md` (`#080808`, `#151515`, `#202020`, `#2A2A2A`, `#FF3B3B`, escala de 4 px).
- **Nomenclatura:**
  - Componentes React: `PascalCase.tsx` (ej. `PreviewToolbar.tsx`, `AIChatPanel.tsx`).
  - Hooks: `useCamelCase.ts` (ej. `useViewportScale.ts`).
  - Módulos de lógica, servicios, tipos y utilidades: `camelCase.ts` (ej. `viewportPresets.ts`, `patchApplier.ts`).
  - Constantes globales: `UPPER_SNAKE_CASE`.

---

## 3. Accesibilidad y experiencia táctil (Android)

- Mantener contraste adecuado sobre fondo oscuro (`#080808` / `#151515`).
- Garantizar objetivos táctiles mínimos aproximados de **`44 × 44 px`** en controles móviles.
- No depender exclusivamente de `hover` para revelar acciones o tooltips.
- Incluir `aria-label` o texto descriptivo en controles con iconos y navegación por teclado cuando sea posible.
- No comunicar estados de error o advertencia únicamente mediante color.

---

## 4. Rendimiento en dispositivos móviles

- Evitar re-renderizados innecesarios en el stage de preview durante cambios de zoom, scroll o escritura en el chat.
- Aplicar las transformaciones de escala al contenedor del `iframe`, evitando mutar o recalcular el documento interno cuando solo cambia el zoom visual.
- Validar límites de memoria al cargar proyectos HTML/ZIP en Android.

---

## 5. Flujo de trabajo con Git

- **Rama principal:** `main` siempre debe compilar y pasar verificación de tipos.
- **Ramas de trabajo:** usar prefijos claros, por ejemplo:
  - `feat/<nombre-corto>` para nuevas funcionalidades
  - `fix/<nombre-corto>` para corrección de errores
  - `docs/<nombre-corto>` para documentación
  - `chore/<nombre-corto>` para configuración o mantenimiento
- **Commits:** mensajes claros y concisos siguiendo Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`).
- **Archivos prohibidos en Git:** nunca hacer commit de `.env`, claves API, `node_modules/`, `dist/` ni archivos temporales del sistema (`.DS_Store`).

---

## 6. Lista de verificación antes de commit / PR

1. `npm run lint` (`tsc --noEmit`) pasa sin errores.
2. `npm run build` (`vite build`) completa correctamente.
3. Los cambios respetan `docs/PRD.md`, `docs/DESIGN_SYSTEM.md`, `docs/ARCHITECTURE.md` y `docs/SECURITY.md`.
4. Si hay cambios visuales o de interacción, se ha probado en móvil/Android en orientación `portrait` y `landscape`.
