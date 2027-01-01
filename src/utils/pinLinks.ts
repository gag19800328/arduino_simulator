/** Connects blocks with the board pins they use, in both directions. */

/** Ids of the blocks using each board pin, e.g. `{ '9': ['abc'], A0: ['def'] }`. */
export type PinBlocks = Record<string, string[]>;

/** What is lit up in the editor and the circuit, and which side the user picked it on. */
export interface PinLink {
  source: 'block' | 'pin';
  pins: string[];
}

/** One name per physical pin: the on-board LED is pin 13, and 14–19 are A0–A5. */
export function boardPinName(pin: string): string {
  if (pin === 'LED_BUILTIN') return '13';
  const digital = Number(pin);
  return digital >= 14 && digital <= 19 ? `A${digital - 14}` : pin;
}

export function formatPins(pins: string[]): string {
  return pins.map((pin) => (/^\d+$/.test(pin) ? `D${pin}` : pin)).join('、');
}

export function pinsOfBlocks(pinBlocks: PinBlocks, blockIds: string[]): string[] {
  const ids = new Set(blockIds);
  return Object.keys(pinBlocks).filter((pin) => pinBlocks[pin].some((id) => ids.has(id)));
}

export function blocksOfPins(pinBlocks: PinBlocks, pins: string[]): string[] {
  return [...new Set(pins.flatMap((pin) => pinBlocks[pin] ?? []))];
}
