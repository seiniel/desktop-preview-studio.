export type ViewportPreset = 1280 | 1366 | 1440 | 1920;

export type ZoomPercent = 25 | 50 | 75 | 100;

export type ZoomMode = 'fit' | 'manual';

export type VersionId = 'A' | 'B';

export type AITargetVersion = VersionId | 'both';

export type MobileTab = 'preview' | 'chat';

export type ABViewMode = 'tabs' | 'split';

export type OrientationPreference = 'auto' | 'portrait' | 'landscape';

export type DetectedOrientation = 'portrait' | 'landscape';

export type ScrollCommandType =
  | 'up'
  | 'down'
  | 'top'
  | 'bottom'
  | 'reset'
  | 'percent';

export interface ScrollCommand {
  id: number;
  type: ScrollCommandType;
  percent?: number;
}

export interface ScrollMetrics {
  scrollTop: number;
  scrollLeft: number;
  scrollPercentY: number;
  maxScrollY: number;
  maxScrollX: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  targetVersion: AITargetVersion;
  content: string;
  timestamp: string;
}
