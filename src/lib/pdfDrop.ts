/** Browser tabs often provide a URL, not a file. Never turn a file:// URL
 * into filesystem access, or forward cookies to the source site. */
export function droppedUrl(data: DataTransfer): URL | null {
  const uri = data.getData("text/uri-list").split(/\r?\n/).find(s => s.trim() && !s.startsWith("#"));
  try { return new URL((uri || data.getData("text/plain")).trim()); }
  catch { return null; }
}

const MAX_BYTES = 32 * 1024 * 1024;
export async function publicPdf(url: URL): Promise<File> {
  if (url.protocol !== "https:" || url.username || url.password) throw Error("Ese enlace no entrega el archivo.");
  const res = await fetch(url.href, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20_000) });
  if (!res.ok || !res.body) throw Error("El sitio no permitió descargar el PDF.");
  const tooBig = "Para un PDF de más de 32 MB, usá el archivo descargado.";
  const reader = res.body.getReader();
  const parts: ArrayBuffer[] = [];
  let bytes = 0;
  try {
    if (Number(res.headers.get("content-length")) > MAX_BYTES) throw Error(tooBig);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) throw Error(tooBig);
      parts.push(new Uint8Array(value).buffer);
    }
  } finally { await reader.cancel(); }
  const blob = new Blob(parts, { type: "application/pdf" });
  if (!(await blob.slice(0, 1024).text()).includes("%PDF-")) throw Error("El enlace no devolvió un PDF.");
  const last = (res.url ? new URL(res.url) : url).pathname.split("/").pop() || "Apunte";
  const name = decodeURIComponent(last).replace(/[/\\]/g, "_");
  return new File([blob], /\.pdf$/i.test(name) ? name : `${name}.pdf`, { type: blob.type });
}
