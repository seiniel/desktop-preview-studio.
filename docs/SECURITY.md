# SECURITY.md — Criterios de Seguridad, Permisos e Integridad

Fuente única de verdad de aislamiento del editor, protocolo **`postMessage` cerrado**, protección de API keys y variables de entorno, autenticación personal, permisos de archivos locales, protección de credenciales de GitHub, validación de dependencias, aprobación humana y gestión de conflictos de sincronización en **Desktop Preview Studio**.

---

## 1. Aislamiento estricto del `iframe` (`sandbox="allow-scripts"`) — *Implementado*

- Todo proyecto estático (**HTML, CSS y JS**) y toda URL externa visualizada deben ejecutarse dentro de un `iframe` aislado.
- Configuración obligatoria inicial: **`sandbox="allow-scripts"`** únicamente.
- **Permisos deshabilitados:** `allow-same-origin`, `allow-forms`, `allow-popups`, `allow-popups-to-escape-sandbox`, `allow-downloads` y `allow-top-navigation`.

---

## 2. Protocolo `postMessage` cerrado y validación estricta — *Implementado*

Sin `allow-same-origin`, la comunicación entre Studio y el `iframe` ocurre únicamente mediante **`window.postMessage`** bajo una lista cerrada de mensajes tipados:

- **Studio → `iframe`:** únicamente `SCROLL_TO` y `PREVIEW_REFRESH`.
- **`iframe` → Studio:** únicamente `PREVIEW_READY`, `PREVIEW_ERROR`, `SCROLL_INFO` y `HEIGHT_CHANGE`.

Reglas obligatorias en cada receptor:
1. Verificar estrictamente `event.source === iframe.contentWindow`.
2. Validar el discriminador `type` contra el protocolo cerrado y comprobar tipos/rangos de cada campo del payload.
3. **Rechazar y descartar cualquier mensaje desconocido o inválido**, sin ejecutar código ni inyectar HTML/DOM desde su contenido.

---

## 3. Política de recursos externos — *Implementado (con lista blanca extensible)*

- **Recursos locales prioritarios:** los proyectos estáticos priorizan archivos locales y `Blob`s almacenados en IndexedDB (deduplicados por SHA-256).
- **URLs externas en vista previa:** visualización solamente (`http:` o `https:` únicamente, `referrerpolicy="no-referrer"`), sin proxies de scraping para evadir `X-Frame-Options`, `Content-Security-Policy` o CORS.
- **Imágenes y fuentes HTTPS:** permitidas en proyectos estáticos (nunca `http://` inseguro).
- **CSS externo:** validado y limitado a dominios autorizados.
- **JavaScript externo:** bloqueado inicialmente y sujeto a autorización explícita por proyecto.

---

## 4. Protección de API keys, variables de entorno y backend Node.js

- **Cero secretos en el cliente:** queda prohibido exponer claves privadas en el frontend, en variables `VITE_*`, en `IndexedDB` o en el código HTML/CSS/JS del proyecto del usuario.
- **Variables de entorno exclusivas del servidor (`server/`):**
  - `GEMINI_API_KEY`: clave de Gemini API (actualmente operativa solo en `server/`).
  - Futuras variables sensibles (Fases 6–10): credenciales de **Nano Banana** (si difieren de Gemini), `SUPABASE_SERVICE_ROLE_KEY`, `GITHUB_CLIENT_SECRET` / cifrado de tokens, y claves de integraciones (**correo electrónico**, **CRM**, **redes sociales**, **APIs externas**).
  - `.env.example` documentará únicamente nombres de variables sin valores secretos y `.env` permanecerá excluido de Git.
- **Modelos IA verificados y límites vigentes:**
  - En el código actual del servidor (`server/config.ts` y `.env.example`) figuran **`gemini-4-hydrogen`** (principal), **`gemini-3.1-flash-lite`** (primer respaldo) y **`gemini-3.6-flash`** (segundo respaldo), configurables vía entorno sin asumir estabilidad o disponibilidad pública universal. **Nano Banana** queda sujeto a validación de acceso/cuota antes de Fase 6.
  - **Límites vigentes contra abuso:** `10` solicitudes/minuto/IP, `100` solicitudes/día/IP, `20.000` tokens entrada / `8.000` salida por petición, cuota global **`500.000` tokens diarios** (aviso `80 %`, bloqueo `100 %`) e idempotencia por `requestId`.
  - **Búsqueda web segura:** el respaldo de búsqueda en servidor solo consulta endpoints HTTPS públicos fijos de solo lectura, evitando *SSRF* hacia direcciones privadas o internas.
