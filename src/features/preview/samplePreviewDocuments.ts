import type { TextProjectFile, VersionId } from '../../version-b/types';
import { computeUtf8ByteLength } from '../../utils/sha256';
import { buildPreviewRuntimeScript } from './previewRuntimeScript';

const COMMON_STYLES = `
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #0F1012;
    color: #F5F5F5;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .tabular-nums { font-variant-numeric: tabular-nums; }
`;

const VERSION_A_HTML = `
  <style>
    ${COMMON_STYLES}
    .page-a { min-height: 2240px; display: flex; flex-direction: column; justify-content: space-between; background: #0F1012; color: #F5F5F5; }
    .hdr-a { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #24262B; padding: 28px 64px; }
    .brand-a { font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
    .nav-a { display: flex; align-items: center; gap: 40px; font-size: 14px; color: #B4B6BE; }
    .cta-hdr-a { border-radius: 8px; background: #F5F5F5; color: #0E0E10; padding: 10px 20px; font-size: 14px; font-weight: 600; }
    .hero-a { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); align-items: center; gap: 48px; padding: 80px 64px; }
    .hero-left { grid-column: span 7 / span 7; }
    .hero-right { grid-column: span 5 / span 5; border-radius: 16px; border: 1px solid #24262B; background: #16181D; padding: 40px; }
    .kicker { margin: 0; font-size: 14px; font-weight: 500; color: #A1A1AA; }
    .h2-hero { margin: 20px 0 0; font-size: 60px; font-weight: 600; line-height: 1.06; letter-spacing: -0.025em; color: #F5F5F5; }
    .lead { margin: 24px 0 0; max-width: 672px; font-size: 20px; line-height: 1.6; color: #B4B6BE; }
    .actions-a { margin-top: 40px; display: flex; align-items: center; gap: 24px; }
    .btn-primary-a { border-radius: 8px; background: #F5F5F5; color: #0E0E10; padding: 16px 28px; font-size: 16px; font-weight: 600; }
    .btn-link-a { font-size: 16px; color: #B4B6BE; }
    .svg-box { width: 100%; border-radius: 12px; background: #0D0E11; display: block; }
    .specs-grid { margin-top: 32px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; border-top: 1px solid #24262B; padding-top: 24px; }
    .spec-lbl { font-size: 12px; color: #A1A1AA; }
    .spec-val { margin-top: 4px; font-size: 24px; font-weight: 600; }
    .sec { border-top: 1px solid #24262B; padding: 80px 64px; }
    .sec-alt { border-top: 1px solid #24262B; background: #131418; padding: 80px 64px; }
    .sec-hdr { display: flex; align-items: flex-end; justify-content: space-between; }
    .h3-sec { margin: 0; font-size: 30px; font-weight: 600; letter-spacing: -0.02em; }
    .sub-sec { margin: 8px 0 0; font-size: 16px; color: #A1A1AA; }
    .cards-3 { margin-top: 40px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 32px; }
    .card-a { display: flex; flex-direction: column; justify-content: space-between; border-radius: 16px; border: 1px solid #24262B; background: #16181D; padding: 32px; }
    .card-code { font-size: 12px; color: #A1A1AA; }
    .card-title { margin: 12px 0 0; font-size: 24px; font-weight: 600; }
    .card-desc { margin: 8px 0 0; font-size: 16px; color: #B4B6BE; }
    .card-foot { margin-top: 40px; display: flex; align-items: center; justify-content: space-between; border-top: 1px solid #24262B; padding-top: 20px; }
    .card-price { font-size: 20px; font-weight: 600; }
    .eng-grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 40px; }
    .eng-left { grid-column: span 5 / span 5; }
    .eng-right { grid-column: span 7 / span 7; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
    .eng-box { border-radius: 12px; border: 1px solid #24262B; background: #191B21; padding: 28px; }
    .eng-title { font-size: 14px; font-weight: 600; }
    .eng-copy { margin: 8px 0 0; font-size: 14px; line-height: 1.6; color: #A1A1AA; }
    .ftr-a { display: flex; align-items: center; justify-content: space-between; border-top: 1px solid #24262B; padding: 40px 64px; font-size: 14px; color: #A1A1AA; }
  </style>
  <div class="page-a">
    <div data-hero-region="true">
      <header class="hdr-a">
        <span class="brand-a">Atelier Kinetik</span>
        <nav aria-label="Navegación del sitio Diseño A" class="nav-a">
          <span>Sistemas</span>
          <span>Materiales</span>
          <span>Proyectos</span>
          <span>Estudio</span>
        </nav>
        <span class="cta-hdr-a">Solicitar dossier</span>
      </header>
      <section class="hero-a">
        <div class="hero-left">
          <p class="kicker">Diseño A · Retícula asimétrica · Viewport desktop</p>
          <h2 class="h2-hero">Arquitectura modular diseñada para estudios contemporáneos.</h2>
          <p class="lead">Sistemas de mobiliario técnico fabricados bajo pedido con aluminio reciclado, uniones reversibles y acústica integrada.</p>
          <div class="actions-a">
            <span class="btn-primary-a">Explorar colección</span>
            <span class="btn-link-a">Ver especificaciones CAD</span>
          </div>
        </div>
        <div class="hero-right">
          <svg viewBox="0 0 360 220" class="svg-box" aria-hidden="true">
            <rect x="42" y="74" width="276" height="16" rx="2" fill="#F5F5F5" />
            <rect x="72" y="90" width="14" height="94" fill="#6B7280" />
            <rect x="274" y="90" width="14" height="94" fill="#6B7280" />
            <circle cx="260" cy="44" r="14" fill="none" stroke="#FF3B3B" stroke-width="2.5" />
          </svg>
          <div class="specs-grid">
            <div>
              <div class="spec-lbl">Tolerancia</div>
              <div class="spec-val tabular-nums">0,2 mm</div>
            </div>
            <div>
              <div class="spec-lbl">Garantía</div>
              <div class="spec-val tabular-nums">15 años</div>
            </div>
            <div>
              <div class="spec-lbl">Plazo</div>
              <div class="spec-val tabular-nums">3 sem.</div>
            </div>
          </div>
        </div>
      </section>
    </div>

    <section class="sec">
      <div class="sec-hdr">
        <div>
          <h3 class="h3-sec">Piezas de serie continua</h3>
          <p class="sub-sec">Scroll progresivo dentro del viewport de escritorio aislado.</p>
        </div>
        <span class="sub-sec tabular-nums">3 sistemas · 2026</span>
      </div>
      <div class="cards-3">
        <article class="card-a">
          <div>
            <div class="card-code tabular-nums">AK-01 · 3 semanas</div>
            <h4 class="card-title">Módulo Prisma</h4>
            <p class="card-desc">Aluminio mecanizado · 180 × 85 cm</p>
          </div>
          <div class="card-foot">
            <span class="sub-sec" style="margin:0;font-size:14px;">Precio estudio</span>
            <span class="card-price tabular-nums">2.450 €</span>
          </div>
        </article>
        <article class="card-a">
          <div>
            <div class="card-code tabular-nums">AK-02 · 2 semanas</div>
            <h4 class="card-title">Banco Trazado</h4>
            <p class="card-desc">Fresno termotratado · 160 × 44 cm</p>
          </div>
          <div class="card-foot">
            <span class="sub-sec" style="margin:0;font-size:14px;">Precio estudio</span>
            <span class="card-price tabular-nums">980 €</span>
          </div>
        </article>
        <article class="card-a">
          <div>
            <div class="card-code tabular-nums">AK-03 · 2 semanas</div>
            <h4 class="card-title">Luminaria Eje</h4>
            <p class="card-desc">Acero pavonado · 2700K CRI 95</p>
          </div>
          <div class="card-foot">
            <span class="sub-sec" style="margin:0;font-size:14px;">Precio estudio</span>
            <span class="card-price tabular-nums">760 €</span>
          </div>
        </article>
      </div>
    </section>

    <section class="sec-alt">
      <div class="eng-grid">
        <div class="eng-left">
          <h3 class="h3-sec">Diseño reparable y trazabilidad de materiales</h3>
          <p class="sub-sec" style="margin-top:16px;line-height:1.6;color:#B4B6BE;">
            Cada componente cuenta con identificación láser y tornillería estándar para reconfigurar oficinas sin residuos.
          </p>
        </div>
        <div class="eng-right">
          <div class="eng-box">
            <div class="eng-title">Acústica integrada</div>
            <p class="eng-copy">Paneles textiles reciclados con absorción NRC 0,85 acoplados sin adhesivos químicos.</p>
          </div>
          <div class="eng-box">
            <div class="eng-title">Canalización oculta</div>
            <p class="eng-copy">Registro superior magnético con acceso completo a fuerza y datos en puestos dobles.</p>
          </div>
        </div>
      </div>
    </section>

    <footer class="ftr-a">
      <span>Atelier Kinetik · Madrid / Zúrich</span>
      <span class="tabular-nums">Diseño A · iframe sandbox</span>
    </footer>
  </div>
`;

