# Desktop Preview Studio

Herramienta web optimizada para dispositivos móviles Android que permite crear, editar e inspeccionar diseños web con dimensiones reales de escritorio (`1280`, `1366`, `1440` y `1920 px`), comparar variantes independientes (**A/B**) e iterar sobre código real mediante un **AI Design Agent**.

> **Estado del repositorio:** Base documental, arquitectura y configuración inicial preparadas. La implementación funcional de la aplicación aún no ha comenzado (pendiente de cierre de decisiones técnicas).

---

## Capacidades previstas (según `docs/PRD.md`)

- **Simulador de escritorio real:** renderizado a ancho CSS fijo (`1280`, `1366`, `1440`, `1920 px`) con escalado visual independiente, zoom (`25 %`, `50 %`, `75 %`, `100 %`, `Fit`), scroll horizontal/vertical, modo limpio y fullscreen.
- **Adaptación móvil Android:** usabilidad en orientación `portrait` y `landscape`, con alternativa manual cuando Screen Orientation API o Fullscreen API no estén disponibles.
- **Importación y carga de proyectos:** vista previa de URL externa (sujeta a políticas `X-Frame-Options`/CSP/CORS del sitio), archivo HTML y soporte contemplado para paquetes ZIP con recursos locales.
- **Vista previa en vivo aislada:** ejecución dentro de `iframe` con `sandbox` separado del estado principal de Studio.
- **Agente de diseño IA por chat:** edición iterativa sobre código real mediante cambios estructurados, preservando funcionalidades existentes.
- **Comparación A/B:** dos variantes independientes (`A` y `B`) con código y estado propios, alternancia o comparación simultánea cuando el espacio lo permita.

---

## Stack base configurado

- **Frontend base:** React 19 + TypeScript (`strict`) + Vite 6 + Tailwind CSS v4
- **Servidor de desarrollo:** Vite en `0.0.0.0:3000`
- **Backend / Proveedor IA / Persistencia:** *pendiente de aprobación* (ver `docs/ARCHITECTURE.md` y `docs/ROADMAP.md`)

---

## Instalación y comandos disponibles

### Requisitos previos

- Node.js 22+
- npm

### Instalación

```bash
npm install
```

### Scripts

| Comando | Descripción |
| :--- | :--- |
| `npm run dev` | Inicia el servidor de desarrollo en `http://0.0.0.0:3000` |
| `npm run build` | Genera el bundle de producción en `dist/` |
| `npm run lint` | Ejecuta verificación de tipos TypeScript (`tsc --noEmit`) |
| `npm run preview` | Sirve la compilación de producción en `0.0.0.0:3000` |

### Variables de entorno

Copia `.env.example` a `.env` cuando se definan las integraciones de backend/IA. Nunca subas archivos `.env` con credenciales al repositorio.

---

## Documentación del proyecto

| Documento | Propósito |
| :--- | :--- |
| [`AGENTS.md`](./AGENTS.md) | Instrucciones operativas y reglas para agentes de IA |
| [`docs/PRD.md`](./docs/PRD.md) | Requisitos funcionales, alcance MVP y criterios de aceptación |
| [`docs/DESIGN_SYSTEM.md`](./docs/DESIGN_SYSTEM.md) | Sistema visual dark minimalista, tokens, componentes y adaptación móvil |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Estructura de módulos, modelo de datos, aislamiento y flujos técnicos |
| [`docs/AI_AGENT.md`](./docs/AI_AGENT.md) | Reglas y flujo de trabajo del AI Design Agent |
| [`docs/ROADMAP.md`](./docs/ROADMAP.md) | Fases de desarrollo y decisiones previas por aprobar |
| [`docs/SECURITY.md`](./docs/SECURITY.md) | Criterios de seguridad, aislamiento de preview y manejo de claves |
| [`docs/CONTRIBUTING.md`](./docs/CONTRIBUTING.md) | Convenciones de código, carpetas, Git y verificación |

---

## Flujo recomendado de construcción

1. Revisar los documentos en `docs/` y aprobar las decisiones técnicas pendientes.
2. Implementar por etapas según `docs/ROADMAP.md` (interfaz base, preview desktop, importación, versiones A/B y agente IA).
3. Validar cada etapa en Android en orientación `portrait` y `landscape`.