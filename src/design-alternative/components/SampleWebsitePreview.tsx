import type { AltCheckpoint, VersionId, ViewportPreset } from '../types';

interface SampleWebsitePreviewProps {
  version: VersionId;
  viewportWidth: ViewportPreset;
  activeCheckpoint: AltCheckpoint;
}

const COLLECTION_ITEMS = [
  {
    code: 'NF-01',
    name: 'Mesa Monolito',
    material: 'Roble ahumado y acero cepillado',
    dimensions: '240 × 100 × 74 cm',
    leadTime: '4 semanas',
    price: '2.850 €',
  },
  {
    code: 'NF-02',
    name: 'Silla Tenso',
    material: 'Aluminio anodizado y cuero vegetal',
    dimensions: '54 × 51 × 78 cm',
    leadTime: '2 semanas',
    price: '690 €',
  },
  {
    code: 'NF-03',
    name: 'Lámpara Arco',
    material: 'Latón mate y difusor opalino',
    dimensions: '135 × 38 × 195 cm',
    leadTime: '3 semanas',
    price: '1.140 €',
  },
];

export function SampleWebsitePreview({
  version,
  viewportWidth,
  activeCheckpoint,
}: SampleWebsitePreviewProps) {
  const highContrastCta = activeCheckpoint.variantStyle === 'high-contrast-cta';
  const tightGrid = activeCheckpoint.variantStyle === 'tight-grid';

  if (version === 'A') {
    return (
      <div className="flex min-h-[1880px] flex-col justify-between bg-[#101012] text-[#F4F2EE]">
        {/* Cabecera de sitio web de ejemplo */}
        <header className="flex items-center justify-between border-b border-[#26262A] px-16 py-7">
          <span className="text-xl font-semibold tracking-tight text-[#F4F2EE]">
            Nordik Forma
          </span>
          <nav
            aria-label="Navegación del sitio previsualizado"
            className="flex items-center gap-10 text-sm font-medium text-[#B8B5AE]"
          >
            <span>Colección</span>
            <span>Materiales</span>
            <span>Estudio</span>
            <span>Contacto</span>
          </nav>
          <span className="border-b border-[#F4F2EE] pb-0.5 text-sm font-medium text-[#F4F2EE]">
            Solicitar dossier
          </span>
        </header>

        {/* Hero Editorial Asimétrico (Diseño A) */}
        <section className="grid grid-cols-12 items-stretch gap-12 px-16 py-20">
          <div className="col-span-7 flex flex-col justify-between">
            <div>
              <p className="text-sm font-medium text-[#A1A1AA]">
                Diseño A · Editorial asimétrico · {viewportWidth} px
              </p>
              <h1 className="mt-5 text-6xl font-semibold leading-[1.06] tracking-tight text-[#F4F2EE]">
                Mobiliario de precisión para espacios de trabajo serenos.
              </h1>
              <p className="mt-6 max-w-2xl text-xl leading-relaxed text-[#B8B5AE]">
                Piezas producidas en series cortas con tolerancias milimétricas,
                maderas europeas certificadas y ensambles mecánicos reparables.
              </p>
            </div>

            <div className="mt-12 flex items-center gap-6">
              <span
                className={`inline-flex items-center rounded-lg px-7 py-4 text-base font-semibold ${
                  highContrastCta
                    ? 'bg-[#F5F5F5] text-[#080808]'
                    : 'border border-[#3A3A40] bg-[#232327] text-[#F5F5F5]'
                }`}
              >
                Explorar catálogo 2026
              </span>
              <span className="text-base text-[#B8B5AE]">
                Entrega directa desde estudio · {activeCheckpoint.label}
              </span>
            </div>
          </div>

          <div className="col-span-5 flex flex-col justify-between rounded-2xl border border-[#26262A] bg-[#18181B] p-10">
            <svg
              viewBox="0 0 360 220"
              className="w-full rounded-xl bg-[#101012]"
              aria-hidden="true"
            >
              <rect x="36" y="76" width="288" height="14" rx="2" fill="#E4E1DA" />
              <rect x="64" y="90" width="12" height="92" fill="#6E6D68" />
              <rect x="284" y="90" width="12" height="92" fill="#6E6D68" />
              <circle cx="268" cy="48" r="18" fill="none" stroke="#FF3B3B" strokeWidth="2.5" />
              <line x1="36" y1="182" x2="324" y2="182" stroke="#2D2D32" strokeWidth="1.5" />
            </svg>

            <div className="mt-8 grid grid-cols-3 gap-6 border-t border-[#26262A] pt-6">
              <div>
                <div className="text-xs text-[#A1A1AA]">Garantía estructural</div>
                <div className="tabular-nums mt-1 text-2xl font-semibold">
                  15 años
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A1A1AA]">Piezas reparables</div>
                <div className="tabular-nums mt-1 text-2xl font-semibold">
                  100 %
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A1A1AA]">Plazo medio</div>
                <div className="tabular-nums mt-1 text-2xl font-semibold">
                  3 sem.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Retícula de colección */}
        <section className="border-t border-[#26262A] px-16 py-16">
          <div className="flex items-end justify-between">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight">
                Serie arquitectónica
              </h2>
              <p className="mt-2 text-base text-[#A1A1AA]">
                Tres piezas esenciales diseñadas para durar décadas.
              </p>
            </div>
            <span className="tabular-nums text-sm text-[#A1A1AA]">
              3 referencias disponibles
            </span>
          </div>

          <div
            className={`mt-10 grid grid-cols-3 ${
              tightGrid ? 'gap-5' : 'gap-8'
            }`}
          >
            {COLLECTION_ITEMS.map((item) => (
              <article
                key={item.code}
                className="flex flex-col justify-between rounded-xl border border-[#26262A] bg-[#161619] p-8"
              >
                <div>
                  <div className="tabular-nums text-xs text-[#A1A1AA]">
                    {item.code} · {item.leadTime}
                  </div>
                  <h3 className="mt-3 text-2xl font-semibold text-[#F4F2EE]">
                    {item.name}
                  </h3>
                  <p className="mt-2 text-base text-[#B8B5AE]">
                    {item.material}
                  </p>
                </div>
                <div className="mt-8 flex items-baseline justify-between border-t border-[#26262A] pt-5">
                  <span className="tabular-nums text-sm text-[#A1A1AA]">
                    {item.dimensions}
                  </span>
                  <span className="tabular-nums text-lg font-semibold text-[#F4F2EE]">
                    {item.price}
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Bloque técnico inferior */}
        <section className="border-t border-[#26262A] bg-[#141417] px-16 py-16">
          <div className="grid grid-cols-12 items-center gap-10">
            <div className="col-span-8">
              <h2 className="text-3xl font-semibold">
                Especificaciones técnicas para arquitectos
              </h2>
              <p className="mt-3 max-w-2xl text-base text-[#B8B5AE]">
                Planos CAD, fichas de acabados y muestras físicas de aluminio
                anodizado o roble ahumado disponibles bajo solicitud.
              </p>
            </div>
            <div className="col-span-4 text-right">
              <span className="inline-block rounded-lg border border-[#3A3A40] bg-[#202024] px-6 py-3.5 text-sm font-medium text-[#F4F2EE]">
                Descargar fichas técnicas
              </span>
            </div>
          </div>
        </section>

        <footer className="flex items-center justify-between border-t border-[#26262A] px-16 py-8 text-sm text-[#A1A1AA]">
          <span>Nordik Forma · Taller Madrid / Copenhague</span>
          <span className="tabular-nums">
            Diseño A · {activeCheckpoint.label} · {viewportWidth} px
          </span>
        </footer>
      </div>
    );
  }

  /* Variante B: Catálogo Modular Centrado */
  return (
    <div className="flex min-h-[1880px] flex-col justify-between bg-[#0E0F12] text-[#F5F5F5]">
      <header className="grid grid-cols-3 items-center border-b border-[#23252C] px-16 py-7">
        <div className="flex items-center gap-8 text-sm text-[#A1A1AA]">
          <span>Catálogo</span>
          <span>Plazos</span>
          <span>Taller</span>
        </div>
        <div className="text-center text-xl font-semibold tracking-tight text-[#F5F5F5]">
          Nordik Forma
        </div>
        <div className="text-right text-sm font-medium text-[#F5F5F5]">
          Contacto profesional
        </div>
      </header>

      {/* Hero centrado (Diseño B) */}
      <section className="px-16 py-20 text-center">
        <p className="text-sm font-medium text-[#A1A1AA]">
          Diseño B · Catálogo modular centrado · {viewportWidth} px
        </p>
        <h1 className="mx-auto mt-5 max-w-4xl text-6xl font-semibold leading-[1.08] tracking-tight text-[#F5F5F5]">
          Sistemas modulares diseñados para estudios exigentes.
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-xl leading-relaxed text-[#B4B7C2]">
          Comparativa directa de dimensiones, materiales y tiempos de entrega
          para proyectos de arquitectura interior.
        </p>
        <div className="mt-10 flex items-center justify-center gap-4">
          <span
            className={`rounded-lg px-7 py-4 text-base font-semibold ${
              highContrastCta
                ? 'bg-[#F5F5F5] text-[#080808]'
                : 'border border-[#383B44] bg-[#1E2027] text-[#F5F5F5]'
            }`}
          >
            Ver disponibilidad
          </span>
          <span className="rounded-lg border border-[#2C2E36] bg-[#15171C] px-7 py-4 text-base font-medium text-[#F5F5F5]">
            Solicitar muestras
          </span>
        </div>
      </section>

      {/* Comparativa en 2 columnas destacadas */}
      <section className="border-t border-[#23252C] px-16 py-16">
        <div className="grid grid-cols-2 gap-8">
          <div className="rounded-2xl border border-[#23252C] bg-[#15171C] p-10">
            <span className="text-xs font-medium text-[#A1A1AA]">
              Edición estudio
            </span>
            <h2 className="mt-3 text-3xl font-semibold">
              Acabado roble ahumado
            </h2>
            <p className="mt-3 text-base text-[#B4B7C2]">
              Tratamiento al aceite natural mate con cantos biselados a 45
              grados y subestructura de acero oculta.
            </p>
            <div className="mt-8 border-t border-[#23252C] pt-5 text-sm text-[#A1A1AA]">
              Disponible en anchos de 180, 220 y 240 cm
            </div>
          </div>

          <div className="rounded-2xl border border-[#23252C] bg-[#15171C] p-10">
            <span className="text-xs font-medium text-[#A1A1AA]">
              Edición contract
            </span>
            <h2 className="mt-3 text-3xl font-semibold">
              Aluminio anodizado negro
            </h2>
            <p className="mt-3 text-base text-[#B4B7C2]">
              Perfil extruido reciclado de alta rigidez, ideal para mesas de
              reunión y puestos técnicos continuos.
            </p>
            <div className="mt-8 border-t border-[#23252C] pt-5 text-sm text-[#A1A1AA]">
              Canalización eléctrica integrada sin cables visibles
            </div>
          </div>
        </div>
      </section>

      {/* Tabla comparativa con cifras tabulares */}
      <section className="border-t border-[#23252C] px-16 py-16">
        <h2 className="text-2xl font-semibold">
          Plazos de fabricación y tarifas
        </h2>
        <div className="mt-6 overflow-hidden rounded-xl border border-[#23252C] bg-[#15171C]">
          <table className="w-full text-left text-base">
            <thead className="border-b border-[#23252C] text-xs text-[#A1A1AA]">
              <tr>
                <th className="px-6 py-4 font-medium">Referencia</th>
                <th className="px-6 py-4 font-medium">Pieza</th>
                <th className="px-6 py-4 font-medium">Dimensiones</th>
                <th className="px-6 py-4 font-medium">Entrega</th>
                <th className="px-6 py-4 text-right font-medium">Precio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#23252C]">
              {COLLECTION_ITEMS.map((item) => (
                <tr key={item.code}>
                  <td className="tabular-nums px-6 py-5 text-[#A1A1AA]">
                    {item.code}
                  </td>
                  <td className="px-6 py-5 font-medium text-[#F5F5F5]">
                    {item.name}
                  </td>
                  <td className="tabular-nums px-6 py-5 text-[#B4B7C2]">
                    {item.dimensions}
                  </td>
                  <td className="tabular-nums px-6 py-5 text-[#B4B7C2]">
                    {item.leadTime}
                  </td>
                  <td className="tabular-nums px-6 py-5 text-right font-semibold text-[#F5F5F5]">
                    {item.price}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="flex items-center justify-between border-t border-[#23252C] px-16 py-8 text-sm text-[#A1A1AA]">
        <span>Nordik Forma · Catálogo modular</span>
        <span className="tabular-nums">
          Diseño B · {activeCheckpoint.label} · {viewportWidth} px
        </span>
      </footer>
    </div>
  );
}
