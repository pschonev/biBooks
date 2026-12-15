import { type RefObject, useEffect, useId, useRef, useState } from "react";
import type { EngineClient } from "../engine/client";
import type { AppState } from "../state/app";
import {
  DEFAULT_PREVIEW_DEVICE,
  PREVIEW_DEVICES,
  type PreviewDevice,
  TEXT_SIZE_DEFAULT,
  TEXT_SIZE_MAX,
  TEXT_SIZE_MIN,
  TEXT_SIZE_STEP,
  previewDocument,
  previewScale,
  previewWidth,
} from "../state/preview";
import { addsStress } from "../state/projectFile";
import { usePreview } from "../usePreview";
import { ERROR_TEXT, MUTED, SEGMENT, SEGMENT_ON } from "./ui";

const FRAME_PADDING = 20;
const MIN_SCREEN_HEIGHT = 360;
const STICKY_TOP = 16;
const BOTTOM_GAP = 40;
const STRESS_FAILED_NOTE = "Stress marks could not be added to the preview.";

interface LayoutPreviewProps {
  client: EngineClient | null;
  state: AppState;
}

interface Space {
  width: number | null;
  height: number | null;
}

function measure(element: HTMLElement): Space {
  const cardTop = (element.closest("section") ?? element).getBoundingClientRect().top;
  const offset = element.getBoundingClientRect().top - cardTop;
  return {
    width: element.clientWidth,
    height: window.innerHeight - Math.max(cardTop, STICKY_TOP) - offset - BOTTOM_GAP,
  };
}

function useSpace(): [RefObject<HTMLDivElement | null>, Space] {
  const ref = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState<Space>({ width: null, height: null });
  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const update = () => setSpace(measure(element));
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
    };
  }, []);
  return [ref, space];
}

export function LayoutPreview({ client, state }: LayoutPreviewProps) {
  const [device, setDevice] = useState<PreviewDevice>(DEFAULT_PREVIEW_DEVICE);
  const [textSize, setTextSize] = useState(TEXT_SIZE_DEFAULT);
  const sliderId = useId();
  const preview = usePreview(client, state);
  const [container, space] = useSpace();
  const frameWidth = previewWidth(device) + FRAME_PADDING;
  const scale = previewScale(space.width, frameWidth);
  const screenHeight = Math.max(
    MIN_SCREEN_HEIGHT,
    Math.round((space.height ?? 0) / scale) - FRAME_PADDING,
  );
  const frameHeight = screenHeight + FRAME_PADDING;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div role="group" aria-label="Preview width" className="inline-flex gap-1">
          {PREVIEW_DEVICES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={device === option.id}
              onClick={() => setDevice(option.id)}
              className={`${device === option.id ? SEGMENT_ON : SEGMENT} px-3 py-1.5 text-sm`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-sm">
          <label htmlFor={sliderId} className="font-medium">
            Text size
          </label>
          <input
            id={sliderId}
            type="range"
            min={TEXT_SIZE_MIN}
            max={TEXT_SIZE_MAX}
            step={TEXT_SIZE_STEP}
            value={textSize}
            onChange={(event) => setTextSize(Number(event.target.value))}
            className="w-40"
          />
          <span className="w-10 tabular-nums">{textSize}%</span>
        </div>
      </div>
      <p className={`text-xs ${MUTED}`}>
        Text size is only for the preview — e-readers let readers choose their own
        size.
      </p>
      {addsStress(state) && !preview.stressFailed && preview.html !== null && (
        <p className={`text-xs ${MUTED}`}>Showing stress marks.</p>
      )}
      {preview.stressFailed && (
        <p role="status" className={`text-xs ${MUTED}`}>
          {STRESS_FAILED_NOTE}
        </p>
      )}
      {preview.error !== null && (
        <p role="alert" className={ERROR_TEXT}>
          {preview.error}
        </p>
      )}
      <div ref={container} className="w-full">
        <div
          className="mx-auto"
          style={{ width: frameWidth * scale, height: frameHeight * scale }}
        >
          <div
            className="relative rounded-2xl border-4 border-bezel bg-bezel p-1.5 ring-1 ring-slate-500"
            style={{
              width: frameWidth,
              height: frameHeight,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
            }}
          >
            {preview.html !== null && (
              <iframe
                title="Preview of the finished book"
                sandbox=""
                srcDoc={previewDocument(preview.html, textSize)}
                className="block w-full rounded-lg bg-[#fff]"
                style={{ height: screenHeight }}
              />
            )}
            {preview.html === null && (
              <div
                className="flex items-center justify-center rounded-lg bg-[#fff] text-sm text-[#555]"
                style={{ height: screenHeight }}
              >
                {preview.loading ? "Preparing the preview…" : "No preview yet"}
              </div>
            )}
            {preview.loading && preview.html !== null && (
              <span
                role="status"
                className="absolute right-4 top-4 rounded-full bg-bezel px-2 py-0.5 text-xs text-slate-50"
              >
                Updating…
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
