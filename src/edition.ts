/** The same build serves both editions; only the standalone launcher and dev server run on loopback. */
export const IS_STANDALONE =
  typeof window === 'undefined' ||
  ['127.0.0.1', 'localhost'].includes(window.location?.hostname ?? '');

export const ONLINE_URL = 'https://gag19800328.github.io/arduino_simulator/';
