import * as Blockly from 'blockly';
import { B5016_ICON_OPTIONS } from '../circuit/board5016BIcons';

let board5016BRegistered = false;

/**
 * Registers all 19 dedicated Blockly blocks for the
 * FabLab-NKNU 5016B 智慧數控教具平台.
 */
export function registerBoard5016BBlocks(): void {
  if (board5016BRegistered) return;
  board5016BRegistered = true;

  Blockly.defineBlocksWithJsonArray([
    // ===========================
    // 輸出／致動器 (Actuators & Displays)
    // ===========================
    {
      type: 'b5016_motor_run',
      message0: '5016B 減速馬達 %1 速度 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'DIR',
          options: [
            ['正轉', 'FWD'],
            ['反轉', 'REV'],
          ],
        },
        { type: 'input_value', name: 'SPEED', check: 'Number' },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '控制 5016B 減速馬達（D2、D3~），速度範圍 0～255',
    },
    {
      type: 'b5016_motor_stop',
      message0: '5016B 減速馬達 停止',
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '停止 5016B 減速馬達（D2、D3~）',
    },
    {
      type: 'b5016_servo',
      message0: '5016B 伺服馬達（D6）轉到 %1 度',
      args0: [{ type: 'input_value', name: 'ANGLE', check: 'Number' }],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '控制 5016B 板上 SG90 伺服馬達（D6~），角度範圍 0～180°',
    },
    {
      type: 'b5016_buzzer_state',
      message0: '5016B 蜂鳴器（D8） %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['鳴叫 (LOW)', 'ON'],
            ['關閉 (HIGH)', 'OFF'],
          ],
        },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '控制 5016B 低電位觸發蜂鳴器（D8：LOW 鳴叫、HIGH 關閉）',
    },
    {
      type: 'b5016_buzzer_tone',
      message0: '5016B 蜂鳴器（D8）頻率 %1 Hz 持續 %2 毫秒',
      args0: [
        { type: 'input_value', name: 'FREQ', check: 'Number' },
        { type: 'input_value', name: 'DURATION', check: 'Number' },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '讓 5016B 蜂鳴器（D8）發出指定頻率與持續時間的音調',
    },
    {
      type: 'b5016_strip_pixel',
      message0: '5016B 燈條（D4）第 %1 顆設為 R %2 G %3 B %4',
      args0: [
        { type: 'input_value', name: 'INDEX', check: 'Number' },
        { type: 'input_value', name: 'R', check: 'Number' },
        { type: 'input_value', name: 'G', check: 'Number' },
        { type: 'input_value', name: 'B', check: 'Number' },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '設定 5016B 8 顆 WS2812B 燈條（D4）單顆顏色，編號 1～8，RGB 範圍 0～255',
    },
    {
      type: 'b5016_strip_fill',
      message0: '5016B 燈條（D4）全部設為 R %1 G %2 B %3',
      args0: [
        { type: 'input_value', name: 'R', check: 'Number' },
        { type: 'input_value', name: 'G', check: 'Number' },
        { type: 'input_value', name: 'B', check: 'Number' },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '將 5016B 全部 8 顆 WS2812B 燈珠（D4）設為同一顏色',
    },
    {
      type: 'b5016_strip_clear',
      message0: '5016B 燈條（D4）全部熄滅',
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '清除並關閉 5016B 全部 8 顆 WS2812B 燈珠',
    },
    {
      type: 'b5016_matrix_icon',
      message0: '5016B 8×8 矩陣顯示圖示 %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'ICON',
          options: B5016_ICON_OPTIONS,
        },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '在 5016B MAX7219 8×8 LED 矩陣（DIN=D12, CS=D10, CLK=D11）顯示內建圖示',
    },
    {
      type: 'b5016_matrix_pixel',
      message0: '5016B 8×8 矩陣 列 %1 欄 %2 設為 %3',
      args0: [
        { type: 'input_value', name: 'ROW', check: 'Number' },
        { type: 'input_value', name: 'COL', check: 'Number' },
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['亮', '1'],
            ['滅', '0'],
          ],
        },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '設定 5016B 8×8 LED 矩陣單顆燈珠（列 0～7、欄 0～7）',
    },
    {
      type: 'b5016_matrix_clear',
      message0: '5016B 8×8 矩陣清除畫面',
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '清除 5016B 8×8 LED 矩陣所有燈珠',
    },
    {
      type: 'b5016_oled_print',
      message0: '5016B OLED 第 %1 行顯示 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'ROW',
          options: [
            ['1', '1'],
            ['2', '2'],
            ['3', '3'],
            ['4', '4'],
          ],
        },
        { type: 'input_value', name: 'TEXT' },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '在 5016B SSD1306 I2C OLED（A4/A5, 0x3C）第 1～4 行顯示文字或數值',
    },
    {
      type: 'b5016_oled_clear',
      message0: '5016B OLED 清除畫面',
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'board5016b_blocks',
      tooltip: '清除 5016B OLED 顯示畫面',
    },

    // ===========================
    // 感測器 (Sensors)
    // ===========================
    {
      type: 'b5016_ultrasonic',
      message0: '5016B 超音波距離 cm（A2,A3）',
      output: 'Number',
      style: 'board5016b_blocks',
      tooltip: '讀取 5016B HC-SR04 超音波距離（TRIG=A2, ECHO=A3），回傳公分',
    },
    {
      type: 'b5016_dht_read',
      message0: '5016B 溫濕度（D5）讀取 %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'METRIC',
          options: [
            ['溫度 (°C)', 'TEMP'],
            ['濕度 (%)', 'HUMI'],
          ],
        },
      ],
      output: 'Number',
      style: 'board5016b_blocks',
      tooltip: '讀取 5016B DHT11 溫濕度感測器（D5~）的攝氏溫度或相對濕度',
    },
    {
      type: 'b5016_light_lux',
      message0: '5016B 光照度 Lux（I2C）',
      output: 'Number',
      style: 'board5016b_blocks',
      tooltip: '讀取 5016B GY-30 / BH1750 光照度感測器（A4/A5, 0x23），回傳 Lux',
    },
    {
      type: 'b5016_hall_read',
      message0: '5016B 霍爾磁場數值（A6）',
      output: 'Number',
      style: 'board5016b_blocks',
      tooltip: '讀取 5016B HW-484 霍爾磁場感測器類比數值（A6，0～1023）',
    },
    {
      type: 'b5016_joystick_axis',
      message0: '5016B 搖桿 %1 數值',
      args0: [
        {
          type: 'field_dropdown',
          name: 'AXIS',
          options: [
            ['X 軸 (A0)', 'X'],
            ['Y 軸 (A1)', 'Y'],
          ],
        },
      ],
      output: 'Number',
      style: 'board5016b_blocks',
      tooltip: '讀取 5016B KY-023 搖桿 X（A0）或 Y（A1）軸數值（0～1023，置中約 500）',
    },
    {
      type: 'b5016_joystick_pressed',
      message0: '5016B 搖桿按鈕被按下？（D7）',
      output: 'Boolean',
      style: 'board5016b_blocks',
      tooltip: '偵測 5016B 搖桿按壓開關（D7 內建上拉，按下回傳 true）',
    },
  ]);
}
