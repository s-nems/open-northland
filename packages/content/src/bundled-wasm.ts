/** A WebAssembly binary bundled beside a worker, or `unavailable` as the reason it is not. */
export async function bundledWasm(url: string, unavailable: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(unavailable);
  return response.arrayBuffer();
}
