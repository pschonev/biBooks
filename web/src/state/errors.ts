export const PDF_MESSAGE =
  "PDF files aren't supported. Please convert it to EPUB or TXT first, for example with Calibre.";
export const UNSUPPORTED_MESSAGE =
  "This file type isn't supported. Please use an EPUB or TXT file.";
export const BAD_PROJECT_MESSAGE =
  "This doesn't look like a biBooks project file, or it is damaged. Please choose a file ending in .bibooks.json that was saved from biBooks.";

const RULES: readonly (readonly [RegExp, string])[] = [
  [/PDF is not supported/i, PDF_MESSAGE],
  [/Unsupported file type/i, UNSUPPORTED_MESSAGE],
  [
    /Not a valid EPUB/i,
    "This EPUB could not be opened. The file may be damaged or copy-protected.",
  ],
  [
    /codec can't decode|UnicodeDecodeError/i,
    "This text file could not be read. Please save it as UTF-8 text and try again.",
  ],
  [
    /ValidationError|msgspec\.DecodeError|JSON is malformed|alignment pair|are not in any pair|is a duplicate or out of order|chapter start .* points to/i,
    BAD_PROJECT_MESSAGE,
  ],
  [
    /Failed to fetch|NetworkError|Load failed/i,
    "A download failed. Please check your internet connection and try again.",
  ],
];

export function friendlyError(message: string): string {
  const rule = RULES.find(([pattern]) => pattern.test(message));
  return rule === undefined ? message : rule[1];
}
