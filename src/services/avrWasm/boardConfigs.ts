export type UploadProtocol = 'stk500v1' | 'stk500v2';

export interface WasmBoardConfig {
  fqbn: string;
  label: string;
  mcu: string;
  fCpu: string;
  board: string;
  variant: string;
  needsMegaTar: boolean;
  protocol: UploadProtocol;
  baudRate: number;
  pageSize: number;
  maxFlashBytes: number;
  signature: [number, number, number];
}

export const WASM_BOARD_CONFIGS: Record<string, WasmBoardConfig> = {
  'arduino:avr:uno': {
    fqbn: 'arduino:avr:uno',
    label: 'Arduino Uno',
    mcu: 'atmega328p',
    fCpu: '16000000L',
    board: 'AVR_UNO',
    variant: 'standard',
    needsMegaTar: false,
    protocol: 'stk500v1',
    baudRate: 115200,
    pageSize: 128,
    maxFlashBytes: 32256,
    signature: [0x1e, 0x95, 0x0f],
  },
  'arduino:avr:nano:cpu=atmega328': {
    fqbn: 'arduino:avr:nano:cpu=atmega328',
    label: 'Arduino Nano / 5016B 教具板',
    mcu: 'atmega328p',
    fCpu: '16000000L',
    board: 'AVR_NANO',
    variant: 'eightanaloginputs',
    needsMegaTar: false,
    protocol: 'stk500v1',
    baudRate: 115200,
    pageSize: 128,
    maxFlashBytes: 30720,
    signature: [0x1e, 0x95, 0x0f],
  },
  'arduino:avr:nano:cpu=atmega328old': {
    fqbn: 'arduino:avr:nano:cpu=atmega328old',
    label: 'Arduino Nano / 5016B（舊版 Bootloader）',
    mcu: 'atmega328p',
    fCpu: '16000000L',
    board: 'AVR_NANO',
    variant: 'eightanaloginputs',
    needsMegaTar: false,
    protocol: 'stk500v1',
    baudRate: 57600,
    pageSize: 128,
    maxFlashBytes: 30720,
    signature: [0x1e, 0x95, 0x0f],
  },
  'arduino:avr:mega:cpu=atmega2560': {
    fqbn: 'arduino:avr:mega:cpu=atmega2560',
    label: 'Arduino Mega 2560',
    mcu: 'atmega2560',
    fCpu: '16000000L',
    board: 'AVR_MEGA2560',
    variant: 'mega',
    needsMegaTar: true,
    protocol: 'stk500v2',
    baudRate: 115200,
    pageSize: 256,
    maxFlashBytes: 253952,
    signature: [0x1e, 0x98, 0x01],
  },
};

export function getWasmBoardConfig(fqbn: string): WasmBoardConfig | null {
  return WASM_BOARD_CONFIGS[fqbn] ?? null;
}

export const NANO_EIGHT_ANALOG_PINS_H =
  '#include "../standard/pins_arduino.h"\n#undef NUM_ANALOG_INPUTS\n#define NUM_ANALOG_INPUTS 8\n';
