/** SHA-256 of the file as lowercase hex. Web Crypto: Workers and Node both have it. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource);
  let hex = '';
  for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

/** The same of several files together, whatever their order. */
export const sha256OfSet = (files: readonly { sha256: string }[]): Promise<string> =>
  sha256Hex(new TextEncoder().encode(files.map(({ sha256 }) => sha256).sort().join('\n')));
