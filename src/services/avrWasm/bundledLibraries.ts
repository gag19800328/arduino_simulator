import libraryProperties from '../../../libraries/Board5016B/library.properties?raw';
import board5016BHeader from '../../../libraries/Board5016B/src/Board5016B.h?raw';
import board5016BSource from '../../../libraries/Board5016B/src/Board5016B.cpp?raw';

/**
 * Bundled Arduino libraries injected into the WASM compiler's virtual filesystem
 * under /libraries/<name>/... using raw Vite imports (single source of truth).
 */
export const BUNDLED_LIBRARY_FILES: ReadonlyArray<readonly [string, string]> = [
  ['/libraries/Board5016B/library.properties', libraryProperties],
  ['/libraries/Board5016B/src/Board5016B.h', board5016BHeader],
  ['/libraries/Board5016B/src/Board5016B.cpp', board5016BSource],
];
