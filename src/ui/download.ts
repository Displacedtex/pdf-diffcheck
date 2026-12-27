/**
 * Hands what was made to the browser as a file to save. It is made here, in
 * the page, and goes nowhere else.
 */
export function download(fileName: string, mimeType: string, content: string | readonly Uint8Array[]): void {
  const url = URL.createObjectURL(new Blob(typeof content === 'string' ? [content] : (content as readonly Uint8Array<ArrayBuffer>[]).slice(), { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The download has its own reference by now.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
