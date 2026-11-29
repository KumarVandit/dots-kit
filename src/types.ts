/** Catalog categories accepted by the native renderer. */
export type DotCategory = 0 | 1 | 2 | 3 | 4;
export type DotReaction = 'wave' | 'signature';
export type DotActivity = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type DotAppearance = Uint8Array;
export type ColorTarget = 'body' | { accessory: string };

export interface InspectionView {
  mode: 'play' | 'orbit' | 'pan';
  zoom: number;
  yaw: number;
  pitch: number;
  panX: number;
  panY: number;
}

export interface DotCatalogItem {
  id: string;
  title: string;
  thumbnail: string;
  slot: string;
  red: number;
  green: number;
  blue: number;
}
export interface DotPreset { id: string; title: string; appearance: string; }
export interface DotCatalog {
  catalogs: DotCatalogItem[][];
  presets: DotPreset[];
  hereCharacters: { id: string; title: string }[];
  accessoryColors: DotCatalogItem[];
  accessoryColorsById: Record<string, DotCatalogItem[]>;
}
export interface DotOption {
  id: string;
  title: string;
  slot: string;
  selected: boolean;
  available: boolean;
  thumbnail?: string;
  color?: string;
  colors?: { id: string; title: string; color: string }[];
  colorOverride?: string;
}
export interface DotPreview {
  state: Uint8Array;
  catalog: DotOption[][];
  presets: { id: string; title: string; thumbnail?: string | null }[];
  depth: number;
  preparation?: { pending?: boolean; failed?: boolean; background?: boolean };
}
export interface DotSnapshot { state: Uint8Array; png: Uint8Array; }
export interface DotOptions {
  preset?: string;
  /** Native ORBAST1 bytes. Takes priority over preset; copied on input. */
  appearance?: Uint8Array;
  /** Same-origin directory containing the copied orbit assets. Default: /orbit/. */
  assetsBase?: string;
  /** Enables a full canvas with orbit/pan/zoom. Omit for the original Play viewport. */
  view?: Partial<InspectionView>;
  onChange?: (appearance: Uint8Array, preview: DotPreview) => void;
  onViewChange?: (view: InspectionView) => void;
  onError?: (message: string) => void;
}
export interface DotHandle {
  /** Resolves after native preparation settles. False means the native engine rejected the choice. */
  select(category: DotCategory, id: string): Promise<boolean>;
  /** Restores copied native ORBAST1 bytes, preserving authored fitting and custom colors. */
  restore(appearance: Uint8Array): Promise<boolean>;
  /** An empty color restores the original paint. Native color IDs come from the catalog. */
  accessoryColor(accessory: string, id: string): Promise<boolean>;
  /** Apply a custom hex albedo to the body or an active native accessory. */
  color(hex: string, target?: ColorTarget): Promise<boolean>;
  /** Native result: 0 accepted, 1 busy, 2 unsupported, 3 unavailable. */
  reaction(kind: DotReaction): Promise<number>;
  /** Latest owned native appearance. Mutating the return value cannot alter the character. */
  state(): Uint8Array;
  /** A transparent native neutral-pose PNG, independent of the inspection camera. */
  snapshot(): Promise<DotSnapshot>;
  setView(view: Partial<InspectionView>): void;
  /** 0 returns to interactive Play. Values 1..9 select native activities. */
  setActivity(activity: DotActivity): Promise<void>;
  /** Releases listeners, pending promises, iframe, WASM and GPU resources. Idempotent. */
  destroy(): void;
}
