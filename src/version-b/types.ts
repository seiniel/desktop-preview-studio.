export type SimulatorViewportMode =
  | 'auto'
  | 'mobile-portrait'
  | 'mobile-landscape'
  | 'desktop-fullscreen';

export type ResolvedLayout =
  | 'mobile-portrait'
  | 'mobile-landscape'
  | 'desktop-fullscreen';

export type ViewportPreset = 1280 | 1366 | 1440 | 1920;

export type ZoomPercent = 25 | 50 | 75 | 100;

export type ZoomMode = 'fit' | 'manual';

export type VersionId = 'A' | 'B';

export type AITargetVersion = VersionId | 'both';

export type CompareMode = 'single' | 'split';

export type ProjectSourceKind = 'blank' | 'sample' | 'static' | 'external-url';

export type TextFileKind = 'html' | 'css' | 'js' | 'other';

export interface TextProjectFile {
  path: string;
  type: TextFileKind;
  content: string;
  sizeBytes: number;
}

export interface BinaryAssetRef {
  path: string;
  type: 'asset';
  blobHash: string;
  mimeType: string;
  sizeBytes: number;
}

export type ProjectFile = TextProjectFile | BinaryAssetRef;

export interface StoredBlobRecord {
  sha256: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  refCount: number;
}

export interface VersionCheckpoint {
  id: string;
  createdAt: number;
  summary: string;
  files: ProjectFile[];
  entryFile: string;
}

export interface DesignVersion {
  id: VersionId;
  name: string;
  files: ProjectFile[];
  entryFile: string;
  checkpoints: VersionCheckpoint[];
  updatedAt: number;
}

export type SupportedReferenceImageMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif';

export interface ChatReferenceImageAttachment {
  id: string;
  name: string;
  mimeType: SupportedReferenceImageMime;
  dataUrl: string;
  sizeBytes: number;
}

export interface WebSearchSource {
  title: string;
  url: string;
}

export interface VersionBChatMessage {
  id: string;
  role: 'user' | 'assistant';
  targetVersion: AITargetVersion;
  timestamp: string;
  content: string;
  modelUsed?: string;
  pendingReviewId?: string;
  attachments?: ChatReferenceImageAttachment[];
  webSources?: WebSearchSource[];
  webSearchQueries?: string[];
}

export interface VersionBProject {
  id: string;
  name: string;
  sourceKind: ProjectSourceKind;
  externalUrl?: string;
  createdAt: number;
  updatedAt: number;
  /** Incrementa en cada modificación persistente del proyecto. */
  revision?: number;
  lastOpenedAt: number;
  activeVersion: VersionId;
  versions: Record<VersionId, DesignVersion>;
  totalSizeBytes: number;
  allowedExternalScripts: string[];
  messages: VersionBChatMessage[];
}
