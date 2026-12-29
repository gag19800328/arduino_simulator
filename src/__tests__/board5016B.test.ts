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
import { getStandaloneViewFromLocation, getSyncIdFromLocation } from '../sync/tabSync';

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

  it('solves all 11 5016B modules as powered, signalConnected, and active with zero warnings', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'board-5016b')!;
    const solved = solveCircuit(
      preset.state,
      {
        '2': { pin: '2', mode: 'OUTPUT', value: 0 },
        '3': { pin: '3', mode: 'PWM', value: 200 },
        '4': { pin: '4', mode: 'OUTPUT', value: 1 },
        '5': { pin: '5', mode: 'INPUT', value: 1 },
        '6': { pin: '6', mode: 'SERVO', value: 120 },
        '7': { pin: '7', mode: 'INPUT_PULLUP', value: 1 },
        '8': { pin: '8', mode: 'OUTPUT', value: 0 },
        '10': { pin: '10', mode: 'OUTPUT', value: 1 },
        '11': { pin: '11', mode: 'OUTPUT', value: 0 },
        '12': { pin: '12', mode: 'OUTPUT', value: 0 },
        A2: { pin: 'A2', mode: 'OUTPUT', value: 0 },
        A3: { pin: 'A3', mode: 'INPUT', value: 0 },
      },
      true,
    );

    expect(solved.warnings).toEqual([]);
    const moduleIds = preset.state.components
      .filter((c) => c.type !== 'arduino_nano')
      .map((c) => c.id);
    expect(moduleIds).toHaveLength(11);
    for (const id of moduleIds) {
      expect(solved.modules[id], `module ${id} should exist`).toBeDefined();
      expect(solved.modules[id].powered, `module ${id} powered`).toBe(true);
      expect(solved.modules[id].signalConnected, `module ${id} signalConnected`).toBe(true);
      expect(solved.modules[id].active, `module ${id} active`).toBe(true);
      expect(solved.modules[id].issue, `module ${id} issue`).toBeUndefined();
    }
  });

  it('powers down modules and drops sensor readings when 5V or GND rail is removed, and warns on reversed polarity', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'board-5016b')!;

    // Remove main 5V feed wire from Nano 5V pin
    const no5v = {
      ...preset.state,
      wires: preset.state.wires.filter((w) => w.id !== 'w5016_5v_right'),
    };
    const solvedNo5v = solveCircuit(
      no5v,
      {
        '6': { pin: '6', mode: 'SERVO', value: 150 },
        '8': { pin: '8', mode: 'OUTPUT', value: 0 },
      },
      true,
    );
    for (const id of [
      'servo_5016',
      'buzzer_5016',
      'strip_5016',
      'matrix_5016',
      'oled_5016',
      'hall_5016',
      'joy_5016',
    ]) {
      expect(solvedNo5v.modules[id].powered, `${id} without 5V`).toBe(false);
      expect(solvedNo5v.modules[id].active, `${id} inactive without 5V`).toBe(false);
    }
    expect(solvedNo5v.modules.buzzer_5016.buzzerOn).toBe(false);
    expect(solvedNo5v.analogInputs.A6).toBeUndefined();
    expect(solvedNo5v.analogInputs.A0).toBeUndefined();
    expect(solvedNo5v.analogInputs.A1).toBeUndefined();

    // Remove main GND feed wire from Nano GND_BOT pin
    const noGnd = {
      ...preset.state,
      wires: preset.state.wires.filter((w) => w.id !== 'w5016_gnd_right'),
    };
    const solvedNoGnd = solveCircuit(noGnd, {}, true);
    expect(solvedNoGnd.modules.hall_5016.powered).toBe(false);
    expect(solvedNoGnd.modules.joy_5016.powered).toBe(false);
    expect(solvedNoGnd.analogInputs.A6).toBeUndefined();

    // Reverse polarity on hall_5016 (swap VCC/GND on Nano rails)
    const reversed = {
      components: [
        { id: 'nano_1', type: 'arduino_nano' as const, x: 100, y: 100 },
        { id: 'hall_1', type: 'hall_sensor' as const, x: 400, y: 100, hallValue: 512 },
      ],
      wires: [
        {
          id: 'wr_vcc',
          from: { componentId: 'nano_1', pinId: 'GND_BOT' },
          to: { componentId: 'hall_1', pinId: 'VCC' },
          color: '#ef4444',
        },
        {
          id: 'wr_gnd',
          from: { componentId: 'nano_1', pinId: '5V' },
          to: { componentId: 'hall_1', pinId: 'GND' },
          color: '#1e293b',
        },
      ],
    };
    const solvedRev = solveCircuit(reversed, {}, true);
    expect(solvedRev.warnings.some((w) => w.code === 'POWER_REVERSE')).toBe(true);
    expect(solvedRev.modules.hall_1.powered).toBe(false);
  });

  it('solves L9110S dc_motor forward, reverse, stop, and disconnected states accurately', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'board-5016b')!;

    const fwd = solveCircuit(
      preset.state,
      {
        '2': { pin: '2', mode: 'OUTPUT', value: 0 },
        '3': { pin: '3', mode: 'PWM', value: 200 },
      },
      true,
    );
    expect(fwd.modules.motor_5016.motorSpeed).toBe(200);

    const rev = solveCircuit(
      preset.state,
      {
        '2': { pin: '2', mode: 'OUTPUT', value: 1 },
        '3': { pin: '3', mode: 'PWM', value: 75 },
      },
      true,
    );
    expect(rev.modules.motor_5016.motorSpeed).toBe(-180);

    const stopped = solveCircuit(
      preset.state,
      {
        '2': { pin: '2', mode: 'OUTPUT', value: 0 },
        '3': { pin: '3', mode: 'PWM', value: 0 },
      },
      true,
    );
    expect(stopped.modules.motor_5016.motorSpeed).toBe(0);

    const disconnected = {
      ...preset.state,
      wires: preset.state.wires.filter((w) => w.id !== 'w5016_m1' && w.id !== 'w5016_m2'),
    };
    const solvedDisc = solveCircuit(
      disconnected,
      {
        '2': { pin: '2', mode: 'OUTPUT', value: 0 },
        '3': { pin: '3', mode: 'PWM', value: 200 },
      },
      true,
    );
    expect(solvedDisc.modules.motor_5016.signalConnected).toBe(false);
    expect(solvedDisc.modules.motor_5016.motorSpeed).toBe(0);
  });

  it('initializes 5016B defaults, handles L9110S reverse PWM, auto-silences timed buzzer, and records sensor pins', () => {
    const ws = new Blockly.Workspace();
    const state = {
      variables: [
        { name: 'jx', id: 'v_jx' },
        { name: 'jy', id: 'v_jy' },
        { name: 'hl', id: 'v_hl' },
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
                type: 'b5016_motor_run',
                fields: { DIR: 'REV' },
                inputs: { SPEED: { block: { type: 'op_number', fields: { NUM: 180 } } } },
                next: {
                  block: {
                    type: 'b5016_buzzer_tone',
                    inputs: {
                      FREQ: { block: { type: 'op_number', fields: { NUM: 660 } } },
                      DURATION: { block: { type: 'op_number', fields: { NUM: 100 } } },
                    },
                    next: {
                      block: {
                        type: 'control_wait_sec',
                        inputs: { DURATION: { block: { type: 'op_number', fields: { NUM: 0.2 } } } },
                        next: {
                          block: {
                            type: 'variables_set',
                            fields: { VAR: { id: 'v_jx' } },
                            inputs: {
                              VALUE: {
                                block: { type: 'b5016_joystick_axis', fields: { AXIS: 'X' } },
                              },
                            },
                            next: {
                              block: {
                                type: 'variables_set',
                                fields: { VAR: { id: 'v_jy' } },
                                inputs: {
                                  VALUE: {
                                    block: { type: 'b5016_joystick_axis', fields: { AXIS: 'Y' } },
                                  },
                                },
                                next: {
                                  block: {
                                    type: 'variables_set',
                                    fields: { VAR: { id: 'v_hl' } },
                                    inputs: { VALUE: { block: { type: 'b5016_hall_read' } } },
                                    next: {
                                      block: {
                                        type: 'variables_set',
                                        fields: { VAR: { id: 'v_sw' } },
                                        inputs: {
                                          VALUE: { block: { type: 'b5016_joystick_pressed' } },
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
    const transpile = generateArduinoCode(ws);
    const program = extractSimProgram(ws, transpile);
    ws.dispose();

    expect(program.usesBoard5016B).toBe(true);

    const sim = new ArduinoSimulator(program, undefined, {
      readJoystickX: () => 222,
      readJoystickY: () => 777,
      readHall: () => 888,
      readJoystickPressed: () => true,
    });

    // Step 1: motor REV 180 (checks begin() defaults + L9110S polarity)
    let snap = sim.step();
    expect(snap.pins['7']?.mode).toBe('INPUT_PULLUP');
    expect(snap.pins['8']?.value).toBe(1);
    expect(snap.pins['2']?.value).toBe(1);
    expect(snap.pins['3']?.mode).toBe('PWM');
    expect(snap.pins['3']?.value).toBe(75);

    // Step 2: buzzer tone 660Hz for 100ms
    snap = sim.step();
    expect(snap.board5016B.buzzerOn).toBe(true);
    expect(snap.pins['8']?.value).toBe(0);

    // Step 3: wait 0.2s (200ms) -> buzzer auto-silenced back to HIGH (1)
    snap = sim.step();
    expect(snap.board5016B.buzzerOn).toBe(false);
    expect(snap.pins['8']?.value).toBe(1);

    // Steps 4-7: sensor reads recorded into snapshot.pins
    for (let i = 0; i < 4; i++) {
      snap = sim.step();
    }
    expect(snap.pins.A0?.value).toBe(222);
    expect(snap.pins.A1?.value).toBe(777);
    expect(snap.pins.A6?.value).toBe(888);
    expect(snap.pins['7']?.value).toBe(0);
  });

  it('does not trigger alarm on ultrasonic timeout (-1) in 5016B demo example', () => {
    const sample = SAMPLE_PROJECTS.find((p) => p.id === 'board-5016b-demo')!;
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(sample.state, ws);
    const transpile = generateArduinoCode(ws);
    const program = extractSimProgram(ws, transpile);
    ws.dispose();

    const sim = new ArduinoSimulator(program, undefined, {
      readUltrasonicCm: () => -1,
      readTemperatureC: () => 25,
      readHumidity: () => 50,
      readLightLux: () => 300,
    });

    let snap = sim.getSnapshot();
    for (let i = 0; i < 20; i++) {
      snap = sim.step();
    }
    expect(snap.board5016B.motorSpeed).toBe(0);
    expect(snap.board5016B.buzzerOn).toBe(false);
  });

  it('parses standalone view query parameter safely in tabSync', () => {
    expect(getStandaloneViewFromLocation('?view=circuit')).toBe('circuit');
    expect(getStandaloneViewFromLocation('?foo=1&view=waveform')).toBe('waveform');
    expect(getStandaloneViewFromLocation('?view=editor')).toBeNull();
    expect(getStandaloneViewFromLocation('')).toBeNull();
  });

  it('scopes pop-out tabs to one editor via the sync query parameter', () => {
    expect(getSyncIdFromLocation('?view=circuit&sync=abc123_xyz')).toBe('abc123_xyz');
    expect(getSyncIdFromLocation('?view=circuit')).toBeNull();
    expect(getSyncIdFromLocation('?sync=../evil')).toBeNull();
    expect(getSyncIdFromLocation('?sync=AB')).toBeNull();
  });
});
