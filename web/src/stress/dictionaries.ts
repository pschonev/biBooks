import type { Dictionaries } from "./models";

const LETTER_ACCENTS: Readonly<Record<string, string>> = { о: "+о", О: "+О" };
const EXTRA_OMOGRAPHS: Readonly<Record<string, readonly string[]>> = {
  коса: ["к+оса", "кос+а"],
};

export interface RawDictionaries {
  accents: Record<string, string>;
  omographs: Record<string, string[]>;
  yoWords: Record<string, string>;
  yoHomographs: Record<string, string>;
}

export async function gunzipText(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

export function buildDictionaries(raw: RawDictionaries): Dictionaries {
  return {
    accents: new Map([
      ...Object.entries(raw.accents),
      ...Object.entries(LETTER_ACCENTS),
    ]),
    omographs: new Map([
      ...Object.entries(raw.omographs),
      ...Object.entries(EXTRA_OMOGRAPHS),
    ]),
    yoWords: new Map(Object.entries(raw.yoWords)),
    yoHomographs: new Map(Object.entries(raw.yoHomographs)),
  };
}
