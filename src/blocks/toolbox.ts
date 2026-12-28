import * as Blockly from 'blockly';

function numShadow(value: number) {
  return {
    shadow: {
      type: 'op_number',
      fields: { NUM: value },
    },
  };
}

function textShadow(text: string) {
  return {
    shadow: {
      type: 'op_text',
      fields: { TEXT: text },
    },
  };
}

/**
 * Scratch 3 style categorized Blockly toolbox (JSON format).
 * Order: 事件、控制、運算、變數、函式、Arduino 基礎積木（腳位、序列埠）、元件、註解
 */
export const ARDUINO_TOOLBOX: Blockly.utils.toolbox.ToolboxDefinition = {
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category',
      name: '事件',
      categorystyle: 'events_category',
      contents: [
        { kind: 'block', type: 'scratch_when_flag_clicked' },
        { kind: 'block', type: 'arduino_setup' },
        { kind: 'block', type: 'arduino_loop' },
      ],
    },
    {
      kind: 'category',
      name: '控制',
      categorystyle: 'control_category',
      contents: [
        {
          kind: 'block',
          type: 'control_wait_sec',
          inputs: { DURATION: numShadow(1) },
        },
        {
          kind: 'block',
          type: 'control_wait_ms',
          inputs: { MS: numShadow(500) },
        },
        { kind: 'block', type: 'control_forever' },
        {
          kind: 'block',
          type: 'control_repeat',
          inputs: { TIMES: numShadow(10) },
        },
        { kind: 'block', type: 'control_if' },
        { kind: 'block', type: 'control_if_else' },
        { kind: 'block', type: 'control_wait_until' },
        { kind: 'block', type: 'control_repeat_until' },
        { kind: 'block', type: 'control_while' },
        { kind: 'block', type: 'control_break' },
        { kind: 'block', type: 'control_stop' },
      ],
    },
    {
      kind: 'category',
      name: '運算',
      categorystyle: 'operators_category',
      contents: [
        {
          kind: 'block',
          type: 'op_arithmetic',
          fields: { OP: '+' },
          inputs: { A: numShadow(1), B: numShadow(1) },
        },
        {
          kind: 'block',
          type: 'op_arithmetic',
          fields: { OP: '-' },
          inputs: { A: numShadow(10), B: numShadow(1) },
        },
        {
          kind: 'block',
          type: 'op_arithmetic',
          fields: { OP: '*' },
          inputs: { A: numShadow(2), B: numShadow(3) },
        },
        {
          kind: 'block',
          type: 'op_arithmetic',
          fields: { OP: '/' },
          inputs: { A: numShadow(10), B: numShadow(2) },
        },
        {
          kind: 'block',
          type: 'op_modulo',
          inputs: { A: numShadow(10), B: numShadow(3) },
        },
        {
          kind: 'block',
          type: 'op_random',
          inputs: { FROM: numShadow(1), TO: numShadow(10) },
        },
        {
          kind: 'block',
          type: 'op_compare',
          fields: { OP: '>' },
          inputs: { A: numShadow(0), B: numShadow(50) },
        },
        {
          kind: 'block',
          type: 'op_compare',
          fields: { OP: '==' },
          inputs: { A: numShadow(0), B: numShadow(50) },
        },
        { kind: 'block', type: 'op_logic' },
        { kind: 'block', type: 'op_not' },
        {
          kind: 'block',
          type: 'op_math_func',
          inputs: { NUM: numShadow(9) },
        },
        {
          kind: 'block',
          type: 'arduino_map',
          inputs: {
            VALUE: numShadow(512),
            FROM_LOW: numShadow(0),
            FROM_HIGH: numShadow(1023),
            TO_LOW: numShadow(0),
            TO_HIGH: numShadow(255),
          },
        },
        {
          kind: 'block',
          type: 'arduino_constrain',
          inputs: {
            VALUE: numShadow(100),
            MIN: numShadow(0),
            MAX: numShadow(255),
          },
        },
        {
          kind: 'block',
          type: 'op_join',
          inputs: { A: textShadow('距離: '), B: textShadow('cm') },
        },
        { kind: 'block', type: 'op_number' },
        { kind: 'block', type: 'op_text' },
        { kind: 'block', type: 'op_boolean' },
      ],
    },
    {
      kind: 'category',
      name: '變數',
      categorystyle: 'variables_category',
      custom: 'VARIABLE',
    },
    {
      kind: 'category',
      name: '函式',
      categorystyle: 'functions_category',
      custom: 'PROCEDURE',
    },
    {
      kind: 'category',
      name: 'Arduino 基礎積木',
      categorystyle: 'arduino_base_category',
      expanded: true,
      contents: [
        {
          kind: 'category',
          name: '腳位',
          categorystyle: 'pins_category',
          contents: [
            { kind: 'block', type: 'arduino_builtin_led' },
            { kind: 'block', type: 'arduino_digital_write' },
            { kind: 'block', type: 'arduino_digital_read' },
            { kind: 'block', type: 'arduino_digital_is_high' },
            {
              kind: 'block',
              type: 'arduino_analog_write',
              inputs: { VALUE: numShadow(128) },
            },
            { kind: 'block', type: 'arduino_analog_read' },
            { kind: 'block', type: 'arduino_pin_mode' },
            { kind: 'block', type: 'arduino_millis' },
          ],
        },
        {
          kind: 'category',
          name: '序列埠',
          categorystyle: 'serial_category',
          contents: [
            { kind: 'block', type: 'serial_begin' },
            {
              kind: 'block',
              type: 'serial_println',
              inputs: { TEXT: textShadow('Hello Arduino!') },
            },
            {
              kind: 'block',
              type: 'serial_print',
              inputs: { TEXT: textShadow('數值: ') },
            },
            { kind: 'block', type: 'serial_available' },
            { kind: 'block', type: 'serial_read_string' },
          ],
        },
      ],
    },
    {
      kind: 'category',
      name: '元件',
      categorystyle: 'sensors_category',
      contents: [
        {
          kind: 'block',
          type: 'arduino_tone',
          inputs: {
            FREQ: numShadow(440),
            DURATION: numShadow(300),
          },
        },
        { kind: 'block', type: 'arduino_no_tone' },
        {
          kind: 'block',
          type: 'arduino_servo_write',
          inputs: { ANGLE: numShadow(90) },
        },
        {
          kind: 'block',
          type: 'arduino_ultrasonic_read',
          fields: { TRIG: '9', ECHO: '10' },
        },
      ],
    },
    {
      kind: 'category',
      name: '註解',
      categorystyle: 'comments_category',
      contents: [
        { kind: 'block', type: 'arduino_comment' },
        { kind: 'block', type: 'arduino_multiline_comment' },
      ],
    },
  ],
};