const VERSION_B_HTML = `
  <style>
    ${COMMON_STYLES}
    body { background: #0B0C0F; }
    .page-b { min-height: 2240px; display: flex; flex-direction: column; justify-content: space-between; background: #0B0C0F; color: #F5F5F5; }
    .hdr-b { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: center; border-bottom: 1px solid #22242A; padding: 28px 64px; }
    .nav-b { display: flex; align-items: center; gap: 32px; font-size: 14px; color: #A1A1AA; }
    .brand-b { text-align: center; font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
    .cta-wrap-b { text-align: right; }
    .cta-hdr-b { display: inline-block; border-radius: 8px; border: 1px solid #32353E; background: #17191E; padding: 10px 20px; font-size: 14px; font-weight: 500; color: #F5F5F5; }
    .hero-b { padding: 96px 64px; text-align: center; }
    .kicker-b { margin: 0; font-size: 14px; font-weight: 500; color: #A1A1AA; }
    .h2-hero-b { margin: 20px auto 0; max-width: 896px; font-size: 60px; font-weight: 600; line-height: 1.08; letter-spacing: -0.025em; }
    .lead-b { margin: 24px auto 0; max-width: 672px; font-size: 20px; line-height: 1.6; color: #B4B6BE; }
    .actions-b { margin-top: 40px; display: flex; align-items: center; justify-content: center; gap: 20px; }
    .btn-primary-b { border-radius: 8px; background: #F5F5F5; color: #0E0E10; padding: 16px 28px; font-size: 16px; font-weight: 600; }
    .btn-sec-b { border-radius: 8px; border: 1px solid #2E3139; background: #14161B; padding: 16px 28px; font-size: 16px; font-weight: 500; color: #F5F5F5; }
    .sec-b { border-top: 1px solid #22242A; padding: 80px 64px; }
    .h3-b { margin: 0; font-size: 30px; font-weight: 600; }
    .tbl-wrap { margin-top: 32px; overflow: hidden; border-radius: 16px; border: 1px solid #22242A; background: #121419; }
    table { width: 100%; border-collapse: collapse; text-align: left; font-size: 16px; }
    thead tr { border-bottom: 1px solid #22242A; font-size: 12px; color: #A1A1AA; }
    th { padding: 20px 32px; font-weight: 500; }
    td { padding: 24px 32px; border-top: 1px solid #22242A; }
    .finishes-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 32px; }
    .finish-card { border-radius: 16px; border: 1px solid #22242A; background: #13151A; padding: 40px; }
    .finish-title { margin: 0; font-size: 24px; font-weight: 600; }
    .finish-copy { margin: 12px 0 0; font-size: 16px; line-height: 1.6; color: #B4B6BE; }
    .ftr-b { display: flex; align-items: center; justify-content: space-between; border-top: 1px solid #22242A; padding: 40px 64px; font-size: 14px; color: #A1A1AA; }
  </style>
  <div class="page-b">
    <div data-hero-region="true">
      <header class="hdr-b">
        <div class="nav-b">
          <span>Catálogo</span>
          <span>Tablas</span>
          <span>Showroom</span>
        </div>
        <div class="brand-b">Atelier Kinetik</div>
        <div class="cta-wrap-b">
          <span class="cta-hdr-b">Contacto técnico</span>
        </div>
      </header>
      <section class="hero-b">
        <p class="kicker-b">Diseño B · Hero centrado y comparativa · Viewport desktop</p>
        <h2 class="h2-hero-b">Sistemas de trabajo con ingeniería visible y plazos cerrados.</h2>
        <p class="lead-b">Comparativa directa de dimensiones, acabados y tiempos de entrega para equipamientos completos de arquitectura interior.</p>
        <div class="actions-b">
          <span class="btn-primary-b">Ver disponibilidad</span>
          <span class="btn-sec-b">Descargar fichas</span>
        </div>
      </section>
    </div>

    <section class="sec-b">
      <h3 class="h3-b">Especificaciones y tarifas de fabricación</h3>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Código</th>
              <th>Pieza</th>
              <th>Especificación</th>
              <th>Entrega</th>
              <th style="text-align:right;">Precio</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="tabular-nums" style="color:#A1A1AA;">AK-01</td>
              <td style="font-weight:600;">Módulo Prisma</td>
              <td style="color:#B4B6BE;">Aluminio mecanizado · 180 × 85 cm</td>
              <td class="tabular-nums" style="color:#B4B6BE;">3 semanas</td>
              <td class="tabular-nums" style="text-align:right;font-weight:600;">2.450 €</td>
            </tr>
            <tr>
              <td class="tabular-nums" style="color:#A1A1AA;">AK-02</td>
              <td style="font-weight:600;">Banco Trazado</td>
              <td style="color:#B4B6BE;">Fresno termotratado · 160 × 44 cm</td>
              <td class="tabular-nums" style="color:#B4B6BE;">2 semanas</td>
              <td class="tabular-nums" style="text-align:right;font-weight:600;">980 €</td>
            </tr>
            <tr>
              <td class="tabular-nums" style="color:#A1A1AA;">AK-03</td>
              <td style="font-weight:600;">Luminaria Eje</td>
              <td style="color:#B4B6BE;">Acero pavonado · 2700K CRI 95</td>
              <td class="tabular-nums" style="color:#B4B6BE;">2 semanas</td>
              <td class="tabular-nums" style="text-align:right;font-weight:600;">760 €</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="sec-b">
      <div class="finishes-grid">
        <div class="finish-card">
          <h4 class="finish-title">Aluminio anodizado negro</h4>
          <p class="finish-copy">Tratamiento superficial mate de alta resistencia al rayado para zonas de uso intensivo y mesas de proyecto.</p>
        </div>
        <div class="finish-card">
          <h4 class="finish-title">Fresno termotratado</h4>
          <p class="finish-copy">Madera maciza estabilizada térmicamente sin barnices plásticos, con mantenimiento sencillo al aceite natural.</p>
        </div>
      </div>
    </section>

    <footer class="ftr-b">
      <span>Atelier Kinetik · Edición profesional</span>
      <span class="tabular-nums">Diseño B · iframe sandbox</span>
    </footer>
  </div>
`;

export function createSampleVersionFile(version: VersionId): TextProjectFile {
  const bodyContent = version === 'A' ? VERSION_A_HTML : VERSION_B_HTML;
  const content = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="referrer" content="no-referrer" />
    <title>Vista previa Diseño ${version}</title>
  </head>
  <body>
    ${bodyContent}
  </body>
</html>`;

  return {
    path: 'index.html',
    type: 'html',
    content,
    sizeBytes: computeUtf8ByteLength(content),
  };
}

export function buildSamplePreviewHtml(options: {
  version: VersionId;
  previewId: string;
  studioOrigin: string;
}): string {
  const { version, previewId, studioOrigin } = options;
  const bodyContent = version === 'A' ? VERSION_A_HTML : VERSION_B_HTML;
  const runtimeScript = buildPreviewRuntimeScript(previewId, studioOrigin);

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="referrer" content="no-referrer" />
    <title>Vista previa Diseño ${version}</title>
  </head>
  <body>
    ${bodyContent}
    <script>${runtimeScript}<\/script>
  </body>
</html>`;
}
