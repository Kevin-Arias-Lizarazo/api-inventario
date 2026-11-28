// @ts-check
// C18: temporary files (multipart uploads in progress, uploads ZIP export) live in DATA_DIR/tmp,
// on the data volume, never in /tmp: in production /tmp is a tmpfs (RAM), so large uploads or
// ZIPs could exhaust the memory of a modest on-premise PC. The folder is private (0700) and
// emptied at every start. Nothing that must survive a restart lives there: the pending restore
// is staged next to the database (plataforma/db/respaldo.js) and config rejects any data path
// inside this folder.
import { chmod, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';

/**
 * Creates the folder if missing, applies mode 0700 and removes everything left inside it
 * (uploads of requests cut by a crash or a restart).
 * @param {string} dir
 * @returns {Promise<number>} entries removed
 */
export const prepararDirTemporal = async (dir) => {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // mkdir's mode is filtered by the umask and ignored when the folder already exists.
  await chmod(dir, 0o700);
  const restos = await readdir(dir);
  // rm never follows symbolic links: a link left inside is removed, not its target.
  await Promise.all(restos.map((nombre) => rm(path.join(dir, nombre), { recursive: true, force: true })));
  return restos.length;
};
