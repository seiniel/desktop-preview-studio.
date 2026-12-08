import type { VersionBChatMessage, ViewportPreset, ZoomPercent } from '../types';

export const PROJECT_TITLE = 'Atelier Kinetik — Web Corporativa';

export const VIEWPORT_PRESETS: readonly ViewportPreset[] = [
  1280, 1366, 1440, 1920,
];

export const ZOOM_LEVELS: readonly ZoomPercent[] = [25, 50, 75, 100];

export const INITIAL_CHAT_MESSAGES: VersionBChatMessage[] = [
  {
    id: 'vb-1',
    role: 'user',
    targetVersion: 'A',
    timestamp: '11:02',
    content:
      'Haz que el hero en 1440 px tenga dos columnas equilibradas y un botón principal más contrastado.',
  },
  {
    id: 'vb-2',
    role: 'assistant',
    targetVersion: 'A',
    timestamp: '11:02',
    content:
      'Propuesta lista en Diseño A: retícula de 12 columnas en cabecera hero, botón principal claro (#F5F5F5 sobre #0E0E10) y métricas alineadas debajo.',
  },
  {
    id: 'vb-3',
    role: 'user',
    targetVersion: 'B',
    timestamp: '11:08',
    content:
      'En Diseño B prueba un encabezado centrado con tabla de especificaciones técnicas para comparar.',
  },
  {
    id: 'vb-4',
    role: 'assistant',
    targetVersion: 'B',
    timestamp: '11:08',
    content:
      'Diseño B actualizado con composición centrada, tarjetas de materiales y tabla comparativa. Puedes alternar A/B o abrir la comparación dividida.',
  },
];

export const QUICK_INSTRUCTIONS: readonly string[] = [
  'Aumentar espaciado entre secciones',
  'Destacar precios en la comparativa',
  'Compactar navegación superior en 1280 px',
];
