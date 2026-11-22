# PRD --- Desktop Preview Studio

**Versión:** 1.0  
**Estado:** Borrador inicial  
**Plataforma objetivo:** Web app, optimizada para Android  
**Usuario principal:** Desarrollador frontend que trabaja desde un teléfono y no dispone de laptop

## 1. Resumen del producto

Desktop Preview Studio es una herramienta web que permite crear, editar y visualizar páginas web con dimensiones de escritorio desde un teléfono móvil. Su propósito es acercar una experiencia de desarrollo y diseño desktop a usuarios que trabajan exclusivamente desde Android.

La aplicación combinará un simulador de viewport de escritorio, carga de proyectos, un agente de diseño conversacional con IA, vista previa en vivo y comparación de dos variantes de diseño.

## 2. Problema

Desde un teléfono es difícil comprobar cómo se verá una página web en una pantalla de escritorio. Las vistas responsive de los navegadores suelen adaptar el contenido al móvil, mientras que el usuario necesita inspeccionar el diseño con un ancho real de escritorio.

Además, crear y modificar diseños web desde el teléfono puede requerir alternar entre herramientas, código y previsualización, haciendo el flujo lento y poco cómodo.

## 3. Objetivos

- Simular un viewport de escritorio real desde Android.
- Permitir crear diseños web desde cero mediante instrucciones en lenguaje natural.
- Editar diseños existentes con un agente de diseño IA.
- Ver los cambios de código reflejados en una vista previa en vivo.
- Comparar dos variantes de diseño independientes.
- Mantener las funciones de visualización e importación al añadir capacidades de IA.
- Ofrecer una interfaz usable tanto en orientación vertical como horizontal.

## 4. Usuarios y escenario principal

**Usuario principal:** persona que aprende o desarrolla frontend y dispone únicamente de un teléfono Android.

**Escenario:** el usuario abre Desktop Preview Studio, crea o importa un proyecto, pide al agente cambios de diseño mediante chat y observa el resultado en un viewport desktop simulado. Puede crear una segunda variante y comparar ambas.

## 5. Funcionalidades y requisitos

### 5.1 Simulador de escritorio

- Viewport virtual con anchos predefinidos: 1280, 1366, 1440 y 1920 px.
- Mantener el ancho CSS del viewport seleccionado; no convertirlo automáticamente en un diseño responsive móvil.
- Escalar la visualización para que quepa en el teléfono sin cambiar las dimensiones internas del viewport.
- Permitir desplazamiento horizontal y vertical.
- Controles de zoom: 25 %, 50 %, 75 % y 100 %.
- Control de ajuste automático al espacio disponible.
- Modo de visualización limpia y pantalla completa.
- Funcionar en orientación vertical y horizontal.

### 5.2 Orientación del teléfono

- Detectar o adaptarse a la orientación disponible.
- En landscape, priorizar el espacio de la vista previa.
- Permitir solicitar orientación horizontal cuando el navegador y el dispositivo lo soporten.
- No depender exclusivamente de la Screen Orientation API; ofrecer una alternativa manual.
- Usar Fullscreen API cuando esté disponible y explicar sus restricciones.

### 5.3 Importación y carga de proyectos

- Introducir una URL para visualizar un sitio externo.
- Importar un archivo HTML.
- Contemplar la importación de ZIP con HTML, CSS, JavaScript y recursos locales.
- Mostrar proyectos en un iframe o entorno aislado.
- Informar errores de carga y limitaciones de seguridad.

**Limitaciones conocidas:** algunos sitios bloquean la visualización en iframe mediante políticas como `X-Frame-Options` o CSP. CORS, recursos externos y restricciones del navegador pueden impedir determinadas cargas. No se debe prometer compatibilidad universal.

### 5.4 Agente de diseño IA por chat

- Incluir un panel de chat con un agente especializado en diseño web.
- Crear páginas desde cero a partir de instrucciones en lenguaje natural.
- Permitir modificaciones iterativas, por ejemplo:
  - «Haz el hero más cinematográfico».
  - «Cambia el color del CTA a rojo».
  - «Añade una sección de testimonios».
  - «Reduce el espacio entre estas secciones».
- El agente debe editar el código del proyecto, no limitarse a generar imágenes o mockups estáticos.
- Mostrar el resultado actualizado en la vista previa.
- Informar cuando una instrucción no pueda ejecutarse o requiera aclaración.

### 5.5 Código y vista previa en vivo

- Los diseños se construyen con código real, no con capturas estáticas.
- La vista previa debe actualizarse después de aplicar cambios.
- Separar el código de la aplicación principal del código ejecutado en la vista previa.
- Aislar el proyecto visualizado para reducir riesgos de seguridad.
- Evitar que una modificación de diseño elimine funcionalidades existentes.
- Mantener una estructura de código clara y editable.

### 5.6 Variantes y comparación A/B

- Disponer de dos variantes independientes: **Diseño A** y **Diseño B**.
- Cada variante mantiene su propio código y estado.
- Crear una segunda variante a partir de una copia del diseño original o de una propuesta del agente.
- Permitir cambiar entre A y B.
- Permitir visualizar ambas variantes simultáneamente cuando el espacio disponible lo permita.
- Mantener la comparación sin sobrescribir el código de la otra variante.
- Permitir indicar al agente cuál variante debe editar: A, B o ambas.
- Identificar claramente qué variante está activa.

