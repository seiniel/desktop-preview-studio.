import type { AltChatMessage, AltCheckpoint } from '../types';

export const SAMPLE_PROJECT_NAME = 'Nordik Forma — Catálogo Studio';

export const VIEWPORT_PRESETS = [1280, 1366, 1440, 1920] as const;

export const ZOOM_LEVELS = [25, 50, 75, 100] as const;

export const INITIAL_ALT_MESSAGES: AltChatMessage[] = [
  {
    id: 'alt-m1',
    role: 'user',
    targetVersion: 'A',
    timestamp: '10:14',
    content:
      'En 1440 px, da más aire al bloque hero y sube el contraste del botón principal para que destaque sobre la piedra oscura.',
  },
  {
    id: 'alt-m2',
    role: 'assistant',
    targetVersion: 'A',
    timestamp: '10:14',
    content:
      'Propuesta aplicada en Diseño A: se amplió el espaciado vertical del hero y se actualizó el botón principal a fondo claro (#F5F5F5) con texto oscuro (#080808) para superar 15:1 de contraste WCAG AA.',
    diffPreview: {
      file: 'styles/hero.css',
      summary: '+4 líneas / -2 líneas en .hero-cta y .hero-grid',
      lines: [
        { kind: 'ctx', text: '.hero-cta {' },
        { kind: 'del', text: '-  background: #2A2A2A; color: #F5F5F5;' },
        { kind: 'add', text: '+  background: #F5F5F5; color: #080808;' },
        { kind: 'ctx', text: '  padding: 14px 28px;' },
      ],
    },
  },
  {
    id: 'alt-m3',
    role: 'user',
    targetVersion: 'B',
    timestamp: '10:19',
    content:
      'Para la variante B, prueba una composición centrada con tabla de plazos de entrega y precios en columnas alineadas.',
  },
  {
    id: 'alt-m4',
    role: 'assistant',
    targetVersion: 'B',
    timestamp: '10:19',
    content:
      'Diseño B actualizado con cabecera centrada, ficha de especificaciones y tabla comparativa con cifras tabulares lista para revisar frente a Diseño A.',
    diffPreview: {
      file: 'index.html',
      summary: '+18 líneas / -9 líneas en sección #coleccion',
      lines: [
        { kind: 'del', text: '- <section class="editorial-split">' },
        { kind: 'add', text: '+ <section class="centered-showcase">' },
        { kind: 'add', text: '+   <table class="specs-tabular">' },
      ],
    },
  },
];

export const SAMPLE_CHECKPOINTS: AltCheckpoint[] = [
  {
    id: 'cp-a3',
    version: 'A',
    label: 'Checkpoint 3',
    timestamp: '10:14',
    summary: 'Contraste alto en CTA principal y hero de 1440 px',
    variantStyle: 'high-contrast-cta',
  },
  {
    id: 'cp-a2',
    version: 'A',
    label: 'Checkpoint 2',
    timestamp: '10:08',
    summary: 'Retícula compacta de 3 piezas arquitectónicas',
    variantStyle: 'tight-grid',
  },
  {
    id: 'cp-a1',
    version: 'A',
    label: 'Checkpoint 1',
    timestamp: '09:55',
    summary: 'Maquetación editorial asimétrica inicial',
    variantStyle: 'baseline',
  },
  {
    id: 'cp-b2',
    version: 'B',
    label: 'Checkpoint 2',
    timestamp: '10:19',
    summary: 'Hero centrado y tabla comparativa con cifras tabulares',
    variantStyle: 'high-contrast-cta',
  },
  {
    id: 'cp-b1',
    version: 'B',
    label: 'Checkpoint 1',
    timestamp: '10:12',
    summary: 'Duplicado aislado desde Diseño A',
    variantStyle: 'baseline',
  },
];

export const QUICK_PROMPT_SUGGESTIONS: readonly string[] = [
  'Compacta el espaciado de la galería en 1280 px',
  'Destaca el enlace de contacto en la cabecera',
  'Aumenta la legibilidad del pie de página en 1920 px',
];
