/**
 * Reads a local file:// photo into bytes without a base64 round trip.
 * Primary: fetch(uri).arrayBuffer(). Fallback: XMLHttpRequest with responseType 'arraybuffer' (also supported by React Native for
 * local files). Empty results are rejected so a blank photo can never be uploaded as evidence.
 */
export type ByteReaders = {
  viaFetch(uri: string): Promise<ArrayBuffer>;
  viaXhr(uri: string): Promise<ArrayBuffer>;
};

export const defaultReaders: ByteReaders = {
  viaFetch: async uri => (await fetch(uri)).arrayBuffer(),
  viaXhr: uri => new Promise<ArrayBuffer>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.onload = () => resolve(xhr.response as ArrayBuffer);
    xhr.onerror = () => reject(new Error('Could not read the photo file.'));
    xhr.responseType = 'arraybuffer';
    xhr.open('GET', uri, true);
    xhr.send(null);
  }),
};

export async function readLocalFileBytes(uri: string, readers: ByteReaders = defaultReaders): Promise<{ bytes: ArrayBuffer; method: 'fetch' | 'xhr' }> {
  try {
    const bytes = await readers.viaFetch(uri);
    if (bytes && bytes.byteLength > 0) return { bytes, method: 'fetch' };
  } catch { /* fall through to the XHR reader */ }
  const bytes = await readers.viaXhr(uri);
  if (!bytes || bytes.byteLength === 0) throw new Error('The photo file was empty. Please retake the photo.');
  return { bytes, method: 'xhr' };
}
