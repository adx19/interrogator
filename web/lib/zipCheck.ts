// Checks a chosen file before it is uploaded. The worker checks again (and counts files).

export const MAX_ZIP_BYTES = 50 * 1024 * 1024; // the worker's limit

const ZIP_TYPES = new Set([
  "",
  "application/zip",
  "application/x-zip-compressed",
  "application/x-zip",
  "multipart/x-zip",
]);

export function checkZip(file: {
  name: string;
  size: number;
  type: string;
}): string | null {
  if (!/.\.zip$/i.test(file.name) || !ZIP_TYPES.has(file.type))
    return "Choose a .zip file.";
  if (file.size === 0) return "This file is empty.";
  if (file.size > MAX_ZIP_BYTES) return "This file is larger than 50 MB.";
  return null;
}
