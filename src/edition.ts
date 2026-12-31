/** The same build serves both editions; only the standalone launcher and dev server run on loopback. */
export const IS_STANDALONE =
  typeof window === 'undefined' ||
  ['127.0.0.1', 'localhost'].includes(window.location?.hostname ?? '');
