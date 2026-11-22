# SECURITY.md — Criterios de Seguridad y Privacidad

Este documento consolida los requisitos de seguridad definidos en `docs/PRD.md`, `docs/ARCHITECTURE.md` y `docs/AI_AGENT.md`.

---

## 1. Aislamiento del código previsualizado

- Todo HTML, CSS o JavaScript importado o generado por IA debe renderizarse exclusivamente dentro de un `iframe` aislado (`srcdoc` o URL local/blob controlada).
- El código del sitio previsualizado **no debe poder acceder** al estado interno, almacenamiento ni origen de la aplicación principal de Studio.
- Configurar el atributo `sandbox` con los permisos mínimos indispensables.
- **Prohibido conceder por defecto** permisos como apertura de popups, navegación del frame superior (`allow-top-navigation`) o acceso sin restricciones al origen padre (`allow-same-origin` combinado con `allow-scripts` sobre contenido no confiable).
- Si se habilita la ejecución de JavaScript en el sitio previsualizado, los permisos exactos de `sandbox` y sus riesgos deben documentarse y aprobarse previamente.

---

## 2. Manejo de URLs y archivos externos (entrada no confiable)

- Tratar toda URL externa, archivo HTML, paquete ZIP o recurso local importado como contenido potencialmente no confiable.
- Validar tamaño máximo, estructura del proyecto y tipos de archivo permitidos antes de procesar o renderizar.
- Prevenir *path traversal* al resolver rutas relativas dentro de paquetes ZIP o estructuras de archivos.
- No prometer compatibilidad universal con URLs externas: muchos sitios bloquean el embebido mediante `X-Frame-Options`, `Content-Security-Policy` (`frame-ancestors`) o restricciones CORS; informar claramente al usuario cuando ocurra un bloqueo o fallo de carga.

---

## 3. Protección de claves API y secretos

- **Nunca almacenar ni exponer claves API privadas, tokens o credenciales en el frontend** (código JavaScript del navegador, variables `VITE_*` o repositorio Git).
- Toda comunicación con proveedores de IA debe realizarse a través de un **backend o proxy seguro** del lado del servidor.
- Mantener `.env` fuera de control de versiones mediante `.gitignore` y documentar únicamente nombres de variables en `.env.example`.

---

## 4. Privacidad y transparencia con el proveedor de IA

- Informar claramente al usuario qué contenido del proyecto (archivos, código, instrucciones) se envía al proveedor de IA antes o durante el uso del agente.
- Enviar únicamente el contexto necesario (archivos relevantes, estructura y solicitud actual) en lugar de exponer datos ajenos al proyecto.

---

## 5. Seguridad en cambios de código generados por IA

- No insertar respuestas de texto libre del modelo directamente en el proyecto sin validación previa.
- Recibir cambios estructurados (patch/diff o archivos modificados validados), verificar rutas y formato, y aplicarlos primero sobre una **copia temporal**.
- Crear un **checkpoint / punto de restauración** antes de aplicar cambios significativos para permitir deshacer modificaciones no deseadas.
- Requerir **confirmación explícita del usuario** antes de acciones destructivas (eliminar secciones, reemplazar páginas completas o alterar botones, formularios, enlaces o lógica existente).
- Respetar el aislamiento entre variantes **A** y **B**: una edición en una variante nunca debe corromper o sobrescribir la otra.
