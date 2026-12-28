import * as Blockly from 'blockly';
import { registerBoard5016BBlocks } from './board5016BBlocks';
import { FieldMultilineText } from './fieldMultilineText';
import { applyTraditionalChineseMessages } from './scratchTheme';

export const DIGITAL_PIN_OPTIONS: [string, string][] = [
  ['2', '2'],
  ['3 (PWM)', '3'],
  ['4', '4'],
  ['5 (PWM)', '5'],
  ['6 (PWM)', '6'],
  ['7', '7'],
  ['8', '8'],
  ['9 (PWM)', '9'],
  ['10 (PWM)', '10'],
  ['11 (PWM)', '11'],
  ['12', '12'],
  ['13 (LED)', '13'],
  ['0 (RX)', '0'],
  ['1 (TX)', '1'],
  ['A0', 'A0'],
  ['A1', 'A1'],
  ['A2', 'A2'],
  ['A3', 'A3'],
  ['A4', 'A4'],
  ['A5', 'A5'],
];

export const PWM_PIN_OPTIONS: [string, string][] = [
  ['3', '3'],
  ['5', '5'],
  ['6', '6'],
  ['9', '9'],
  ['10', '10'],
  ['11', '11'],
];

export const ANALOG_PIN_OPTIONS: [string, string][] = [
  ['A0', 'A0'],
  ['A1', 'A1'],
  ['A2', 'A2'],
  ['A3', 'A3'],
  ['A4', 'A4'],
  ['A5', 'A5'],
  ['A6', 'A6'],
  ['A7', 'A7'],
];

export const BAUD_OPTIONS: [string, string][] = [
  ['9600', '9600'],
  ['115200', '115200'],
  ['57600', '57600'],
  ['38400', '38400'],
  ['19200', '19200'],
  ['4800', '4800'],
];

let registered = false;

/**
 * Registers all Scratch 3 style Arduino custom Blockly blocks.
 * Safe to call multiple times (idempotent).
 */