- **Proxies inversos, `X-Forwarded-For`, persistencia y verificación Cloud Run:**
  - **Sin confianza por número de saltos ni redes privadas completas:** Express rechaza `TRUST_PROXY_HOPS` y no confía por defecto en `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `fc00::/7` ni `fe80::/10`. En producción exige `TRUSTED_PROXY_CIDRS` con CIDR específicos y validados (mediante `node:net` `BlockList`) o `TRUST_PROXY_DISABLED=true`.
  - **Limitaciones de `X-Forwarded-For`:** cualquier cliente puede enviar una cabecera `X-Forwarded-For` inicial falsificada. Si el proxy de borde no sobrescribe la cabecera ni elimina valores previos no fiables (por ejemplo en Nginx mediante `ngx_http_realip_module` o `proxy_set_header X-Forwarded-For $remote_addr;` cuando es borde público), y en Cloud Run gestionado no existe un balanceador GCLB con rangos CIDR fijos delante, Express solo puede fiarse de los CIDR explícitos configurados; si únicamente se confía en `127.0.0.1/32` (Nginx local), `req.ip` reflejará la IP del salto anterior conectado a Nginx y múltiples usuarios tras ese salto compartirán bucket.
  - **Almacenamiento y persistencia durable:** el modo `RATE_LIMIT_STORAGE_MODE=shared` se rechaza explícitamente mientras no exista Redis (Lua) o PostgreSQL/Supabase transaccional. En `local` (solo `1` instancia), `pruneOldLedgers()` nunca descarta reservas ni consumos pendientes sin conciliar (bloquea de forma explícita con `503 LEDGER_COMPACTION_BLOCKED`), y en producción se verifica operativamente `/proc/self/mountinfo` / `/proc/mounts` para rechazar sistemas efímeros (`overlay`, `tmpfs`, `ramfs`, `fuse.gcsfuse`) y `/tmp`.
  - **Verificación real en Cloud Run (CI/CD):** ninguna variable local de proceso demuestra `max-instances=1`. El script `scripts/verify-cloud-run.mjs` (`npm run verify:cloud-run`) inspecciona la configuración efectiva vía `gcloud run services describe --format=json` y falla de forma segura si falta verificación, `maxScale !== 1` o el volumen de estado es efímero.

---

## 5. Autenticación segura (uso personal inicial) — *Planificado en Fase 8*

- **Sin registro público obligatorio:** el producto está diseñado inicialmente para **uso personal**; no se habilitará registro abierto ni creación libre de cuentas por terceros sin control explícito.
- **Acceso a datos en nube (Supabase):**
  - Autenticación privada restringida al propietario autorizado (p. ej. lista cerrada de usuario/correo autorizado y políticas *Row Level Security (RLS)* estrictas en Supabase PostgreSQL y Storage).
  - El backend Node.js actuará como puerta de validación para operaciones privilegiadas y sincronización, verificando tokens de sesión válidos en cada petición y sin confiar en identificadores enviados por el cliente sin firma.

---

## 6. Permisos de archivos locales y compatibilidad móvil — *Planificado en Fase 9*

- **Principio de mínimo privilegio:** el acceso mediante **File System Access API** (en navegadores de escritorio compatibles) se limita estrictamente al directorio o archivo seleccionado explícitamente por el usuario en la sesión activa.
- **Validación de rutas (anti-*path traversal*):**
  - Rechazar rutas absolutas, segmentos `..`, caracteres nulos (`\0`), enlaces simbólicos fuera de la raíz del proyecto y manipulación no autorizada de `.git/` o `.env*`.
- **Limitaciones y seguridad en móvil:**
  - En navegadores móviles donde **File System Access API** no esté disponible (Android Chrome/WebViews, iOS Safari), nunca se solicitarán permisos nativos invasivos ni se eludirán restricciones del navegador; se usarán selectores estándar (`<input type="file">`), IndexedDB, exportación/importación ZIP o sincronización autenticada con el backend Node.js / GitHub.

---

## 7. Protección de credenciales de GitHub — *Planificado en Fase 9*

- **Almacenamiento seguro:** los tokens OAuth o *Personal Access Tokens (PAT)* de GitHub se gestionan únicamente en el backend Node.js (cifrados en reposo o en sesión segura de servidor), nunca en código fuente del proyecto, `localStorage` ni respuestas enviadas al `iframe`.
- **Alcance mínimo (*least privilege*):** solicitar únicamente los permisos de repositorio necesarios para leer historial, crear repositorios autorizados y ejecutar commits/push bajo acción directa del usuario.
- **Prevención de fuga en commits:** bloquear o advertir antes de hacer commit/push si se detectan archivos `.env`, claves API (`AIza...`, `sk-...`, `ghp_...`, `sb_secret_...`) o archivos temporales sensibles dentro del árbol del proyecto.

---

## 8. Validación de dependencias e integraciones externas — *Planificado en Fase 10*

- **Dependencias:**
  - Toda instalación o actualización requiere **aprobación explícita previa** mostrando nombre del paquete, versión exacta, propósito y archivos a modificar.
  - Validar nombre de paquete contra errores tipográficos (*typosquatting*), comprobar integridad/fuente oficial (`npm` / registro configurado) y advertir antes de ejecutar scripts de ciclo de vida riesgosos o dependencias con vulnerabilidades conocidas.
- **Integraciones (SEO, correo electrónico, RRSS, CRM, APIs externas):**
  - Ninguna integración puede activarse, enviar correos, publicar en redes o enviar datos a un CRM sin aprobación explícita del usuario.
  - Todas las llamadas con credenciales privadas deben pasar por rutas del backend Node.js, validando entradas y aplicando *rate limiting*.

---

## 9. Integridad de datos, aprobación humana y conflictos de sincronización

### 9.1 Edición IA (Unified Diff) — *Implementado*
- **Transparencia:** mostrar archivos enviados al backend y el **Unified Diff** completo antes de aplicar.
- **Detector destructivo y confirmación obligatoria:**
  1. eliminación de archivos,
  2. eliminación o alteración destructiva de componentes,
  3. eliminación o alteración destructiva de funciones importantes,
  4. modificación o eliminación de **más del `30 %` de líneas de un archivo**,
  5. **cambios de configuración o seguridad**.
- **Validar antes de guardar:** aplicar primero sobre copia temporal, validar sintaxis HTML/CSS/JS y confirmar integridad antes de persistir en IndexedDB.
- **Edición simultánea A+B:** exigir confirmación explícita siempre que se editen **A y B** a la vez.

### 9.2 Matriz de aprobación humana obligatoria (actual + futura)
Requieren confirmación explícita del usuario:
- Aplicar cualquier **Unified Diff** (y confirmación adicional si es destructivo o A+B).
- Aprobar **Sitemap** y aprobar **Wireframe** de forma independiente (Fase 4).
- Insertar o reemplazar activos generados con **Nano Banana** (Fase 6).
- Instalar, actualizar o eliminar **dependencias** (Fase 10).
- Activar o ejecutar cambios de **integraciones externas** (Fase 10).
- Ejecutar `commit` / `push` / creación de repositorio o **sobrescribir archivos** en carpeta local, Supabase o GitHub (Fases 8–9).

### 9.3 Prevención de pérdida de datos y gestión de conflictos — *Actual + Fases 8–9*
- **IndexedDB local:** límite **`50 MB`** por proyecto (aviso a **`40 MB`**), deduplicación **SHA-256** y hasta **`20 checkpoints`** por versión para revertir cualquier cambio erróneo.
- **Checkpoints previos obligatorios:** antes de aplicar una sincronización entrante desde Supabase o GitHub, o antes de sobrescribir una carpeta local, crear automáticamente un checkpoint/respaldo local de seguridad.
- **Detección y resolución de conflictos:**
  - Comparar hashes **SHA-256**, marcas temporales y commit/revisión base entre copia local, IndexedDB, Supabase y GitHub.
  - Si ambos lados modificaron el mismo archivo desde la última sincronización común, **detener la escritura automática**, mostrar la comparación de diferencias lado a lado y exigir que el usuario elija qué versión conservar o combinar antes de sobrescribir.
