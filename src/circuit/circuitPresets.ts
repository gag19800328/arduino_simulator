import type { CircuitState } from './circuitTypes';

export interface CircuitPreset {
  id: string;
  name: string;
  description: string;
  state: CircuitState;
}

/**
 * Built-in starter Tinkercad-style circuits matching the built-in Scratch examples.
 */
export const CIRCUIT_PRESETS: CircuitPreset[] = [
  {
    id: 'uno-blink',
    name: '1. Uno + 麵包板 LED 閃爍（D13）',
    description: '搭配範例 1（LED 閃爍）：Arduino Uno D13 經 220Ω 電阻接至紅光 LED',
    state: {
      components: [
        { id: 'uno_1', type: 'arduino_uno', x: 36, y: 120 },
        { id: 'bb_1', type: 'breadboard', x: 396, y: 144 },
        { id: 'res_1', type: 'resistor', x: 468, y: 66, resistance: 220, rotation: 0 },
        { id: 'led_1', type: 'led', x: 586, y: 40, ledColor: 'red' },
      ],
      wires: [
        {
          id: 'w_1',
          from: { componentId: 'uno_1', pinId: 'D13' },
          to: { componentId: 'res_1', pinId: 't1' },
          color: '#ef4444',
        },
        {
          id: 'w_2',
          from: { componentId: 'res_1', pinId: 't2' },
          to: { componentId: 'bb_1', pinId: 'a8' },
          color: '#f97316',
        },
        {
          id: 'w_3',
          from: { componentId: 'bb_1', pinId: 'b8' },
          to: { componentId: 'led_1', pinId: 'anode' },
          color: '#f97316',
        },
        {
          id: 'w_4',
          from: { componentId: 'led_1', pinId: 'cathode' },
          to: { componentId: 'bb_1', pinId: 'tm_6' },
          color: '#1e293b',
        },
        {
          id: 'w_5',
          from: { componentId: 'bb_1', pinId: 'tm_0' },
          to: { componentId: 'uno_1', pinId: 'GND_TOP' },
          color: '#1e293b',
        },
      ],
    },
  },
  {
    id: 'uno-button-led',
    name: '2. 按鈕控制 LED（D2 按鈕 + D13 LED）',
    description: '搭配範例 2（按鈕控制 LED）：按下按鈕將 D2 接地，觸發 D13 點亮 LED',
    state: {
      components: [
        { id: 'uno_1', type: 'arduino_uno', x: 32, y: 130 },
        { id: 'bb_1', type: 'breadboard', x: 390, y: 140 },
        { id: 'btn_1', type: 'button', x: 426, y: 356, pressed: false },
        { id: 'res_1', type: 'resistor', x: 510, y: 66, resistance: 220, rotation: 0 },
        { id: 'led_1', type: 'led', x: 634, y: 40, ledColor: 'green' },
      ],
      wires: [
        {
          id: 'wb_1',
          from: { componentId: 'uno_1', pinId: 'D2' },
          to: { componentId: 'btn_1', pinId: '1a' },
          color: '#3b82f6',
        },
        {
          id: 'wb_2',
          from: { componentId: 'btn_1', pinId: '2a' },
          to: { componentId: 'bb_1', pinId: 'bm_4' },
          color: '#1e293b',
        },
        {
          id: 'wb_3',
          from: { componentId: 'uno_1', pinId: 'D13' },
          to: { componentId: 'res_1', pinId: 't1' },
          color: '#22c55e',
        },
        {
          id: 'wb_4',
          from: { componentId: 'res_1', pinId: 't2' },
          to: { componentId: 'led_1', pinId: 'anode' },
          color: '#22c55e',
        },
        {
          id: 'wb_5',
          from: { componentId: 'led_1', pinId: 'cathode' },
          to: { componentId: 'bb_1', pinId: 'tm_9' },
          color: '#1e293b',
        },
        {
          id: 'wb_6',
          from: { componentId: 'bb_1', pinId: 'tm_0' },
          to: { componentId: 'uno_1', pinId: 'GND_TOP' },
          color: '#1e293b',
        },
        {
          id: 'wb_7',
          from: { componentId: 'bb_1', pinId: 'bm_0' },
          to: { componentId: 'uno_1', pinId: 'GND_2' },
          color: '#1e293b',
        },
      ],
    },
  },
  {
    id: 'nano-pwm',
    name: '3. Arduino Nano PWM 呼吸燈（D9）',
    description: '搭配範例 3（PWM 呼吸燈）：Arduino Nano D9 PWM 驅動藍光 LED 平滑漸亮漸暗',
    state: {
      components: [
        { id: 'nano_1', type: 'arduino_nano', x: 56, y: 156 },
        { id: 'bb_1', type: 'breadboard', x: 360, y: 120 },
        { id: 'res_1', type: 'resistor', x: 430, y: 46, resistance: 220, rotation: 0 },
        { id: 'led_1', type: 'led', x: 560, y: 24, ledColor: 'blue' },
      ],
      wires: [
        {
          id: 'wn_1',
          from: { componentId: 'nano_1', pinId: 'D9' },
          to: { componentId: 'res_1', pinId: 't1' },
          color: '#3b82f6',
        },
        {
          id: 'wn_2',
          from: { componentId: 'res_1', pinId: 't2' },
          to: { componentId: 'led_1', pinId: 'anode' },
          color: '#38bdf8',
        },
        {
          id: 'wn_3',
          from: { componentId: 'led_1', pinId: 'cathode' },
          to: { componentId: 'bb_1', pinId: 'tm_7' },
          color: '#1e293b',
        },
        {
          id: 'wn_4',
          from: { componentId: 'bb_1', pinId: 'tm_0' },
          to: { componentId: 'nano_1', pinId: 'GND_TOP' },
          color: '#1e293b',
        },
      ],
    },
  },
  {
    id: 'empty-uno',
    name: '空白畫布（Arduino Uno + 麵包板）',
    description: '只有 Arduino Uno 與麵包板，可自行拖放元件與接線',
    state: {
      components: [
        { id: 'uno_1', type: 'arduino_uno', x: 44, y: 120 },
        { id: 'bb_1', type: 'breadboard', x: 400, y: 132 },
      ],
      wires: [],
    },
  },
];
