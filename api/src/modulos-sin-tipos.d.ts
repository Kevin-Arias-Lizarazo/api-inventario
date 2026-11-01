// Minimal declarations for third-party packages without bundled types (no @types installed).
// Each one is wrapped in src/dependencias or src/plataforma, so the loose typing stays at the edge.
// Replace with the matching @types package once it is approved as a dev dependency.
declare module 'bcrypt';
declare module 'cookie-parser';
declare module 'cors';
declare module 'multer';
declare module 'pdfkit';

declare module 'better-sqlite3' {
  const Database: any;
  type Database = any;
  export default Database;
  export { Database };
}

declare module 'yauzl' {
  import type { Readable } from 'node:stream';
  import type { EventEmitter } from 'node:events';
  export interface Entry {
    fileName: string;
    compressedSize: number;
    uncompressedSize: number;
  }
  export interface ZipFile extends EventEmitter {
    entryCount: number;
    readEntry(): void;
    close(): void;
    openReadStream(entry: Entry, cb: (err: Error | null, stream?: Readable) => void): void;
  }
  export function open(path: string, options: object, cb: (err: Error | null, zip?: ZipFile) => void): void;
  const yauzl: { open: typeof open };
  export default yauzl;
}

declare namespace Express {
  namespace Multer {
    interface File {
      fieldname: string;
      originalname: string;
      mimetype: string;
      size: number;
      path: string;
    }
  }
}
