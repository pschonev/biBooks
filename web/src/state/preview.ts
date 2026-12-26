export type PreviewDevice = "phone" | "reader" | "tablet";

export interface PreviewDeviceOption {
  id: PreviewDevice;
  label: string;
  width: number;
}

export const PREVIEW_DEVICES: readonly PreviewDeviceOption[] = [
  { id: "phone", label: "Phone", width: 360 },
  { id: "reader", label: "E-reader", width: 600 },
  { id: "tablet", label: "Tablet", width: 820 },
];
export const DEFAULT_PREVIEW_DEVICE: PreviewDevice = "reader";
export const TEXT_SIZE_MIN = 80;
export const TEXT_SIZE_MAX = 160;
export const TEXT_SIZE_STEP = 10;
export const TEXT_SIZE_DEFAULT = 100;
export const PREVIEW_DEBOUNCE_MS = 300;
export const PREVIEW_STRESS_PAIRS = 60;

const PAGE_STYLE = "color-scheme:light;background:#fff;color:#000;";
/** Without it, links to notes resolve against the app's URL and load the app in the preview. */
const PREVIEW_BASE = '<base href="about:srcdoc">';
const PAGE_MARGIN_STYLE = "body{margin:0;padding:1rem;}";

export function clampTextSize(percent: number): number {
  return Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, Math.round(percent)));
}

export function previewWidth(device: PreviewDevice): number {
  const option = PREVIEW_DEVICES.find((d) => d.id === device);
  if (option === undefined) throw new Error(`Unknown preview device ${device}`);
  return option.width;
}

export function previewScale(available: number | null, frameWidth: number): number {
  if (available === null || available <= 0) return 1;
  return Math.min(1, available / frameWidth);
}

export function previewDocument(html: string, textSizePercent: number): string {
  const size = clampTextSize(textSizePercent);
  const extra = `${PREVIEW_BASE}<style>html{font-size:${size}%;${PAGE_STYLE}}${PAGE_MARGIN_STYLE}</style>`;
  const head = html.indexOf("</head>");
  return head < 0 ? extra + html : html.slice(0, head) + extra + html.slice(head);
}
