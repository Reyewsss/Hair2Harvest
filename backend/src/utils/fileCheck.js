// The browser's stated file type can't be trusted, so check the bytes the file starts with.
const SIGNATURES = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
};

export const contentMatches = (buffer, mimetype) =>
  Boolean(SIGNATURES[mimetype]?.every((byte, i) => buffer?.[i] === byte));

/** True for a base64 "data:" URL that really holds a JPG or PNG (collection proof photos). */
export function isImageDataUrl(value) {
  const match = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(value));
  return Boolean(match) && contentMatches(Buffer.from(match[2].slice(0, 16), "base64"), match[1]);
}