### 5.7 Preservación de funcionalidades

- El agente debe modificar únicamente lo necesario para cumplir la instrucción.
- Antes de cambios grandes, contemplar la creación de un punto de restauración.
- No eliminar botones, enlaces, formularios, navegación o lógica existente sin autorización explícita.
- Si un cambio puede afectar una funcionalidad, advertirlo o pedir confirmación.
- Mantener historial de cambios o posibilidad de deshacer como capacidad recomendada.

## 6. Experiencia e interfaz

### Dirección visual

- Estética tecnológica minimalista.
- Fondo principal: `#080808`.
- Superficies secundarias: `#151515`.
- Color de acento: `#FF3B3B`.
- Tipografía moderna similar a Inter.
- Controles compactos y jerarquía visual clara.
- La vista previa debe ocupar el mayor espacio posible.

### Adaptación a móvil

- Interfaz optimizada para Android.
- Panel de chat plegable o accesible mediante una pestaña/botón.
- Controles compactos en landscape.
- En vertical, priorizar navegación y chat; en horizontal, priorizar preview.
- Evitar controles demasiado pequeños para interacción táctil.

## 7. Flujo principal de usuario

1. Abrir Desktop Preview Studio en el teléfono.
2. Crear un proyecto nuevo o importar uno existente.
3. Seleccionar el ancho del viewport desktop.
4. Abrir el agente de diseño.
5. Enviar una instrucción en el chat.
6. Revisar el código actualizado y la vista previa.
7. Crear una variante B cuando se desee explorar otra dirección.
8. Cambiar entre A y B o compararlas simultáneamente.
9. Continuar iterando y conservar las variantes.

## 8. Requisitos técnicos iniciales

- Aplicación web.
- HTML, CSS y JavaScript; se puede utilizar un framework si el entorno de generación lo requiere.
- Arquitectura modular y mantenible.
- Vista previa aislada mediante iframe o sandbox apropiado.
- Integración de IA mediante un backend o servicio seguro.
- No exponer claves API privadas en el frontend.
- Guardado de proyectos y variantes; definir mecanismo de persistencia en la implementación.
- Manejo de errores, estados de carga y fallos del agente.
- Compatibilidad prioritaria con navegadores Android modernos.

## 9. Seguridad y privacidad

- Ejecutar código de usuario en un contexto aislado.
- No permitir que el código de la preview acceda sin control a la aplicación principal.
- Gestionar las claves de IA fuera del cliente.
- Informar al usuario qué contenido se envía al proveedor de IA.
- Evitar ejecutar archivos o scripts importados sin aislamiento.
- Tratar URLs y archivos externos como contenido potencialmente no confiable.

## 10. Alcance del MVP

### Incluido

- Simulador de viewport desktop.
- Selección de ancho y zoom.
- Adaptación a orientación vertical/horizontal.
- Vista previa de URL y proyecto HTML.
- Chat de agente de diseño.
- Creación y edición de diseños mediante código.
- Actualización de preview después de cambios.
- Dos variantes independientes A/B.
- Cambio entre variantes y comparación básica.
- Interfaz dark minimalista adaptada a móvil.

### Fuera del alcance inicial

- Editor visual drag-and-drop completo.
- Colaboración multiusuario en tiempo real.
- Publicación y hosting de sitios.
- Compatibilidad garantizada con cualquier URL externa.
- Editor de código avanzado equivalente a VS Code.
- Gestión completa de repositorios Git.
- Comparación visual pixel-perfect automatizada.

## 11. Criterios de aceptación

- [ ] El usuario puede abrir la aplicación desde Android.
- [ ] Puede seleccionar un viewport de 1440 px y visualizarlo en el teléfono.
- [ ] El ancho interno de la página sigue siendo 1440 px aunque la preview se escale.
- [ ] Puede girar el teléfono y usar la interfaz en landscape.
- [ ] Puede cargar un HTML y verlo en el simulador.
- [ ] Puede enviar una instrucción al agente y recibir una modificación de código.
- [ ] Los cambios se reflejan en la vista previa.
- [ ] Puede crear una variante B sin sobrescribir A.
- [ ] Puede alternar entre A y B y compararlas.
- [ ] Las modificaciones del agente no eliminan funcionalidades existentes de forma silenciosa.
- [ ] Los errores de URL, importación o IA se muestran claramente.
- [ ] La aplicación no expone claves privadas de IA en el frontend.

## 12. Riesgos y decisiones pendientes

- Definir proveedor y modelo de IA.
- Definir cómo se almacenan proyectos, código e historial.
- Determinar formato de proyecto soportado inicialmente.
- Resolver la importación ZIP y la gestión de recursos locales.
- Definir estrategia de ejecución segura de HTML/CSS/JS.
- Determinar cómo se aplican cambios de IA al código sin romper componentes.
- Definir si A/B se compara en split-screen, pestañas o ambas opciones.
- Evaluar límites de memoria y rendimiento en teléfonos Android.

## 13. Visión del producto

Desktop Preview Studio busca convertir un teléfono Android en un entorno práctico de diseño y desarrollo web asistido por IA: crear, editar, probar y comparar páginas de escritorio sin necesitar una laptop.
