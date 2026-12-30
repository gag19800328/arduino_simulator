import type { CircuitState } from './circuitTypes';

export interface CircuitPreset {
  id: string;
  name: string;
  description: string;
  state: CircuitState;
}

/**
 * Built-in starter circuits matching the built-in Scratch examples.
 */
export const CIRCUIT_PRESETS: CircuitPreset[] = [
  {
    id: 'uno-blink',
    name: '1. Uno + 麵包板 LED 閃爍（D13）',
    description: '搭配範例 1（LED 閃爍）：Arduino Uno D13 經 220Ω 電阻接至紅光 LED',
    state: {
      components: [
        { id: 'uno_1', type: 'arduino_uno', x: 36, y: 120 },
        { id: 'bb_1', type: 'breadboard', x: 396, y: 144, breadboardSize: '400' },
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
        { id: 'bb_1', type: 'breadboard', x: 390, y: 140, breadboardSize: '400' },
        { id: 'btn_1', type: 'button', x: 426, y: 430, pressed: false },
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
        { id: 'bb_1', type: 'breadboard', x: 360, y: 120, breadboardSize: '400' },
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
    description: '依 5016B 實體配置擺放 Arduino Nano 與全部 11 項模組，並完整連接訊號、5V 電源與 GND 接地線',
    state: {
      components: [
        { id: 'motor_5016', type: 'dc_motor', x: 34, y: 34 },
        { id: 'servo_5016', type: 'servo_sg90', x: 34, y: 190 },
        { id: 'ultra_5016', type: 'ultrasonic_hcsr04', x: 34, y: 330, distanceCm: 25 },
        { id: 'nano_5016', type: 'arduino_nano', x: 296, y: 44 },
        { id: 'buzzer_5016', type: 'buzzer_low', x: 300, y: 186 },
        { id: 'strip_5016', type: 'led_strip8', x: 274, y: 266 },
        { id: 'matrix_5016', type: 'led_matrix_8x8', x: 228, y: 344 },
        { id: 'oled_5016', type: 'oled_ssd1306', x: 408, y: 360 },
        { id: 'hall_5016', type: 'hall_sensor', x: 660, y: 34, hallValue: 512 },
        { id: 'light_5016', type: 'light_bh1750', x: 660, y: 126, lux: 350 },
        { id: 'dht_5016', type: 'dht11', x: 660, y: 224, temperature: 25, humidity: 60 },
        { id: 'joy_5016', type: 'joystick', x: 660, y: 336, joyX: 512, joyY: 512, pressed: false },
      ],
      wires: [
        // ==========================================
        // 5V 電源匯流排（連接全部 10 個需供電模組）
        // ==========================================
        {
          id: 'w5016_5v_right',
          from: { componentId: 'nano_5016', pinId: '5V' },
          to: { componentId: 'hall_5016', pinId: 'VCC' },
          color: '#ef4444',
          waypoints: [{ x: 474, y: 144 }, { x: 638, y: 144 }, { x: 638, y: 68 }],
        },
        {
          id: 'w5016_5v_light',
          from: { componentId: 'hall_5016', pinId: 'VCC' },
          to: { componentId: 'light_5016', pinId: 'VCC' },
          color: '#ef4444',
          waypoints: [{ x: 638, y: 68 }, { x: 638, y: 133 }],
        },
        {
          id: 'w5016_5v_dht',
          from: { componentId: 'light_5016', pinId: 'VCC' },
          to: { componentId: 'dht_5016', pinId: 'VCC' },
          color: '#ef4444',
          waypoints: [{ x: 638, y: 133 }, { x: 638, y: 252 }],
        },
        {
          id: 'w5016_5v_joy',
          from: { componentId: 'dht_5016', pinId: 'VCC' },
          to: { componentId: 'joy_5016', pinId: 'VCC' },
          color: '#ef4444',
          waypoints: [{ x: 638, y: 252 }, { x: 638, y: 364 }],
        },
        {
          id: 'w5016_5v_oled',
          from: { componentId: 'dht_5016', pinId: 'VCC' },
          to: { componentId: 'oled_5016', pinId: 'VCC' },
          color: '#ef4444',
          waypoints: [{ x: 638, y: 252 }, { x: 638, y: 314 }, { x: 460, y: 314 }],
        },
        {
          id: 'w5016_5v_strip',
          from: { componentId: 'oled_5016', pinId: 'VCC' },
          to: { componentId: 'strip_5016', pinId: 'VCC' },
          color: '#ef4444',
          waypoints: [{ x: 460, y: 314 }, { x: 258, y: 314 }, { x: 258, y: 274 }],
        },
        {
          id: 'w5016_5v_bz',
          from: { componentId: 'strip_5016', pinId: 'VCC' },
          to: { componentId: 'buzzer_5016', pinId: 'VCC' },
          color: '#ef4444',
          waypoints: [{ x: 258, y: 274 }, { x: 258, y: 199 }],
        },
        {
          id: 'w5016_5v_mx',
          from: { componentId: 'strip_5016', pinId: 'VCC' },
          to: { componentId: 'matrix_5016', pinId: 'VCC' },
          color: '#ef4444',
          waypoints: [{ x: 216, y: 274 }, { x: 216, y: 368 }],
        },
        {
          id: 'w5016_5v_ultra',
          from: { componentId: 'matrix_5016', pinId: 'VCC' },
          to: { componentId: 'ultra_5016', pinId: 'VCC' },
          color: '#ef4444',
          waypoints: [{ x: 216, y: 368 }, { x: 216, y: 464 }, { x: 71, y: 464 }],
        },
        {
          id: 'w5016_5v_servo',
          from: { componentId: 'ultra_5016', pinId: 'VCC' },
          to: { componentId: 'servo_5016', pinId: 'VCC' },
          color: '#ef4444',
          waypoints: [{ x: 71, y: 464 }, { x: 14, y: 464 }, { x: 14, y: 228 }],
        },

        // ==========================================
        // GND 接地匯流排（連接全部 10 個需供電模組）
        // ==========================================
        {
          id: 'w5016_gnd_right',
          from: { componentId: 'nano_5016', pinId: 'GND_BOT' },
          to: { componentId: 'hall_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 488, y: 150 }, { x: 628, y: 150 }, { x: 628, y: 54 }],
        },
        {
          id: 'w5016_gnd_light',
          from: { componentId: 'hall_5016', pinId: 'GND' },
          to: { componentId: 'light_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 628, y: 54 }, { x: 628, y: 147 }],
        },
        {
          id: 'w5016_gnd_dht',
          from: { componentId: 'light_5016', pinId: 'GND' },
          to: { componentId: 'dht_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 628, y: 147 }, { x: 628, y: 266 }],
        },
        {
          id: 'w5016_gnd_joy',
          from: { componentId: 'dht_5016', pinId: 'GND' },
          to: { componentId: 'joy_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 628, y: 266 }, { x: 628, y: 350 }],
        },
        {
          id: 'w5016_gnd_oled',
          from: { componentId: 'dht_5016', pinId: 'GND' },
          to: { componentId: 'oled_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 628, y: 266 }, { x: 628, y: 322 }, { x: 446, y: 322 }],
        },
        {
          id: 'w5016_gnd_strip',
          from: { componentId: 'oled_5016', pinId: 'GND' },
          to: { componentId: 'strip_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 446, y: 322 }, { x: 250, y: 322 }, { x: 250, y: 302 }],
        },
        {
          id: 'w5016_gnd_bz',
          from: { componentId: 'strip_5016', pinId: 'GND' },
          to: { componentId: 'buzzer_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 250, y: 302 }, { x: 250, y: 227 }],
        },
        {
          id: 'w5016_gnd_mx',
          from: { componentId: 'strip_5016', pinId: 'GND' },
          to: { componentId: 'matrix_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 206, y: 302 }, { x: 206, y: 382 }],
        },
        {
          id: 'w5016_gnd_ultra',
          from: { componentId: 'matrix_5016', pinId: 'GND' },
          to: { componentId: 'ultra_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 206, y: 382 }, { x: 206, y: 474 }, { x: 113, y: 474 }],
        },
        {
          id: 'w5016_gnd_servo',
          from: { componentId: 'ultra_5016', pinId: 'GND' },
          to: { componentId: 'servo_5016', pinId: 'GND' },
          color: '#1e293b',
          waypoints: [{ x: 113, y: 474 }, { x: 22, y: 474 }, { x: 22, y: 242 }],
        },

        // ==========================================
        // 訊號線（全正交走線）
        // ==========================================
        // 減速馬達 (D2 -> INA, D3 -> INB)
        {
          id: 'w5016_m1',
          from: { componentId: 'nano_5016', pinId: 'D2' },
          to: { componentId: 'motor_5016', pinId: 'INA' },
          color: '#eab308',
          waypoints: [{ x: 474, y: 24 }, { x: 164, y: 24 }, { x: 164, y: 156 }, { x: 122, y: 156 }],
        },
        {
          id: 'w5016_m2',
          from: { componentId: 'nano_5016', pinId: 'D3' },
          to: { componentId: 'motor_5016', pinId: 'INB' },
          color: '#f97316',
          waypoints: [{ x: 460, y: 20 }, { x: 156, y: 20 }, { x: 156, y: 164 }, { x: 136, y: 164 }],
        },
        // 伺服馬達 (D6 -> SIG)
        {
          id: 'w5016_sv',
          from: { componentId: 'nano_5016', pinId: 'D6' },
          to: { componentId: 'servo_5016', pinId: 'SIG' },
          color: '#f97316',
          waypoints: [{ x: 418, y: 32 }, { x: 6, y: 32 }, { x: 6, y: 214 }],
        },
        // 燈條 (D4 -> DIN)
        {
          id: 'w5016_st',
          from: { componentId: 'nano_5016', pinId: 'D4' },
          to: { componentId: 'strip_5016', pinId: 'DIN' },
          color: '#22c55e',
          waypoints: [{ x: 446, y: 38 }, { x: 242, y: 38 }, { x: 242, y: 288 }],
        },
        // 溫濕度 (D5 -> DATA)
        {
          id: 'w5016_dht',
          from: { componentId: 'nano_5016', pinId: 'D5' },
          to: { componentId: 'dht_5016', pinId: 'DATA' },
          color: '#38bdf8',
          waypoints: [{ x: 432, y: 16 }, { x: 598, y: 16 }, { x: 598, y: 238 }],
        },
        // 蜂鳴器 (D8 -> IO)
        {
          id: 'w5016_bz',
          from: { componentId: 'nano_5016', pinId: 'D8' },
          to: { componentId: 'buzzer_5016', pinId: 'IO' },
          color: '#a855f7',
          waypoints: [{ x: 390, y: 28 }, { x: 266, y: 28 }, { x: 266, y: 213 }],
        },
        // 8x8 點矩陣 (CS=D10, CLK=D11, DIN=D12)
        {
          id: 'w5016_mx_cs',
          from: { componentId: 'nano_5016', pinId: 'D10' },
          to: { componentId: 'matrix_5016', pinId: 'CS' },
          color: '#eab308',
          waypoints: [{ x: 362, y: 16 }, { x: 196, y: 16 }, { x: 196, y: 410 }],
        },
        {
          id: 'w5016_mx_clk',
          from: { componentId: 'nano_5016', pinId: 'D11' },
          to: { componentId: 'matrix_5016', pinId: 'CLK' },
          color: '#22c55e',
          waypoints: [{ x: 348, y: 12 }, { x: 188, y: 12 }, { x: 188, y: 424 }],
        },
        {
          id: 'w5016_mx_din',
          from: { componentId: 'nano_5016', pinId: 'D12' },
          to: { componentId: 'matrix_5016', pinId: 'DIN' },
          color: '#3b82f6',
          waypoints: [{ x: 334, y: 8 }, { x: 180, y: 8 }, { x: 180, y: 396 }],
        },
        // 超音波 (A2 -> TRIG, A3 -> ECHO)
        {
          id: 'w5016_us_trig',
          from: { componentId: 'nano_5016', pinId: 'A2' },
          to: { componentId: 'ultra_5016', pinId: 'TRIG' },
          color: '#f97316',
          waypoints: [{ x: 390, y: 146 }, { x: 170, y: 146 }, { x: 170, y: 422 }, { x: 85, y: 422 }],
        },
        {
          id: 'w5016_us_echo',
          from: { componentId: 'nano_5016', pinId: 'A3' },
          to: { componentId: 'ultra_5016', pinId: 'ECHO' },
          color: '#3b82f6',
          waypoints: [{ x: 404, y: 152 }, { x: 176, y: 152 }, { x: 176, y: 430 }, { x: 99, y: 430 }],
        },
        // 霍爾 (A6 -> AO)
        {
          id: 'w5016_hall',
          from: { componentId: 'nano_5016', pinId: 'A6' },
          to: { componentId: 'hall_5016', pinId: 'AO' },
          color: '#ec4899',
          waypoints: [{ x: 446, y: 156 }, { x: 608, y: 156 }, { x: 608, y: 40 }],
        },
        // I2C: 光照度 & OLED (A4=SDA, A5=SCL)
        {
          id: 'w5016_i2c_sda_l',
          from: { componentId: 'nano_5016', pinId: 'A4' },
          to: { componentId: 'light_5016', pinId: 'SDA' },
          color: '#22c55e',
          waypoints: [{ x: 418, y: 175 }],
        },
        {
          id: 'w5016_i2c_scl_l',
          from: { componentId: 'nano_5016', pinId: 'A5' },
          to: { componentId: 'light_5016', pinId: 'SCL' },
          color: '#eab308',
          waypoints: [{ x: 432, y: 161 }],
        },
        {
          id: 'w5016_i2c_sda_o',
          from: { componentId: 'light_5016', pinId: 'SDA' },
          to: { componentId: 'oled_5016', pinId: 'SDA' },
          color: '#22c55e',
          waypoints: [{ x: 616, y: 175 }, { x: 616, y: 336 }, { x: 488, y: 336 }],
        },
        {
          id: 'w5016_i2c_scl_o',
          from: { componentId: 'light_5016', pinId: 'SCL' },
          to: { componentId: 'oled_5016', pinId: 'SCL' },
          color: '#eab308',
          waypoints: [{ x: 606, y: 161 }, { x: 606, y: 329 }, { x: 474, y: 329 }],
        },
        // 搖桿 (SW=D7, VRX=A0, VRY=A1)
        {
          id: 'w5016_joy_sw',
          from: { componentId: 'nano_5016', pinId: 'D7' },
          to: { componentId: 'joy_5016', pinId: 'SW' },
          color: '#a855f7',
          waypoints: [{ x: 404, y: 12 }, { x: 590, y: 12 }, { x: 590, y: 406 }],
        },
        {
          id: 'w5016_joy_x',
          from: { componentId: 'nano_5016', pinId: 'A0' },
          to: { componentId: 'joy_5016', pinId: 'VRX' },
          color: '#f97316',
          waypoints: [{ x: 362, y: 162 }, { x: 566, y: 162 }, { x: 566, y: 378 }],
        },
        {
          id: 'w5016_joy_y',
          from: { componentId: 'nano_5016', pinId: 'A1' },
          to: { componentId: 'joy_5016', pinId: 'VRY' },
          color: '#38bdf8',
          waypoints: [{ x: 376, y: 168 }, { x: 574, y: 168 }, { x: 574, y: 392 }],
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
        { id: 'bb_1', type: 'breadboard', x: 400, y: 132, breadboardSize: '400' },
      ],
      wires: [],
    },
  },
];
