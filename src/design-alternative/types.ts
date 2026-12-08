export type ExperienceMode =
  | 'desktop-fullscreen'
  | 'mobile-portrait'
  | 'mobile-landscape';

export type ViewportPreset = 1280 | 1366 | 1440 | 1920;

export type ZoomPercent = 25 | 50 | 75 | 100;

export type ZoomMode = 'fit' | 'manual';

export type VersionId = 'A' | 'B';

export type AITargetVersion = VersionId | 'both';

export type CompareMode = 'single' | 'split';

export type MobileViewTab = 'preview' | 'chat';

export type ScrollAction =
  | 'up'
  | 'down'
  | 'top'
  | 'bottom'
  | 'reset'
  | 'percent';

export interface ScrollInstruction {
  id: number;
  action: ScrollAction;
  percent?: number;
}

export interface AltChatMessage {
  id: string;
  role: 'user' | 'assistant';
  targetVersion: AITargetVersion;
  timestamp: string;
  content: string;
  diffPreview?: {
    file: string;
    summary: string;
    lines: Array<{ kind: 'add' | 'del' | 'ctx'; text: string }>;
  };
}

export interface AltCheckpoint {
  id: string;
  version: VersionId;
  label: string;
  timestamp: string;
  summary: string;
  variantStyle: 'baseline' | 'high-contrast-cta' | 'tight-grid';
}
