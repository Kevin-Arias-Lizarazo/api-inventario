// First-run install request (C3). The token travels in the X-Install-Token header as well as in
// the form field: the API checks the header BEFORE reading the multipart body, so a wrong or
// stale token is refused without uploading a database or uploads ZIP of up to 10 MB each.

export const CABECERA_TOKEN_INSTALACION = 'X-Install-Token';
export const MENSAJE_TOKEN_INVALIDO = 'Token de instalación inválido';

// Install tokens are printable ASCII; anything else cannot travel in an HTTP header.
const TOKEN_IMPRIMIBLE = /^[\x21-\x7E]+$/;

/**
 * Sends the install form. Resolves with the HTTP outcome; rejects only on network failure.
 * @param {{ token: string, rootPassword: string, adminPassword?: string, db?: Blob | null, uploads?: Blob | null }} campos
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ ok: boolean, estado: number, datos: any }>}
 */
export async function enviarInstalacion(campos, fetchImpl = fetch) {
  const token = campos.token.trim();
  if (!TOKEN_IMPRIMIBLE.test(token)) {
    // Same answer the server would give, without a request the browser would refuse to build.
    return { ok: false, estado: 403, datos: { mensaje: MENSAJE_TOKEN_INVALIDO } };
  }
  const fd = new FormData();
  fd.append('tokenInstalacion', token);
  fd.append('rootPassword', campos.rootPassword);
  if (campos.adminPassword) fd.append('adminPassword', campos.adminPassword);
  if (campos.db) fd.append('db', campos.db);
  if (campos.uploads) fd.append('uploads', campos.uploads);
  const res = await fetchImpl('/api/instalacion/completar', {
    method: 'POST',
    body: fd,
    headers: { [CABECERA_TOKEN_INSTALACION]: token },
  });
  const datos = await res.json().catch(() => ({}));
  return { ok: res.ok, estado: res.status, datos };
}
