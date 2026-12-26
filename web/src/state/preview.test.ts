import { describe, expect, it } from "vitest";
import {
  TEXT_SIZE_MAX,
  TEXT_SIZE_MIN,
  clampTextSize,
  previewDocument,
  previewScale,
  previewWidth,
} from "./preview";

describe("preview", () => {
  it("maps devices to their widths", () => {
    expect(previewWidth("phone")).toBe(360);
    expect(previewWidth("reader")).toBe(600);
    expect(previewWidth("tablet")).toBe(820);
  });

  it("clamps the text size", () => {
    expect(clampTextSize(10)).toBe(TEXT_SIZE_MIN);
    expect(clampTextSize(500)).toBe(TEXT_SIZE_MAX);
    expect(clampTextSize(104.6)).toBe(105);
  });

  it("scales the frame down to fit but never up", () => {
    expect(previewScale(null, 620)).toBe(1);
    expect(previewScale(1000, 620)).toBe(1);
    expect(previewScale(310, 620)).toBe(0.5);
  });

  it("injects the text size before the head closes", () => {
    const html = "<html><head><title>t</title></head><body>x</body></html>";
    const doc = previewDocument(html, 120);
    expect(doc).toContain("html{font-size:120%;");
    expect(doc.indexOf("font-size:120%")).toBeLessThan(doc.indexOf("</head>"));
    expect(doc.endsWith("<body>x</body></html>")).toBe(true);
  });

  it("keeps links to notes inside the preview", () => {
    const doc = previewDocument("<html><head></head><body>x</body></html>", 100);
    expect(doc).toContain('<head><base href="about:srcdoc">');
  });
});
