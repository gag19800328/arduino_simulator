import { beforeAll, describe, expect, it } from 'vitest';
import * as Blockly from 'blockly';
import { registerArduinoBlocks } from '../blocks/arduinoBlocks';
import { B5016_ICON_BITMAPS } from '../circuit/board5016BIcons';
import { CIRCUIT_PRESETS } from '../circuit/circuitPresets';
import { solveCircuit } from '../circuit/circuitSolver';
import { validateCircuitState } from '../circuit/circuitValidator';
import { SAMPLE_PROJECTS } from '../examples/sampleProjects';
import { generateArduinoCode } from '../generator/arduinoGenerator';
import { ArduinoSimulator, extractSimProgram } from '../simulator/arduinoSimulator';

describe('FabLab-NKNU 5016B board support', () => {
  beforeAll(() => {
    registerArduinoBlocks();
  });

  it('transpiles all 19 5016B blocks into Board5016B C++ API calls with proper types', () => {
    const ws = new Blockly.Workspace();
    const state = {
      variables: [
        { name: 'd', id: 'v_d' },
        { name: 't', id: 'v_t' },
        { name: 'lux', id: 'v_lux' },
        { name: 'hall', id: 'v_hall' },
        { name: 'jx', id: 'v_jx' },
        { name: 'sw', id: 'v_sw' },
      ],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'scratch_when_flag_clicked',
            x: 0,
            y: 0,
            next: {
              block: {
                type: 'b5016_oled_clear',
                next: {
                  block: {
                    type: 'b5016_oled_print',
                    fields: { ROW: '1' },
                    inputs: { TEXT: { block: { type: 'op_text', fields: { TEXT: '5016B' } } } },
                    next: {
                      block: {
                        type: 'b5016_matrix_icon',
                        fields: { ICON: 'HEART' },
                        next: {
                          block: {
                            type: 'b5016_matrix_pixel',
                            fields: { STATE: '1' },
                            inputs: {
                              ROW: { block: { type: 'op_number', fields: { NUM: 2 } } },
                              COL: { block: { type: 'op_number', fields: { NUM: 3 } } },
                            },
                            next: {
                              block: {
                                type: 'b5016_matrix_clear',
                                next: {
                                  block: {
                                    type: 'b5016_strip_pixel',
                                    inputs: {
                                      INDEX: { block: { type: 'op_number', fields: { NUM: 1 } } },
                                      R: { block: { type: 'op_number', fields: { NUM: 255 } } },
                                      G: { block: { type: 'op_number', fields: { NUM: 0 } } },
                                      B: { block: { type: 'op_number', fields: { NUM: 128 } } },
                                    },
                                    next: {
                                      block: {
                                        type: 'b5016_strip_fill',
                                        inputs: {
                                          R: { block: { type: 'op_number', fields: { NUM: 0 } } },
                                          G: { block: { type: 'op_number', fields: { NUM: 200 } } },
                                          B: { block: { type: 'op_number', fields: { NUM: 255 } } },
                                        },
                                        next: {
                                          block: {
                                            type: 'b5016_strip_clear',
                                            next: {
                                              block: {
                                                type: 'b5016_motor_run',
                                                fields: { DIR: 'REV' },
                                                inputs: {
                                                  SPEED: {
                                                    block: { type: 'op_number', fields: { NUM: 180 } },
                                                  },
                                                },
                                                next: {
                                                  block: {
                                                    type: 'b5016_motor_stop',
                                                    next: {
                                                      block: {
                                                        type: 'b5016_servo',
                                                        inputs: {
                                                          ANGLE: {
                                                            block: {
                                                              type: 'op_number',
                                                              fields: { NUM: 120 },
                                                            },
                                                          },
                                                        },
                                                        next: {
                                                          block: {
                                                            type: 'b5016_buzzer_state',
                                                            fields: { STATE: 'ON' },
                                                            next: {
                                                              block: {
                                                                type: 'b5016_buzzer_tone',
                                                                inputs: {
                                                                  FREQ: {
                                                                    block: {
                                                                      type: 'op_number',
                                                                      fields: { NUM: 523 },
                                                                    },
                                                                  },
                                                                  DURATION: {
                                                                    block: {
                                                                      type: 'op_number',
                                                                      fields: { NUM: 200 },
                                                                    },
                                                                  },
                                                                },
                                                                next: {
                                                                  block: {
                                                                    type: 'variables_set',
                                                                    fields: { VAR: { id: 'v_d' } },
                                                                    inputs: {
                                                                      VALUE: {
                                                                        block: {
                                                                          type: 'b5016_ultrasonic',
                                                                        },
                                                                      },
                                                                    },
                                                                    next: {
                                                                      block: {
                                                                        type: 'variables_set',
                                                                        fields: {
                                                                          VAR: { id: 'v_t' },
                                                                        },
                                                                        inputs: {
                                                                          VALUE: {
                                                                            block: {
                                                                              type: 'b5016_dht_read',
                                                                              fields: {
                                                                                METRIC: 'TEMP',
                                                                              },
                                                                            },
                                                                          },
                                                                        },
                                                                        next: {
                                                                          block: {
                                                                            type: 'variables_set',
                                                                            fields: {
                                                                              VAR: { id: 'v_lux' },
                                                                            },
                                                                            inputs: {
                                                                              VALUE: {
                                                                                block: {
                                                                                  type: 'b5016_light_lux',
                                                                                },
                                                                              },
                                                                            },
                                                                            next: {
                                                                              block: {
                                                                                type: 'variables_set',
                                                                                fields: {
                                                                                  VAR: {
                                                                                    id: 'v_hall',
                                                                                  },
                                                                                },
                                                                                inputs: {
                                                                                  VALUE: {
                                                                                    block: {
                                                                                      type: 'b5016_hall_read',
                                                                                    },
                                                                                  },
                                                                                },
                                                                                next: {
                                                                                  block: {
                                                                                    type: 'variables_set',
                                                                                    fields: {
                                                                                      VAR: {
                                                                                        id: 'v_jx',
                                                                                      },
                                                                                    },
                                                                                    inputs: {
                                                                                      VALUE: {
                                                                                        block: {
                                                                                          type: 'b5016_joystick_axis',
                                                                                          fields: {
                                                                                            AXIS: 'X',
                                                                                          },
                                                                                        },
                                                                                      },
                                                                                    },
                                                                                    next: {
                                                                                      block: {
                                                                                        type: 'variables_set',
                                                                                        fields: {
                                                                                          VAR: {
                                                                                            id: 'v_sw',
                                                                                          },
                                                                                        },
                                                                                        inputs: {
                                                                                          VALUE: {
                                                                                            block: {
                                                                                              type: 'b5016_joystick_pressed',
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
    Blockly.serialization.workspaces.load(state, ws);
    const res = generateArduinoCode(ws);
    ws.dispose();

    expect(res.code).toContain('#include <Board5016B.h>');
    expect(res.code).toContain('Board5016B board5016B;');
    expect(res.code).toContain('board5016B.begin();');
    expect(res.code).toContain('board5016B.oledClear();');
    expect(res.code).toContain('board5016B.oledPrint(1, "5016B");');
    expect(res.code).toContain('board5016B.matrixShowIcon(B5016_ICON_HEART);');
    expect(res.code).toContain('board5016B.matrixSetPixel(2, 3, true);');
    expect(res.code).toContain('board5016B.matrixClear();');
    expect(res.code).toContain('board5016B.stripSetPixel(1, 255, 0, 128);');
    expect(res.code).toContain('board5016B.stripFill(0, 200, 255);');
    expect(res.code).toContain('board5016B.stripClear();');
    expect(res.code).toContain('board5016B.motorRun(-(180));');
    expect(res.code).toContain('board5016B.motorStop();');
    expect(res.code).toContain('board5016B.servoWrite(120);');
    expect(res.code).toContain('board5016B.buzzerSet(true);');
    expect(res.code).toContain('board5016B.buzzerTone(523, 200);');
    expect(res.code).toContain('float d = 0.0;');
    expect(res.code).toContain('float t = 0.0;');
    expect(res.code).toContain('float lux = 0.0;');
    expect(res.code).toContain('int hall = 0;');
    expect(res.code).toContain('int jx = 0;');
    expect(res.code).toContain('int sw = 0;');
    expect(res.code).toContain('board5016B.readUltrasonicCm()');
    expect(res.code).toContain('board5016B.readTemperatureC()');
    expect(res.code).toContain('board5016B.readLightLux()');
    expect(res.code).toContain('board5016B.readHall()');
    expect(res.code).toContain('board5016B.readJoystickX()');
    expect(res.code).toContain('board5016B.isJoystickPressed()');
    // Should not emit duplicate pinMode lines for 5016B pins
    expect(res.code).not.toContain('pinMode(2,');
    expect(res.code).not.toContain('pinMode(10,');
  });

  it('simulates 5016B demo example with live sensor provider updates', () => {
    const sample = SAMPLE_PROJECTS.find((p) => p.id === 'board-5016b-demo')!;
    expect(sample).toBeDefined();

    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(sample.state, ws);
    const transpile = generateArduinoCode(ws);
    const program = extractSimProgram(ws, transpile);
    ws.dispose();

    const sim = new ArduinoSimulator(program, undefined, {
      readUltrasonicCm: () => 12,
      readTemperatureC: () => 28.5,
      readHumidity: () => 65,
      readLightLux: () => 480,
      readHall: () => 900,
      readJoystickX: () => 100,
      readJoystickY: () => 900,
      readJoystickPressed: () => true,
    });

    let snap = sim.getSnapshot();
    for (let i = 0; i < 16; i++) {
      snap = sim.step();
    }

    expect(snap.board5016B.oledLines[0]).toBe('FabLab-NKNU 5016B');
    expect(snap.board5016B.oledLines[1]).toBe('Dist:12');
    expect(snap.board5016B.oledLines[2]).toBe('Temp:28.5');
    expect(snap.board5016B.matrixRows).toEqual(B5016_ICON_BITMAPS.HEART);
    expect(snap.board5016B.stripPixels[0]).toBe('#ff2828');
    expect(snap.board5016B.servoAngle).toBe(150);
    expect(snap.board5016B.motorSpeed).toBe(200);
    expect(snap.board5016B.buzzerOn).toBe(true);
    expect(snap.serialLines.some((l) => l.text.includes('Lux=480'))).toBe(true);
  });

  it('validates and solves the full 5016B circuit preset with analog/joystick readings and zero warnings', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'board-5016b')!;
    expect(preset).toBeDefined();

    const validated = validateCircuitState(preset.state);
    expect(validated.ok).toBe(true);

    const modified = {
      ...preset.state,
      components: preset.state.components.map((c) => {
        if (c.id === 'hall_5016') return { ...c, hallValue: 1023 };
        if (c.id === 'joy_5016') return { ...c, joyX: 0, joyY: 1023, pressed: true };
        return c;
      }),
    };

    const solved = solveCircuit(
      modified,
      { '7': { pin: '7', mode: 'INPUT_PULLUP', value: 0 } },
      true,
    );
    expect(solved.warnings).toEqual([]);
    expect(solved.analogInputs.A6).toBe(1023);
    expect(solved.analogInputs.A0).toBe(0);
    expect(solved.analogInputs.A1).toBe(1023);
    expect(solved.digitalInputs['7']).toBe(0);

    // Reject invalid sensor numeric field
    const bad = {
      ...preset.state,
      components: preset.state.components.map((c) =>
        c.id === 'dht_5016' ? { ...c, temperature: 'hot' } : c,
      ),
    };
    expect(validateCircuitState(bad).ok).toBe(false);
  });
});
