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
    id: 'board-5016b',
    name: '4. FabLab-NKNU 5016B 智慧數控教具平台（完整板）',
    description: '依 5016B 實體配置擺放 Arduino Nano 與全部 11 項模組並完成對應腳位接線',
    state: {
      components: [
        { id: 'motor_5016', type: 'dc_motor', x: 24, y: 28 },
        { id: 'servo_5016', type: 'servo_sg90', x: 24, y: 178 },
        { id: 'ultra_5016', type: 'ultrasonic_hcsr04', x: 22, y: 318, distanceCm: 25 },
        { id: 'nano_5016', type: 'arduino_nano', x: 296, y: 24 },
        { id: 'buzzer_5016', type: 'buzzer_low', x: 300, y: 170 },
        { id: 'strip_5016', type: 'led_strip8', x: 274, y: 254 },
        { id: 'matrix_5016', type: 'led_matrix_8x8', x: 210, y: 326 },
        { id: 'oled_5016', type: 'oled_ssd1306', x: 396, y: 344 },
        { id: 'hall_5016', type: 'hall_sensor', x: 642, y: 24, hallValue: 512 },
        { id: 'light_5016', type: 'light_bh1750', x: 642, y: 112, lux: 350 },
        { id: 'dht_5016', type: 'dht11', x: 646, y: 204, temperature: 25, humidity: 60 },
        { id: 'joy_5016', type: 'joystick', x: 648, y: 316, joyX: 512, joyY: 512, pressed: false },
      ],
      wires: [
        // 減速馬達 (D2, D3)
        {
          id: 'w5016_m1',
          from: { componentId: 'nano_5016', pinId: 'D2' },
          to: { componentId: 'motor_5016', pinId: 'INA' },
          color: '#eab308',
          waypoints: [{ x: 474, y: 14 }, { x: 112, y: 14 }, { x: 112, y: 134 }],
        },
        {
          id: 'w5016_m2',
          from: { componentId: 'nano_5016', pinId: 'D3' },
          to: { componentId: 'motor_5016', pinId: 'INB' },
          color: '#f97316',
          waypoints: [{ x: 460, y: 6 }, { x: 126, y: 6 }, { x: 126, y: 134 }],
        },
        // 伺服馬達 (D6)
        {
          id: 'w5016_sv',
          from: { componentId: 'nano_5016', pinId: 'D6' },
          to: { componentId: 'servo_5016', pinId: 'SIG' },
          color: '#f97316',
          waypoints: [{ x: 418, y: 144 }, { x: 18, y: 144 }, { x: 18, y: 202 }],
        },
        // 燈條 (D4)
        {
          id: 'w5016_st',
          from: { componentId: 'nano_5016', pinId: 'D4' },
          to: { componentId: 'strip_5016', pinId: 'DIN' },
          color: '#22c55e',
          waypoints: [{ x: 446, y: 272 }],
        },
        // 溫濕度 (D5)
        {
          id: 'w5016_dht',
          from: { componentId: 'nano_5016', pinId: 'D5' },
          to: { componentId: 'dht_5016', pinId: 'DATA' },
          color: '#38bdf8',
          waypoints: [{ x: 586, y: 36 }, { x: 586, y: 218 }],
        },
        // 蜂鳴器 (D8)
        {
          id: 'w5016_bz',
          from: { componentId: 'nano_5016', pinId: 'D8' },
          to: { componentId: 'buzzer_5016', pinId: 'IO' },
          color: '#a855f7',
          waypoints: [{ x: 390, y: 152 }, { x: 286, y: 152 }, { x: 286, y: 197 }],
        },
        // 8x8 點矩陣 (CS=D10, CLK=D11, DIN=D12)
        {
          id: 'w5016_mx_cs',
          from: { componentId: 'nano_5016', pinId: 'D10' },
          to: { componentId: 'matrix_5016', pinId: 'CS' },
          color: '#eab308',
          waypoints: [{ x: 196, y: 18 }, { x: 196, y: 394 }],
        },
        {
          id: 'w5016_mx_clk',
          from: { componentId: 'nano_5016', pinId: 'D11' },
          to: { componentId: 'matrix_5016', pinId: 'CLK' },
          color: '#22c55e',
          waypoints: [{ x: 188, y: 10 }, { x: 188, y: 410 }],
        },
        {
          id: 'w5016_mx_din',
          from: { componentId: 'nano_5016', pinId: 'D12' },
          to: { componentId: 'matrix_5016', pinId: 'DIN' },
          color: '#3b82f6',
          waypoints: [{ x: 180, y: 2 }, { x: 180, y: 378 }],
        },
        // 超音波 (A2, A3)
        {
          id: 'w5016_us_trig',
          from: { componentId: 'nano_5016', pinId: 'A2' },
          to: { componentId: 'ultra_5016', pinId: 'TRIG' },
          color: '#ef4444',
          waypoints: [{ x: 390, y: 132 }, { x: 162, y: 132 }, { x: 162, y: 408 }, { x: 72, y: 408 }],
        },
        {
          id: 'w5016_us_echo',
          from: { componentId: 'nano_5016', pinId: 'A3' },
          to: { componentId: 'ultra_5016', pinId: 'ECHO' },
          color: '#3b82f6',
          waypoints: [{ x: 404, y: 138 }, { x: 168, y: 138 }, { x: 168, y: 414 }, { x: 88, y: 414 }],
        },
        // 霍爾 (A6)
        {
          id: 'w5016_hall',
          from: { componentId: 'nano_5016', pinId: 'A6' },
          to: { componentId: 'hall_5016', pinId: 'AO' },
          color: '#ef4444',
          waypoints: [{ x: 460, y: 128 }, { x: 618, y: 128 }, { x: 618, y: 36 }],
        },
        // I2C: 光照度 & OLED (A4=SDA, A5=SCL)
        {
          id: 'w5016_i2c_sda_l',
          from: { componentId: 'nano_5016', pinId: 'A4' },
          to: { componentId: 'light_5016', pinId: 'SDA' },
          color: '#22c55e',
          waypoints: [{ x: 418, y: 156 }, { x: 604, y: 156 }],
        },
        {
          id: 'w5016_i2c_scl_l',
          from: { componentId: 'nano_5016', pinId: 'A5' },
          to: { componentId: 'light_5016', pinId: 'SCL' },
          color: '#eab308',
          waypoints: [{ x: 432, y: 146 }, { x: 610, y: 146 }],
        },
        {
          id: 'w5016_i2c_sda_o',
          from: { componentId: 'light_5016', pinId: 'SDA' },
          to: { componentId: 'oled_5016', pinId: 'SDA' },
          color: '#22c55e',
          waypoints: [{ x: 604, y: 320 }, { x: 482, y: 320 }],
        },
        {
          id: 'w5016_i2c_scl_o',
          from: { componentId: 'light_5016', pinId: 'SCL' },
          to: { componentId: 'oled_5016', pinId: 'SCL' },
          color: '#eab308',
          waypoints: [{ x: 598, y: 312 }, { x: 464, y: 312 }],
        },
        // 搖桿 (SW=D7, VRX=A0, VRY=A1, GND)
        {
          id: 'w5016_joy_sw',
          from: { componentId: 'nano_5016', pinId: 'D7' },
          to: { componentId: 'joy_5016', pinId: 'SW' },
          color: '#a855f7',
          waypoints: [{ x: 576, y: 36 }, { x: 576, y: 386 }],
        },
        {
          id: 'w5016_joy_x',
          from: { componentId: 'nano_5016', pinId: 'A0' },
          to: { componentId: 'joy_5016', pinId: 'VRX' },
          color: '#f97316',
          waypoints: [{ x: 362, y: 120 }, { x: 562, y: 120 }, { x: 562, y: 358 }],
        },
        {
          id: 'w5016_joy_y',
          from: { componentId: 'nano_5016', pinId: 'A1' },
          to: { componentId: 'joy_5016', pinId: 'VRY' },
          color: '#38bdf8',
          waypoints: [{ x: 376, y: 126 }, { x: 568, y: 126 }, { x: 568, y: 372 }],
        },
        {
          id: 'w5016_joy_gnd',
          from: { componentId: 'nano_5016', pinId: 'GND_BOT' },
          to: { componentId: 'joy_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 554, y: 108 }, { x: 554, y: 330 }],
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