export function registerArduinoBlocks(): void {
  if (registered) return;
  registered = true;

  applyTraditionalChineseMessages();

  try {
    Blockly.fieldRegistry.register('field_multilinetext', FieldMultilineText);
  } catch {
    // Already registered
  }

  registerBoard5016BBlocks();

  Blockly.defineBlocksWithJsonArray([
    // ===========================
    // 1. 事件 (Events - Hat Blocks)
    // ===========================
    {
      type: 'scratch_when_flag_clicked',
      message0: '⚑ 當綠旗被點擊時（Scratch 程式起點）',
      nextStatement: null,
      style: 'events_blocks',
      tooltip: 'Scratch 3 程式起點：若有「重複無限次」，其前方的積木會轉成 setup()，迴圈內會轉成 loop()',
    },
    {
      type: 'arduino_setup',
      message0: '⚡ 當 Arduino 啟動時（setup）',
      nextStatement: null,
      style: 'events_blocks',
      tooltip: '對應 Arduino 的 void setup()，通電或重置後只執行一次',
    },
    {
      type: 'arduino_loop',
      message0: '↻ Arduino 主迴圈（loop）',
      nextStatement: null,
      style: 'events_blocks',
      tooltip: '對應 Arduino 的 void loop()，會不斷重複執行',
    },

    // ===========================
    // 2. 控制 (Control)
    // ===========================
    {
      type: 'control_wait_sec',
      message0: '等待 %1 秒',
      args0: [{ type: 'input_value', name: 'DURATION', check: 'Number' }],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: '暫停程式執行指定的秒數（轉譯為 delay）',
    },
    {
      type: 'control_wait_ms',
      message0: '等待 %1 毫秒',
      args0: [{ type: 'input_value', name: 'MS', check: 'Number' }],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: '暫停程式執行指定的毫秒數（delay）',
    },
    {
      type: 'control_forever',
      message0: '重複無限次 %1 %2',
      args0: [
        { type: 'input_dummy' },
        { type: 'input_statement', name: 'BODY' },
      ],
      previousStatement: null,
      style: 'control_blocks',
      tooltip: '無限重複執行內部積木（位於綠旗起點末端時自動轉為 loop()）',
    },
    {
      type: 'control_repeat',
      message0: '重複 %1 次 %2 %3',
      args0: [
        { type: 'input_value', name: 'TIMES', check: 'Number' },
        { type: 'input_dummy' },
        { type: 'input_statement', name: 'BODY' },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: '將內部積木重複執行指定次數（for 迴圈）',
    },
    {
      type: 'control_if',
      message0: '如果 %1 那麼 %2 %3',
      args0: [
        { type: 'input_value', name: 'CONDITION', check: 'Boolean' },
        { type: 'input_dummy' },
        { type: 'input_statement', name: 'THEN' },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: '當條件成立時執行內部積木（if）',
    },
    {
      type: 'control_if_else',
      message0: '如果 %1 那麼 %2 %3 否則 %4 %5',
      args0: [
        { type: 'input_value', name: 'CONDITION', check: 'Boolean' },
        { type: 'input_dummy' },
        { type: 'input_statement', name: 'THEN' },
        { type: 'input_dummy' },
        { type: 'input_statement', name: 'ELSE' },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: '條件成立時執行上方積木，否則執行下方積木（if / else）',
    },
    {
      type: 'control_wait_until',
      message0: '等待直到 %1',
      args0: [{ type: 'input_value', name: 'CONDITION', check: 'Boolean' }],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: '持續等待直到條件為真',
    },
    {
      type: 'control_repeat_until',
      message0: '重複直到 %1 %2 %3',
      args0: [
        { type: 'input_value', name: 'CONDITION', check: 'Boolean' },
        { type: 'input_dummy' },
        { type: 'input_statement', name: 'BODY' },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: '重複執行內部積木，直到條件成立為止',
    },
    {
      type: 'control_while',
      message0: '當 %1 時重複執行 %2 %3',
      args0: [
        { type: 'input_value', name: 'CONDITION', check: 'Boolean' },
        { type: 'input_dummy' },
        { type: 'input_statement', name: 'BODY' },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: '當條件成立時重複執行（while 迴圈）',
    },
    {
      type: 'control_break',
      message0: '跳出目前迴圈',
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: '離開最內層迴圈（break）；若位於主迴圈（loop）最外層則結束本次迭代（return）',
    },
    {
      type: 'control_stop',
      message0: '停止執行程式',
      previousStatement: null,
      style: 'control_blocks',
      tooltip: '停止整個程式繼續執行（Arduino 進入靜止等待迴圈，模擬器停止執行）',
    },

    // ===========================
    // 3. Arduino 腳位 (Pins)
    // ===========================
    {
      type: 'arduino_builtin_led',
      message0: '設定內建 LED 為 %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['亮起 (HIGH)', 'HIGH'],
            ['熄滅 (LOW)', 'LOW'],
          ],
        },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'pins_blocks',
      tooltip: '控制 Arduino 板載 LED（LED_BUILTIN / 腳位 13）',
    },
    {
      type: 'arduino_pin_mode',
      message0: '設定腳位 %1 模式為 %2',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS },
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['輸出 (OUTPUT)', 'OUTPUT'],
            ['輸入 (INPUT)', 'INPUT'],
            ['上拉輸入 (INPUT_PULLUP)', 'INPUT_PULLUP'],
          ],
        },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'pins_blocks',
      tooltip: '設定腳位輸入或輸出模式（pinMode）',
    },
    {
      type: 'arduino_digital_write',
      message0: '設定數位腳位 %1 輸出 %2',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS },
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['高電位 (HIGH)', 'HIGH'],
            ['低電位 (LOW)', 'LOW'],
          ],
        },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'pins_blocks',
      tooltip: '對指定數位腳位輸出 HIGH 或 LOW（自動在 setup 補上 pinMode OUTPUT）',
    },
    {
      type: 'arduino_digital_read',
      message0: '讀取數位腳位 %1',
      args0: [{ type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS }],
      output: 'Number',
      style: 'pins_blocks',
      tooltip: '讀取指定數位腳位電位（回傳 HIGH=1 或 LOW=0）',
    },
    {
      type: 'arduino_digital_is_high',
      message0: '數位腳位 %1 為 %2',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS },
        {
          type: 'field_dropdown',
          name: 'STATE',
          options: [
            ['高電位 (HIGH)', 'HIGH'],
            ['低電位 (LOW)', 'LOW'],
          ],
        },
      ],
      output: 'Boolean',
      style: 'pins_blocks',
      tooltip: '判斷數位腳位是否為高電位或低電位（適合接按鈕感測）',
    },
    {
      type: 'arduino_analog_write',
      message0: '設定 PWM 腳位 %1 輸出值 %2',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: PWM_PIN_OPTIONS },
        { type: 'input_value', name: 'VALUE', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'pins_blocks',
      tooltip: '在支援 PWM 的腳位輸出 0~255 的類比訊號（analogWrite）',
    },
    {
      type: 'arduino_analog_read',
      message0: '讀取類比腳位 %1',
      args0: [{ type: 'field_dropdown', name: 'PIN', options: ANALOG_PIN_OPTIONS }],
      output: 'Number',
      style: 'pins_blocks',
      tooltip: '讀取類比輸入腳位數值（0~1023，analogRead）',
    },
    {
      type: 'arduino_millis',
      message0: '開機經過毫秒數 (millis)',
      output: 'Number',
      style: 'pins_blocks',
      tooltip: '回傳 Arduino 開機後經過的毫秒數',
    },

    // ===========================
    // 4. 感測與致動元件 (Sensors & Actuators)
    // ===========================
    {
      type: 'arduino_tone',
      message0: '蜂鳴器腳位 %1 頻率 %2 Hz 持續 %3 毫秒',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS },
        { type: 'input_value', name: 'FREQ', check: 'Number' },
        { type: 'input_value', name: 'DURATION', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'sensors_blocks',
      tooltip: '控制蜂鳴器發出指定頻率的聲音（tone）',
    },
    {
      type: 'arduino_no_tone',
      message0: '停止蜂鳴器腳位 %1',
      args0: [{ type: 'field_dropdown', name: 'PIN', options: DIGITAL_PIN_OPTIONS }],
      previousStatement: null,
      nextStatement: null,
      style: 'sensors_blocks',
      tooltip: '停止蜂鳴器發聲（noTone）',
    },
    {
      type: 'arduino_servo_write',
      message0: '伺服馬達腳位 %1 轉到 %2 度',
      args0: [
        { type: 'field_dropdown', name: 'PIN', options: PWM_PIN_OPTIONS },
        { type: 'input_value', name: 'ANGLE', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'sensors_blocks',
      tooltip: '控制伺服馬達轉到 0~180 度（自動引入 Servo.h 並 attach）',
    },
    {
      type: 'arduino_ultrasonic_read',
      message0: '超音波距離(cm) Trig %1 Echo %2',
      args0: [
        { type: 'field_dropdown', name: 'TRIG', options: DIGITAL_PIN_OPTIONS },
        { type: 'field_dropdown', name: 'ECHO', options: DIGITAL_PIN_OPTIONS },
      ],
      output: 'Number',
      style: 'sensors_blocks',
      tooltip: '讀取 HC-SR04 超音波感測器量測的距離（公分）',
    },
    {
      type: 'arduino_map',
      message0: '對應數值 %1 從 %2 ~ %3 到 %4 ~ %5',
      args0: [
        { type: 'input_value', name: 'VALUE', check: 'Number' },
        { type: 'input_value', name: 'FROM_LOW', check: 'Number' },
        { type: 'input_value', name: 'FROM_HIGH', check: 'Number' },
        { type: 'input_value', name: 'TO_LOW', check: 'Number' },
        { type: 'input_value', name: 'TO_HIGH', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      style: 'operators_blocks',
      tooltip: '將數值線性對應到另一個區間（Arduino map()）',
    },
    {
      type: 'arduino_constrain',
      message0: '限制數值 %1 在 %2 到 %3 之間',
      args0: [
        { type: 'input_value', name: 'VALUE', check: 'Number' },
        { type: 'input_value', name: 'MIN', check: 'Number' },
        { type: 'input_value', name: 'MAX', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      style: 'operators_blocks',
      tooltip: '將數值限制在最小與最大值之間（Arduino constrain()）',
    },

    // ===========================
    // 5. 序列埠 (Serial)
    // ===========================
    {
      type: 'serial_begin',
      message0: '啟動序列埠 鮑率 %1',
      args0: [{ type: 'field_dropdown', name: 'BAUD', options: BAUD_OPTIONS }],
      previousStatement: null,
      nextStatement: null,
      style: 'serial_blocks',
      tooltip: '設定序列埠通訊速率（Serial.begin）',
    },
    {
      type: 'serial_println',
      message0: '序列埠印出並換行 %1',
      args0: [{ type: 'input_value', name: 'TEXT' }],
      previousStatement: null,
      nextStatement: null,
      style: 'serial_blocks',
      tooltip: '透過序列埠送出資料並換行（Serial.println）',
    },
    {
      type: 'serial_print',
      message0: '序列埠印出 %1',
      args0: [{ type: 'input_value', name: 'TEXT' }],
      previousStatement: null,
      nextStatement: null,
      style: 'serial_blocks',
      tooltip: '透過序列埠送出資料不換行（Serial.print）',
    },
    {
      type: 'serial_available',
      message0: '序列埠有收到資料？',
      output: 'Boolean',
      style: 'serial_blocks',
      tooltip: '檢查序列埠緩衝區是否有可讀取資料（Serial.available() > 0）',
    },
    {
      type: 'serial_read_string',
      message0: '讀取序列埠文字',
      output: 'String',
      style: 'serial_blocks',
      tooltip: '讀取序列埠一行文字（Serial.readStringUntil(\'\\n\')）',
    },

    // ===========================
    // 6. 運算 (Operators)
    // ===========================
    {
      type: 'op_number',
      message0: '%1',
      args0: [{ type: 'field_number', name: 'NUM', value: 0 }],
      output: 'Number',
      style: 'operators_blocks',
      tooltip: '數字常數',
    },
    {
      type: 'op_text',
      message0: '「%1」',
      args0: [{ type: 'field_input', name: 'TEXT', text: 'Hello' }],
      output: 'String',
      style: 'operators_blocks',
      tooltip: '文字字串常數',
    },
    {
      type: 'op_boolean',
      message0: '%1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'BOOL',
          options: [
            ['真 (true)', 'true'],
            ['假 (false)', 'false'],
          ],
        },
      ],
      output: 'Boolean',
      style: 'operators_blocks',
      tooltip: '布林值常數',
    },
    {
      type: 'op_arithmetic',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A', check: 'Number' },
        {
          type: 'field_dropdown',
          name: 'OP',
          options: [
            ['+', '+'],
            ['-', '-'],
            ['×', '*'],
            ['÷', '/'],
          ],
        },
        { type: 'input_value', name: 'B', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      style: 'operators_blocks',
      tooltip: '四則運算',
    },
    {
      type: 'op_modulo',
      message0: '%1 除以 %2 的餘數',
      args0: [
        { type: 'input_value', name: 'A', check: 'Number' },
        { type: 'input_value', name: 'B', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      style: 'operators_blocks',
      tooltip: '取餘數運算（%）',
    },
    {
      type: 'op_random',
      message0: '隨機取數 %1 到 %2',
      args0: [
        { type: 'input_value', name: 'FROM', check: 'Number' },
        { type: 'input_value', name: 'TO', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      style: 'operators_blocks',
      tooltip: '回傳範圍內的隨機整數（含頭尾）',
    },
    {
      type: 'op_compare',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A' },
        {
          type: 'field_dropdown',
          name: 'OP',
          options: [
            ['=', '=='],
            ['≠', '!='],
            ['>', '>'],
            ['<', '<'],
            ['≥', '>='],
            ['≤', '<='],
          ],
        },
        { type: 'input_value', name: 'B' },
      ],
      inputsInline: true,
      output: 'Boolean',
      style: 'operators_blocks',
      tooltip: '數值或字串比較',
    },
    {
      type: 'op_logic',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A', check: 'Boolean' },
        {
          type: 'field_dropdown',
          name: 'OP',
          options: [
            ['且 (&&)', '&&'],
            ['或 (||)', '||'],
          ],
        },
        { type: 'input_value', name: 'B', check: 'Boolean' },
      ],
      inputsInline: true,
      output: 'Boolean',
      style: 'operators_blocks',
      tooltip: '邏輯且或運算',
    },
    {
      type: 'op_not',
      message0: '%1 不成立',
      args0: [{ type: 'input_value', name: 'A', check: 'Boolean' }],
      output: 'Boolean',
      style: 'operators_blocks',
      tooltip: '邏輯反向（!）',
    },
    {
      type: 'op_math_func',
      message0: '%1 ( %2 )',
      args0: [
        {
          type: 'field_dropdown',
          name: 'FUNC',
          options: [
            ['絕對值 abs', 'abs'],
            ['四捨五入 round', 'round'],
            ['無條件捨去 floor', 'floor'],
            ['無條件進位 ceil', 'ceil'],
            ['平方根 sqrt', 'sqrt'],
            ['sin (度)', 'sin'],
            ['cos (度)', 'cos'],
            ['tan (度)', 'tan'],
          ],
        },
        { type: 'input_value', name: 'NUM', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      style: 'operators_blocks',
      tooltip: '數學函式運算',
    },
    {
      type: 'op_join',
      message0: '字串組合 %1 和 %2',
      args0: [
        { type: 'input_value', name: 'A' },
        { type: 'input_value', name: 'B' },
      ],
      inputsInline: true,
      output: 'String',
      style: 'operators_blocks',
      tooltip: '將兩段文字或數值組合成字串（String(...) + String(...)）',
    },

    // ===========================
    // 7. 函式輔助積木 (Procedure Helpers & Local Variable)
    // ===========================
    {
      type: 'procedures_ifreturn_void',
      message0: '如果 %1 立即返回',
      args0: [
        {
          type: 'input_value',
          name: 'CONDITION',
          check: 'Boolean',
        },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'procedure_blocks',
      tooltip: '在無回傳函式（void）中使用：條件成立時立即結束函式（轉譯為 if (...) { return; }）',
    },
    {
      type: 'local_var_declare',
      message0: '區域變數 %1 %2 設為 %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'TYPE',
          options: [
            ['整數 int', 'int'],
            ['小數 float', 'float'],
            ['字串 String', 'String'],
          ],
        },
        {
          type: 'field_variable',
          name: 'VAR',
          variable: 'temp',
        },
        {
          type: 'input_value',
          name: 'VALUE',
        },
      ],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      style: 'procedure_blocks',
      tooltip: '在函式（或區塊）內宣告區域變數並設定初始值，不影響全域變數',
    },

    // ===========================
    // 8. 備註 (Comments)
    // ===========================
    {
      type: 'arduino_comment',
      message0: '單行註解 %1',
      args0: [{ type: 'field_input', name: 'TEXT', text: '說明文字' }],
      previousStatement: null,
      nextStatement: null,
      style: 'comments_blocks',
      tooltip: '在產生的 C 程式碼中插入單行註解（// ...）',
    },
    {
      type: 'arduino_multiline_comment',
      message0: '多行註解 %1',
      args0: [
        {
          type: 'field_multilinetext',
          name: 'TEXT',
          text: '多行說明文字\n按 Enter 可換行',
        },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'comments_blocks',
      tooltip: '在產生的 C 程式碼中插入多行區塊註解（/* ... */），輸入時按 Enter 可直接換行（Ctrl+Enter 完成）',
    },
  ]);
}
