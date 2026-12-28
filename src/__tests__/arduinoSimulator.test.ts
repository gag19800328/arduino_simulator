import { beforeAll, describe, expect, it } from 'vitest';
import * as Blockly from 'blockly';
import { registerArduinoBlocks } from '../blocks/arduinoBlocks';
import { SAMPLE_PROJECTS } from '../examples/sampleProjects';
import { generateArduinoCode } from '../generator/arduinoGenerator';
import { ArduinoSimulator, extractSimProgram } from '../simulator/arduinoSimulator';

describe('ArduinoSimulator', () => {
  beforeAll(() => {
    registerArduinoBlocks();
  });

  function createSimFromState(state: Record<string, unknown>, initialUltrasonic = 25) {
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(state, ws);
    const transpile = generateArduinoCode(ws);
    const program = extractSimProgram(ws, transpile);
    ws.dispose();
    const sim = new ArduinoSimulator(program, { ultrasonicCm: initialUltrasonic });
    return { sim, transpile };
  }

  it('steps through Blink in sync with exact generated C code line numbers', () => {
    const blink = SAMPLE_PROJECTS.find((p) => p.id === 'blink')!;
    const { sim, transpile } = createSimFromState(blink.state);
    const lines = transpile.code.split('\n');

    // Step 1: Serial.println("Arduino LED 閃爍啟動！") in setup()
    const s1 = sim.step();
    expect(s1.activeBlockId).toBeTruthy();
    expect(s1.activeLines.length).toBeGreaterThan(0);
    expect(lines[s1.activeLines[0] - 1]).toContain('Serial.println("Arduino LED 閃爍啟動！");');
    expect(s1.serialLines[0]?.text).toBe('Arduino LED 閃爍啟動！');

    // Step 2: digitalWrite(LED_BUILTIN, HIGH); in loop()
    const s2 = sim.step();
    expect(s2.loopIteration).toBe(1);
    expect(lines[s2.activeLines[0] - 1]).toContain('digitalWrite(LED_BUILTIN, HIGH);');
    expect(s2.pins.LED_BUILTIN?.value).toBe(1);

    // Step 3: delay(1000);
    const s3 = sim.step();
    expect(lines[s3.activeLines[0] - 1]).toContain('delay(1000);');
    expect(s3.suggestedDelayMs).toBe(1000);

    // Step 4: digitalWrite(LED_BUILTIN, LOW);
    const s4 = sim.step();
    expect(lines[s4.activeLines[0] - 1]).toContain('digitalWrite(LED_BUILTIN, LOW);');
    expect(s4.pins.LED_BUILTIN?.value).toBe(0);
  });

  it('tracks live variable values and change steps for PWM breathing example', () => {
    const pwm = SAMPLE_PROJECTS.find((p) => p.id === 'pwm-breathing')!;
    const { sim, transpile } = createSimFromState(pwm.state);

    expect(transpile.variables.map((v) => v.name)).toContain('brightness');
    const varId = transpile.variables.find((v) => v.name === 'brightness')!.id;

    // Step 1: brightness = 0
    const s1 = sim.step();
    expect(s1.variables[varId].value).toBe(0);

    // Step 2: enter repeat 51 times
    sim.step();
    // Step 3: analogWrite(9, brightness)
    const s3 = sim.step();
    expect(s3.pins['9']?.value).toBe(0);

    // Step 4: brightness += 5
    const s4 = sim.step();
    expect(s4.variables[varId].prevValue).toBe(0);
    expect(s4.variables[varId].value).toBe(5);
    expect(s4.variables[varId].changedAtStep).toBe(s4.stepCount);
  });

  it('reacts to interactive virtual ultrasonic distance changes mid-simulation', () => {
    const alarm = SAMPLE_PROJECTS.find((p) => p.id === 'ultrasonic-alarm')!;
    const { sim, transpile } = createSimFromState(alarm.state, 12);
    const distId = transpile.variables.find((v) => v.name === 'distance')!.id;

    // Run until buzzer activates (distance 12 < 20 -> tone(8, 880, 150))
    let snap = sim.getSnapshot();
    for (let i = 0; i < 6; i++) {
      snap = sim.step();
    }
    expect(snap.variables[distId].value).toBe(12);
    expect(snap.buzzer?.active).toBe(true);
    expect(snap.buzzer?.freq).toBe(880);

    // Change simulated ultrasonic distance to 50 cm (> 20) -> next loop calls noTone(8)
    sim.setUltrasonicInput(50);
    for (let i = 0; i < 6; i++) {
      snap = sim.step();
    }
    expect(snap.variables[distId].value).toBe(50);
    expect(snap.buzzer?.active).toBe(false);
  });

  it('BUG-02 & BUG-03 & BUG-04: matches Arduino C++ for 1/2 delay, repeat 2.5, and control_stop', () => {
    const state = {
      variables: [{ name: 'hits', id: 'v_hits' }],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'scratch_when_flag_clicked',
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
                    type: 'control_repeat',
                    inputs: {
                      TIMES: { block: { type: 'op_number', fields: { NUM: 2.5 } } },
                      BODY: {
                        block: {
                          type: 'math_change',
                          fields: { VAR: { id: 'v_hits' } },
                          inputs: { DELTA: { block: { type: 'op_number', fields: { NUM: 1 } } } },
                        },
                      },
                    },
                    next: {
                      block: {
                        type: 'control_forever',
                        inputs: {
                          BODY: { block: { type: 'control_stop' } },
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

    const { sim } = createSimFromState(state);
    // Step 1: wait 1 / 2 sec -> 500 ms
    const s1 = sim.step();
    expect(s1.suggestedDelayMs).toBe(500);

    // Repeat 2.5 -> executes exactly 2 iterations (4 steps: repeat header + change x 2)
    sim.step();
    sim.step();
    sim.step();
    const afterRepeat = sim.step();
    expect(afterRepeat.variables.v_hits.value).toBe(2);

    // Enters loop() -> hits control_stop -> next step finishes cleanly
    sim.step();
    const finished = sim.step();
    expect(finished.phase).toBe('finished');
  });

  it('evaluates procedures_ifreturn early return accurately in simulator', () => {
    const state = {
      variables: [
        { name: 'x', id: 'p_x' },
        { name: 'res1', id: 'v_res1' },
        { name: 'res2', id: 'v_res2' },
      ],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'procedures_defreturn',
            fields: { NAME: 'clampZero' },
            extraState: { params: [{ name: 'x', id: 'p_x' }] },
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
              RETURN: { block: { type: 'variables_get', fields: { VAR: { id: 'p_x' } } } },
            },
          },
          {
            type: 'arduino_setup',
            next: {
              block: {
                type: 'variables_set',
                fields: { VAR: { id: 'v_res1' } },
                inputs: {
                  VALUE: {
                    block: {
                      type: 'procedures_callreturn',
                      extraState: { name: 'clampZero', params: ['x'] },
                      inputs: { ARG0: { block: { type: 'op_number', fields: { NUM: -5 } } } },
                    },
                  },
                },
                next: {
                  block: {
                    type: 'variables_set',
                    fields: { VAR: { id: 'v_res2' } },
                    inputs: {
                      VALUE: {
                        block: {
                          type: 'procedures_callreturn',
                          extraState: { name: 'clampZero', params: ['x'] },
                          inputs: { ARG0: { block: { type: 'op_number', fields: { NUM: 12 } } } },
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

    const { sim } = createSimFromState(state);
    let snap = sim.getSnapshot();
    // Step into clampZero(-5) -> sets v_res1 = 0
    for (let i = 0; i < 6 && snap.variables.v_res1.changedAtStep === 0; i++) {
      snap = sim.step();
    }
    expect(snap.variables.v_res1.value).toBe(0);

    // Step into clampZero(12) -> sets v_res2 = 12
    for (let i = 0; i < 6 && snap.variables.v_res2.changedAtStep === 0; i++) {
      snap = sim.step();
    }
    expect(snap.variables.v_res2.value).toBe(12);
  });

  it('scopes function-local variables independently from global variables in simulator', () => {
    const state = {
      variables: [
        { name: 'a', id: 'p_a' },
        { name: 'b', id: 'p_b' },
        { name: 'temp', id: 'l_temp' },
        { name: 'out', id: 'g_out' },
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
                  fields: { TYPE: 'float', VAR: { id: 'l_temp' } },
                  inputs: {
                    VALUE: {
                      block: {
                        type: 'op_arithmetic',
                        fields: { OP: '+' },
                        inputs: {
                          A: { block: { type: 'variables_get', fields: { VAR: { id: 'p_a' } } } },
                          B: { block: { type: 'variables_get', fields: { VAR: { id: 'p_b' } } } },
                        },
                      },
                    },
                  },
                  next: {
                    block: {
                      type: 'variables_set',
                      fields: { VAR: { id: 'l_temp' } },
                      inputs: {
                        VALUE: {
                          block: {
                            type: 'op_arithmetic',
                            fields: { OP: '/' },
                            inputs: {
                              A: { block: { type: 'variables_get', fields: { VAR: { id: 'l_temp' } } } },
                              B: { block: { type: 'op_number', fields: { NUM: 2 } } },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
              RETURN: { block: { type: 'variables_get', fields: { VAR: { id: 'l_temp' } } } },
            },
          },
          {
            type: 'arduino_setup',
            next: {
              block: {
                type: 'variables_set',
                fields: { VAR: { id: 'g_out' } },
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

    const { sim } = createSimFromState(state);
    let snap = sim.getSnapshot();
    // Step into calcAvg(3, 4): call -> local_var_declare -> variables_set -> assign g_out = 3.5
    for (let i = 0; i < 6 && snap.variables.g_out.changedAtStep === 0; i++) {
      snap = sim.step();
    }
    expect(snap.variables.g_out.cType).toBe('float');
    expect(snap.variables.g_out.value).toBe(3.5);
  });

  it('Improvement #4: halts and sets haltedReason when a nested function call loops past step guard', () => {
    const state = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'procedures_defreturn',
            fields: { NAME: 'spinForever' },
            inputs: {
              STACK: {
                block: {
                  type: 'control_forever',
                  inputs: {
                    BODY: {
                      block: { type: 'control_wait_ms', inputs: { MS: { block: { type: 'op_number', fields: { NUM: 1 } } } } },
                    },
                  },
                },
              },
              RETURN: { block: { type: 'op_number', fields: { NUM: 1 } } },
            },
          },
          {
            type: 'arduino_setup',
            next: {
              block: {
                type: 'control_if',
                inputs: {
                  CONDITION: {
                    block: {
                      type: 'op_compare',
                      fields: { OP: '==' },
                      inputs: {
                        A: {
                          block: {
                            type: 'procedures_callreturn',
                            extraState: { name: 'spinForever', params: [] },
                          },
                        },
                        B: { block: { type: 'op_number', fields: { NUM: 1 } } },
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

    const { sim } = createSimFromState(state);
    const snap = sim.step();
    expect(snap.phase).toBe('paused');
    expect(snap.haltedReason).toContain('spinForever');
  });

  it('exits void function early on procedures_ifreturn_void without affecting caller', () => {
    const state = {
      variables: [
        { name: 'x', id: 'p_x' },
        { name: 'done', id: 'g_done' },
      ],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'procedures_defnoreturn',
            fields: { NAME: 'maybeBlink' },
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
          {
            type: 'arduino_setup',
            next: {
              block: {
                type: 'procedures_callnoreturn',
                extraState: { name: 'maybeBlink', params: ['x'] },
                inputs: { ARG0: { block: { type: 'op_number', fields: { NUM: 0 } } } },
                next: {
                  block: {
                    type: 'variables_set',
                    fields: { VAR: { id: 'g_done' } },
                    inputs: { VALUE: { block: { type: 'op_number', fields: { NUM: 1 } } } },
                  },
                },
              },
            },
          },
        ],
      },
    };

    const { sim } = createSimFromState(state);
    sim.step(); // call maybeBlink(0)
    sim.step(); // procedures_ifreturn_void -> true -> returns early, skipping LED HIGH
    const s3 = sim.step(); // continues in setup(): done = 1
    expect(s3.pins.LED_BUILTIN).toBeUndefined();
    expect(s3.variables.g_done.value).toBe(1);
  });
});
