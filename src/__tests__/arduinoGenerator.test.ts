import { describe, expect, it, beforeAll } from 'vitest';
import * as Blockly from 'blockly';
import { registerArduinoBlocks } from '../blocks/arduinoBlocks';
import { ARDUINO_TOOLBOX } from '../blocks/toolbox';
import { generateArduinoCode } from '../generator/arduinoGenerator';
import { SAMPLE_PROJECTS } from '../examples/sampleProjects';

describe('generateArduinoCode', () => {
  beforeAll(() => {
    registerArduinoBlocks();
  });

  function transpileFromState(state: Record<string, unknown>) {
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(state, ws);
    const result = generateArduinoCode(ws);
    ws.dispose();
    return result;
  }

  it('splits Scratch green-flag + forever into setup() and loop() with auto pinMode and Serial', () => {
    const blink = SAMPLE_PROJECTS.find((p) => p.id === 'blink')!;
    const result = transpileFromState(blink.state);

    expect(result.code).toContain('Serial.begin(9600);');
    expect(result.code).toContain('pinMode(LED_BUILTIN, OUTPUT);');
    expect(result.code).toContain('Serial.println("Arduino LED 閃爍啟動！");');
    expect(result.code).toContain('void setup() {');
    expect(result.code).toContain('void loop() {');
    expect(result.code).toContain('digitalWrite(LED_BUILTIN, HIGH);');
    expect(result.code).toContain('delay(1000);');
    expect(result.code).toContain('digitalWrite(LED_BUILTIN, LOW);');
    expect(result.stats.usesSerial).toBe(true);
    expect(result.diagnostics).toHaveLength(0);
  });

  it('respects explicit pinMode(INPUT_PULLUP) without duplicating auto pinMode(INPUT)', () => {
    const button = SAMPLE_PROJECTS.find((p) => p.id === 'button-led')!;
    const result = transpileFromState(button.state);

    expect(result.code).toContain('pinMode(2, INPUT_PULLUP);');
    expect(result.code).not.toContain('pinMode(2, INPUT);');
    expect(result.code).toContain('pinMode(13, OUTPUT);');
    expect(result.code).toContain('if ((digitalRead(2) == LOW)) {');
    expect(result.code).toContain('delay(50);');
  });

  it('generates Servo #include, declaration, attach, and ultrasonic helper automatically', () => {
    const state = {
      variables: [{ name: '距離', id: 'v_dist' }],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'scratch_when_flag_clicked',
            next: {
              block: {
                type: 'control_forever',
                inputs: {
                  BODY: {
                    block: {
                      type: 'variables_set',
                      fields: { VAR: { id: 'v_dist' } },
                      inputs: {
                        VALUE: {
                          block: {
                            type: 'arduino_ultrasonic_read',
                            fields: { TRIG: '9', ECHO: '10' },
                          },
                        },
                      },
                      next: {
                        block: {
                          type: 'arduino_servo_write',
                          fields: { PIN: '6' },
                          inputs: {
                            ANGLE: { block: { type: 'op_number', fields: { NUM: 90 } } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    };

    const result = transpileFromState(state);

    expect(result.code).toContain('#include <Servo.h>');
    expect(result.code).toContain('Servo servo_6;');
    expect(result.code).toContain('servo_6.attach(6);');
    expect(result.code).toContain('servo_6.write(90);');
    expect(result.code).toContain('float readUltrasonicCm(int trigPin, int echoPin)');
    expect(result.code).toContain('float var_');
    expect(result.code).toContain('// 變數：距離');
    expect(result.stats.usesServo).toBe(true);
    expect(result.stats.usesUltrasonic).toBe(true);
  });

  it('uses distinct loop indices for nested repeat blocks and warns on detached blocks', () => {
    const state = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_loop',
            next: {
              block: {
                type: 'control_repeat',
                inputs: {
                  TIMES: { block: { type: 'op_number', fields: { NUM: 3 } } },
                  BODY: {
                    block: {
                      type: 'control_repeat',
                      inputs: {
                        TIMES: { block: { type: 'op_number', fields: { NUM: 4 } } },
                        BODY: {
                          block: {
                            type: 'control_wait_ms',
                            inputs: { MS: { block: { type: 'op_number', fields: { NUM: 100 } } } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          {
            type: 'arduino_builtin_led',
            fields: { STATE: 'HIGH' },
          },
        ],
      },
    };

    const result = transpileFromState(state);

    expect(result.code).toContain('for (int i = 0; i < 3; i++) {');
    expect(result.code).toContain('for (int j = 0; j < 4; j++) {');
    expect(result.diagnostics.some((d) => d.severity === 'warning')).toBe(true);
  });

  it('generates single-line and multi-line comments and removes raw C block from toolbox', () => {
    const state = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_setup',
            next: {
              block: {
                id: 'blk@special*id/1',
                type: 'arduino_comment',
                fields: { TEXT: '初始化 LED 腳位' },
                next: {
                  block: {
                    id: 'blk@multi@id',
                    type: 'arduino_multiline_comment',
                    fields: { TEXT: '第一行說明\n第二行說明\n避免提早關閉 */ 測試' },
                  },
                },
              },
            },
          },
        ],
      },
    };

    const result = transpileFromState(state);

    expect(result.code).toContain('  // 初始化 LED 腳位');
    expect(result.code).toContain('  /*\n   * 第一行說明\n   * 第二行說明\n   * 避免提早關閉 * / 測試\n   */');

    const toolboxJson = JSON.stringify(ARDUINO_TOOLBOX);
    expect(toolboxJson).not.toContain('arduino_raw_c');
    expect(toolboxJson).toContain('arduino_comment');
    expect(toolboxJson).toContain('arduino_multiline_comment');

    // Verify category order and nested Arduino 基礎積木 subcategories
    const topCategories = (ARDUINO_TOOLBOX as { contents: Array<{ name: string; contents?: Array<{ name?: string }> }> }).contents;
    expect(topCategories.map((c) => c.name)).toEqual([
      '事件',
      '控制',
      '運算',
      '變數',
      '函式',
      'Arduino 基礎積木',
      '元件',
      '5016B 教具板',
      '註解',
    ]);
    const arduinoBase = topCategories.find((c) => c.name === 'Arduino 基礎積木');
    expect(arduinoBase?.contents?.map((c) => c.name)).toEqual(['腳位', '序列埠']);

    const operatorsCat = topCategories.find((c) => c.name === '運算');
    const sensorsCat = topCategories.find((c) => c.name === '元件');
    const opTypes = (operatorsCat?.contents as Array<{ type?: string }> | undefined)?.map((b) => b.type) ?? [];
    const sensorTypes = (sensorsCat?.contents as Array<{ type?: string }> | undefined)?.map((b) => b.type) ?? [];
    expect(opTypes).toContain('arduino_map');
    expect(opTypes).toContain('arduino_constrain');
    expect(sensorTypes).not.toContain('arduino_map');
    expect(sensorTypes).not.toContain('arduino_constrain');

    // Verify map and constrain blocks use operators_blocks green style
    const ws = new Blockly.Workspace();
    const mapBlock = ws.newBlock('arduino_map');
    const constrainBlock = ws.newBlock('arduino_constrain');
    expect(mapBlock.getStyleName()).toBe('operators_blocks');
    expect(constrainBlock.getStyleName()).toBe('operators_blocks');
    ws.dispose();
  });

  it('BUG-02: emits floating-point division for integer literals and variables', () => {
    const state = {
      variables: [{ name: 'x', id: 'v_x' }],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_setup',
            next: {
              block: {
                type: 'control_wait_sec',
                inputs: {
                  DURATION: {
                    block: {
                      type: 'op_arithmetic',
                      fields: { OP: '/' },
                      inputs: {
                        A: { block: { type: 'op_number', fields: { NUM: 1 } } },
                        B: { block: { type: 'op_number', fields: { NUM: 2 } } },
                      },
                    },
                  },
                },
                next: {
                  block: {
                    type: 'serial_println',
                    inputs: {
                      TEXT: {
                        block: {
                          type: 'op_arithmetic',
                          fields: { OP: '/' },
                          inputs: {
                            A: { block: { type: 'variables_get', fields: { VAR: { id: 'v_x' } } } },
                            B: { block: { type: 'op_number', fields: { NUM: 2 } } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    };

    const result = transpileFromState(state);
    expect(result.code).toContain('delay((unsigned long)(((1.0 / 2)) * 1000));');
    expect(result.code).not.toContain('(1 / 2)');
    expect(result.code).toContain('Serial.println(((float)(x) / (2)));');
  });

  it('BUG-03: distinguishes inner-loop break, top-level loop return, and control_stop', () => {
    // 1. break directly inside hoisted forever (loop()) -> return; (valid C++!)
    const topBreak = transpileFromState({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'scratch_when_flag_clicked',
            next: {
              block: {
                type: 'control_forever',
                inputs: {
                  BODY: { block: { type: 'control_break' } },
                },
              },
            },
          },
        ],
      },
    });
    expect(topBreak.code).toContain('return; // 結束本次 loop()');
    expect(topBreak.code).not.toContain('\n  break;');
    expect(topBreak.diagnostics.some((d) => d.severity === 'warning')).toBe(true);

    // 2. break inside inner repeat loop -> break; (valid C++!)
    const innerBreak = transpileFromState({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_loop',
            next: {
              block: {
                type: 'control_repeat',
                inputs: {
                  TIMES: { block: { type: 'op_number', fields: { NUM: 5 } } },
                  BODY: { block: { type: 'control_break' } },
                },
              },
            },
          },
        ],
      },
    });
    expect(innerBreak.code).toContain('for (int i = 0; i < 5; i++) {\n    break;\n  }');
    expect(innerBreak.diagnostics).toHaveLength(0);

    // 3. control_stop -> halting loop
    const stopAll = transpileFromState({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_loop',
            next: { block: { type: 'control_stop' } },
          },
        ],
      },
    });
    expect(stopAll.code).toContain('while (true) { delay(100); } // 停止執行程式');
  });

  it('BUG-04: floors decimal repeat counts and snapshots dynamic repeat counts once', () => {
    const state = {
      variables: [{ name: 'n', id: 'v_n' }],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_setup',
            next: {
              block: {
                type: 'control_repeat',
                inputs: {
                  TIMES: { block: { type: 'op_number', fields: { NUM: 2.5 } } },
                  BODY: {
                    block: {
                      type: 'control_wait_ms',
                      inputs: { MS: { block: { type: 'op_number', fields: { NUM: 1 } } } },
                    },
                  },
                },
                next: {
                  block: {
                    type: 'control_repeat',
                    inputs: {
                      TIMES: { block: { type: 'variables_get', fields: { VAR: { id: 'v_n' } } } },
                      BODY: {
                        block: {
                          type: 'math_change',
                          fields: { VAR: { id: 'v_n' } },
                          inputs: { DELTA: { block: { type: 'op_number', fields: { NUM: 1 } } } },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    };

    const result = transpileFromState(state);
    expect(result.code).toContain('for (int i = 0; i < 2; i++) {');
    expect(result.code).not.toContain('i < 2.5');
    expect(result.code).toContain('for (int i = 0, _n_i = (int)floor(n); i < _n_i; i++) {');
  });

  it('supports procedures_ifreturn inside custom functions and infers float return type for float params', () => {
    const state = {
      variables: [
        { name: 'x', id: 'p_x' },
        { name: 'y', id: 'p_y' },
      ],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'procedures_defreturn',
            fields: { NAME: 'safeSum' },
            extraState: {
              params: [
                { name: 'x', id: 'p_x' },
                { name: 'y', id: 'p_y' },
              ],
            },
            inputs: {
              STACK: {
                block: {
                  type: 'procedures_ifreturn',
                  inputs: {
                    CONDITION: {
                      block: {
                        type: 'op_compare',
                        fields: { OP: '<' },
                        inputs: {
                          A: { block: { type: 'variables_get', fields: { VAR: { id: 'p_x' } } } },
                          B: { block: { type: 'op_number', fields: { NUM: 0 } } },
                        },
                      },
                    },
                    VALUE: { block: { type: 'op_number', fields: { NUM: 0 } } },
                  },
                },
              },
              RETURN: {
                block: {
                  type: 'op_arithmetic',
                  fields: { OP: '+' },
                  inputs: {
                    A: { block: { type: 'variables_get', fields: { VAR: { id: 'p_x' } } } },
                    B: { block: { type: 'variables_get', fields: { VAR: { id: 'p_y' } } } },
                  },
                },
              },
            },
          },
        ],
      },
    };

    const result = transpileFromState(state);
    expect(result.code).toContain('float safeSum(float x, float y) {');
    expect(result.code).toContain('if ((x < 0)) {\n    return 0;\n  }');
    expect(result.code).toContain('return (x + y);');
  });

  it('declares function-local variables inside procedures without polluting global variables', () => {
    const state = {
      variables: [
        { name: 'a', id: 'p_a' },
        { name: 'b', id: 'p_b' },
        { name: 'avg', id: 'l_avg' },
        { name: 'result', id: 'g_result' },
      ],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'procedures_defreturn',
            fields: { NAME: 'calcAvg' },
            extraState: {
              params: [
                { name: 'a', id: 'p_a' },
                { name: 'b', id: 'p_b' },
              ],
            },
            inputs: {
              STACK: {
                block: {
                  type: 'local_var_declare',
                  fields: { TYPE: 'float', VAR: { id: 'l_avg' } },
                  inputs: {
                    VALUE: {
                      block: {
                        type: 'op_arithmetic',
                        fields: { OP: '/' },
                        inputs: {
                          A: {
                            block: {
                              type: 'op_arithmetic',
                              fields: { OP: '+' },
                              inputs: {
                                A: { block: { type: 'variables_get', fields: { VAR: { id: 'p_a' } } } },
                                B: { block: { type: 'variables_get', fields: { VAR: { id: 'p_b' } } } },
                              },
                            },
                          },
                          B: { block: { type: 'op_number', fields: { NUM: 2 } } },
                        },
                      },
                    },
                  },
                },
              },
              RETURN: { block: { type: 'variables_get', fields: { VAR: { id: 'l_avg' } } } },
            },
          },
          {
            type: 'arduino_setup',
            next: {
              block: {
                type: 'variables_set',
                fields: { VAR: { id: 'g_result' } },
                inputs: {
                  VALUE: {
                    block: {
                      type: 'procedures_callreturn',
                      extraState: { name: 'calcAvg', params: ['a', 'b'] },
                      inputs: {
                        ARG0: { block: { type: 'op_number', fields: { NUM: 3 } } },
                        ARG1: { block: { type: 'op_number', fields: { NUM: 4 } } },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    };

    const result = transpileFromState(state);
    expect(result.code).toContain('float calcAvg(float a, float b) {');
    expect(result.code).toContain('float avg = ((float)((a + b)) / (2));');
    expect(result.code).toContain('return avg;');
    // Local-only variable `avg` must NOT appear in the global variable section
    const globalsSection = result.code.split('// 自訂函式')[0];
    expect(globalsSection).toContain('float result = 0.0;');
    expect(globalsSection).not.toContain('avg');
    expect(result.variables.map((v) => v.name)).toEqual(['result']);
  });

  it('generates bare if (...) { return; } without return 0 inside void functions', () => {
    const state = {
      variables: [{ name: 'x', id: 'p_x' }],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'procedures_defnoreturn',
            fields: { NAME: 'checkPos' },
            extraState: { params: [{ name: 'x', id: 'p_x' }] },
            inputs: {
              STACK: {
                block: {
                  type: 'procedures_ifreturn_void',
                  inputs: {
                    CONDITION: {
                      block: {
                        type: 'op_compare',
                        fields: { OP: '<=' },
                        inputs: {
                          A: { block: { type: 'variables_get', fields: { VAR: { id: 'p_x' } } } },
                          B: { block: { type: 'op_number', fields: { NUM: 0 } } },
                        },
                      },
                    },
                  },
                  next: {
                    block: {
                      type: 'arduino_builtin_led',
                      fields: { STATE: 'HIGH' },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    };

    const result = transpileFromState(state);
    expect(result.code).toContain('void checkPos(float x) {');
    expect(result.code).toContain('if ((x <= 0)) {\n    return;\n  }');
    expect(result.code).not.toContain('return 0');
  });

  it('declares global variable when a procedure parameter variable is also used in loop()', () => {
    const state = {
      variables: [
        { name: 'y', id: 'v_y' },
        { name: 'x', id: 'v_x' },
        { name: 'temp', id: 'v_temp' },
      ],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'procedures_defreturn',
            fields: { NAME: 'SUM2' },
            extraState: {
              params: [
                { name: 'y', id: 'v_y' },
                { name: 'x', id: 'v_x' },
              ],
            },
            inputs: {
              STACK: {
                block: {
                  type: 'local_var_declare',
                  fields: { TYPE: 'float', VAR: { id: 'v_temp' } },
                  inputs: {
                    VALUE: {
                      block: {
                        type: 'op_arithmetic',
                        fields: { OP: '+' },
                        inputs: {
                          A: { block: { type: 'variables_get', fields: { VAR: { id: 'v_x' } } } },
                          B: { block: { type: 'variables_get', fields: { VAR: { id: 'v_y' } } } },
                        },
                      },
                    },
                  },
                },
              },
              RETURN: { block: { type: 'variables_get', fields: { VAR: { id: 'v_temp' } } } },
            },
          },
          {
            type: 'arduino_loop',
            next: {
              block: {
                type: 'variables_set',
                fields: { VAR: { id: 'v_y' } },
                inputs: { VALUE: { block: { type: 'op_number', fields: { NUM: 0 } } } },
                next: {
                  block: {
                    type: 'serial_print',
                    inputs: {
                      TEXT: {
                        block: {
                          type: 'procedures_callreturn',
                          extraState: { name: 'SUM2', params: ['y', 'x'] },
                          inputs: {
                            ARG0: { block: { type: 'op_number', fields: { NUM: 0 } } },
                            ARG1: { block: { type: 'op_number', fields: { NUM: 0 } } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    };

    const result = transpileFromState(state);
    const globalsSection = result.code.split('// 自訂函式')[0];
    // y IS used in loop() -> MUST be declared globally so `y = 0;` compiles cleanly!
    expect(globalsSection).toContain('int y = 0;');
    // x and temp are ONLY used inside SUM2 -> must NOT pollute globals!
    expect(globalsSection).not.toContain('x =');
    expect(globalsSection).not.toContain('temp =');
    expect(result.code).toContain('float SUM2(float y, float x) {');
    expect(result.code).toContain('y = 0;');
  });

  it('BUG-06: flags error diagnostic and errorBlockIds when setup local variable is referenced in loop()', () => {
    const state = {
      variables: [{ name: 'counter', id: 'v_counter' }],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'scratch_when_flag_clicked',
            next: {
              block: {
                id: 'decl_counter',
                type: 'local_var_declare',
                fields: { TYPE: 'int', VAR: { id: 'v_counter' } },
                inputs: { VALUE: { block: { type: 'op_number', fields: { NUM: 0 } } } },
                next: {
                  block: {
                    type: 'control_forever',
                    inputs: {
                      BODY: {
                        block: {
                          id: 'print_counter',
                          type: 'serial_println',
                          inputs: {
                            TEXT: {
                              block: {
                                id: 'get_counter',
                                type: 'variables_get',
                                fields: { VAR: { id: 'v_counter' } },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    };

    const result = transpileFromState(state);
    expect(result.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    expect(result.errorBlockIds).toContain('decl_counter');
    expect(result.errorBlockIds).toContain('get_counter');
  });
});
