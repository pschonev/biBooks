import { PDF_MESSAGE, UNSUPPORTED_MESSAGE } from "./errors";

export const PASTED_FILE_NAME = "pasted-text.txt";

export interface SideInput {
  name: string;
  bytes: Uint8Array;
  text: string | null;
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

export function isEpub(name: string): boolean {
  return extensionOf(name) === ".epub";
}

export function fileStem(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export function checkFileName(name: string): string | null {
  const extension = extensionOf(name);
  if (extension === ".pdf") return PDF_MESSAGE;
  if (extension === ".epub" || extension === ".txt") return null;
  return UNSUPPORTED_MESSAGE;
}

export function makeInput(name: string, bytes: Uint8Array): SideInput {
  return {
    name,
    bytes,
    text: isEpub(name) ? null : new TextDecoder().decode(bytes),
  };
}

export function makePastedInput(text: string): SideInput {
  return makeInput(PASTED_FILE_NAME, new TextEncoder().encode(text));
}
