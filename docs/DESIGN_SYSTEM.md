# DESIGN_SYSTEM.md — Desktop Preview Studio

## 1. Dirección visual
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

## 2. Tipografía
- Familia preferida: Inter.
- Alternativa: system-ui, sans-serif.
- Títulos: peso 600–700.
- Texto normal: peso 400–500.
- Controles: 13–15 px.
- Evitar textos largos en controles compactos.

## 3. Espaciado y formas
Usar una escala coherente basada en 4 px: 4, 8, 12, 16, 24, 32.
- Radios: 8 px para controles; 12 px para paneles; 16 px para ventanas grandes.
- Bordes finos y discretos.
- Sombras moderadas; no competir con el contenido.
- Botones y áreas táctiles: objetivo mínimo aproximado de 44 × 44 px.

## 4. Componentes
### Barra superior
Contiene nombre/logo, estado del proyecto y acciones globales como importar, guardar o fullscreen. En móvil debe poder compactarse.

### Barra de herramientas del preview
Incluye:
- selector de viewport (1280, 1366, 1440, 1920)
- zoom (25 %, 50 %, 75 %, 100 % y Fit)
- controles de scroll
- fullscreen / modo limpio
- selector A/B

### Área de preview
- Fondo neutro oscuro alrededor del sitio.
- El iframe conserva el ancho real seleccionado.
- La escala visual se calcula para caber en el espacio disponible.
- El contenido debe seguir siendo desplazable horizontal y verticalmente.
- Mostrar dimensiones y escala actuales de forma discreta.

### Panel AI Design Agent
- Mensajes en burbujas o bloques simples.
- Campo de texto persistente y accesible.
- Botón de enviar claramente identificable.
- Estado de generación: preparando, editando, aplicando, error.
- Mostrar qué versión se está editando: A, B o ambas.
- Confirmación antes de acciones destructivas.

### Comparación A/B
- En pantallas amplias: dos previews lado a lado.
- En pantallas pequeñas: selector A/B o comparación alternada.
- Nunca reducir ambos previews tanto que sean ilegibles.
- Cada versión muestra etiqueta, estado y opción para duplicar.

## 5. Adaptación por orientación
### Landscape
- Priorizar preview.
- Reducir barras y espacios innecesarios.
- Chat y controles pueden ocupar un panel lateral plegable.
- Mantener acceso rápido a zoom, viewport y A/B.

### Portrait
- Controles y chat pueden aparecer en paneles o pestañas.
- Preview debe seguir siendo usable, aunque sea más pequeño.
- No depender exclusivamente de hover.

## 6. Estados de interfaz
Diseñar estados para:
- proyecto vacío
- preview cargando
- preview listo
- importación en curso
- importación fallida
- AI trabajando
- AI terminó
- error de AI
- sitio bloqueado por iframe/CORS
- versión A o B seleccionada
- fullscreen
- cambios sin guardar

## 7. Accesibilidad y usabilidad
- Contraste suficiente.
- Etiquetas o tooltips para iconos poco obvios.
- Navegación por teclado cuando sea posible.
- No comunicar errores únicamente mediante color.
- Controles táctiles cómodos en Android.
