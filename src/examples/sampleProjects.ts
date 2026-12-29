export interface SampleProject {
  id: string;
  title: string;
  description: string;
  state: Record<string, unknown>;
}

/**
 * Built-in educational Scratch 3 -> Arduino starter examples.
 */
export const SAMPLE_PROJECTS: SampleProject[] = [
  {
    id: 'blink',
    title: '1. 經典 LED 閃爍（Blink）',
    description: 'Scratch 綠旗起點 + 重複無限次，自動轉譯為 setup() 與 loop()',
    state: {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'scratch_when_flag_clicked',
            x: 40,
            y: 40,
            next: {
              block: {
                type: 'serial_println',
                inputs: {
                  TEXT: { block: { type: 'op_text', fields: { TEXT: 'Arduino LED 閃爍啟動！' } } },
                },
                next: {
                  block: {
                    type: 'control_forever',
                    inputs: {
                      BODY: {
                        block: {
                          type: 'arduino_builtin_led',
                          fields: { STATE: 'HIGH' },
                          next: {
                            block: {
                              type: 'control_wait_sec',
                              inputs: {
                                DURATION: { block: { type: 'op_number', fields: { NUM: 1 } } },
                              },
                              next: {
                                block: {
                                  type: 'arduino_builtin_led',
                                  fields: { STATE: 'LOW' },
                                  next: {
                                    block: {
                                      type: 'control_wait_sec',
                                      inputs: {
                                        DURATION: {
                                          block: { type: 'op_number', fields: { NUM: 1 } },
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
    },
  },
  {
    id: 'button-led',
    title: '2. 按鈕控制 LED 燈',
    description: '讀取數位腳位 2 按鈕狀態，按下時點亮腳位 13 LED',
    state: {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'arduino_setup',
            x: 40,
            y: 36,
            next: {
              block: {
                type: 'arduino_pin_mode',
                fields: { PIN: '2', MODE: 'INPUT_PULLUP' },
                next: {
                  block: {
                    type: 'serial_begin',
                    fields: { BAUD: '9600' },
                  },
                },
              },
            },
          },
          {
            type: 'arduino_loop',
            x: 40,
            y: 210,
            next: {
              block: {
                type: 'control_if_else',
                inputs: {
                  CONDITION: {
                    block: {
                      type: 'arduino_digital_is_high',
                      fields: { PIN: '2', STATE: 'LOW' },
                    },
                  },
                  THEN: {
                    block: {
                      type: 'arduino_digital_write',
                      fields: { PIN: '13', STATE: 'HIGH' },
                      next: {
                        block: {
                          type: 'serial_println',
                          inputs: {
                            TEXT: { block: { type: 'op_text', fields: { TEXT: '按鈕已按下' } } },
                          },
                        },
                      },
                    },
                  },
                  ELSE: {
                    block: {
                      type: 'arduino_digital_write',
                      fields: { PIN: '13', STATE: 'LOW' },
                    },
                  },
                },
                next: {
                  block: {
                    type: 'control_wait_ms',
                    inputs: {
                      MS: { block: { type: 'op_number', fields: { NUM: 50 } } },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    },
  },
  {
    id: 'pwm-breathing',
    title: '3. PWM 呼吸燈（變數與迴圈）',
    description: '透過變數與重複迴圈平滑調整 PWM 腳位 9 亮度',
    state: {
      variables: [{ name: 'brightness', id: 'var_brightness' }],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'scratch_when_flag_clicked',
            x: 40,
            y: 40,
            next: {
              block: {
                type: 'variables_set',
                fields: { VAR: { id: 'var_brightness' } },
                inputs: {
                  VALUE: { block: { type: 'op_number', fields: { NUM: 0 } } },
                },
                next: {
                  block: {
                    type: 'control_forever',
                    inputs: {
                      BODY: {
                        block: {
                          type: 'control_repeat',
                          inputs: {
                            TIMES: { block: { type: 'op_number', fields: { NUM: 51 } } },
                            BODY: {
                              block: {
                                type: 'arduino_analog_write',
                                fields: { PIN: '9' },
                                inputs: {
                                  VALUE: {
                                    block: {
                                      type: 'variables_get',
                                      fields: { VAR: { id: 'var_brightness' } },
                                    },
                                  },
                                },
                                next: {
                                  block: {
                                    type: 'math_change',
                                    fields: { VAR: { id: 'var_brightness' } },
                                    inputs: {
                                      DELTA: { block: { type: 'op_number', fields: { NUM: 5 } } },
                                    },
                                    next: {
                                      block: {
                                        type: 'control_wait_ms',
                                        inputs: {
                                          MS: { block: { type: 'op_number', fields: { NUM: 20 } } },
                                        },
                                      },
                                    },
                                  },
                                },
                              },
                            },
                          },
                          next: {
                            block: {
                              type: 'control_repeat',
                              inputs: {
                                TIMES: { block: { type: 'op_number', fields: { NUM: 51 } } },
                                BODY: {
                                  block: {
                                    type: 'arduino_analog_write',
                                    fields: { PIN: '9' },
                                    inputs: {
                                      VALUE: {
                                        block: {
                                          type: 'variables_get',
                                          fields: { VAR: { id: 'var_brightness' } },
                                        },
                                      },
                                    },
                                    next: {
                                      block: {
                                        type: 'math_change',
                                        fields: { VAR: { id: 'var_brightness' } },
                                        inputs: {
                                          DELTA: {
                                            block: { type: 'op_number', fields: { NUM: -5 } },
                                          },
                                        },
                                        next: {
                                          block: {
                                            type: 'control_wait_ms',
                                            inputs: {
                                              MS: {
                                                block: { type: 'op_number', fields: { NUM: 20 } },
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
    },
  },
  {
    id: 'ultrasonic-alarm',
    title: '4. 超音波倒車雷達警報',
    description: '讀取 HC-SR04 距離，低於 20 公分啟動蜂鳴器並印出序列埠資訊',
    state: {
      variables: [{ name: 'distance', id: 'var_distance' }],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'scratch_when_flag_clicked',
            x: 40,
            y: 40,
            next: {
              block: {
                type: 'serial_begin',
                fields: { BAUD: '9600' },
                next: {
                  block: {
                    type: 'control_forever',
                    inputs: {
                      BODY: {
                        block: {
                          type: 'variables_set',
                          fields: { VAR: { id: 'var_distance' } },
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
                              type: 'serial_println',
                              inputs: {
                                TEXT: {
                                  block: {
                                    type: 'op_join',
                                    inputs: {
                                      A: {
                                        block: { type: 'op_text', fields: { TEXT: '距離: ' } },
                                      },
                                      B: {
                                        block: {
                                          type: 'op_join',
                                          inputs: {
                                            A: {
                                              block: {
                                                type: 'variables_get',
                                                fields: { VAR: { id: 'var_distance' } },
                                              },
                                            },
                                            B: {
                                              block: { type: 'op_text', fields: { TEXT: ' cm' } },
                                            },
                                          },
                                        },
                                      },
                                    },
                                  },
                                },
                              },
                              next: {
                                block: {
                                  type: 'control_if_else',
                                  inputs: {
                                    CONDITION: {
                                      block: {
                                        type: 'op_logic',
                                        fields: { OP: '&&' },
                                        inputs: {
                                          A: {
                                            block: {
                                              type: 'op_compare',
                                              fields: { OP: '>' },
                                              inputs: {
                                                A: {
                                                  block: {
                                                    type: 'variables_get',
                                                    fields: { VAR: { id: 'var_distance' } },
                                                  },
                                                },
                                                B: {
                                                  block: { type: 'op_number', fields: { NUM: 0 } },
                                                },
                                              },
                                            },
                                          },
                                          B: {
                                            block: {
                                              type: 'op_compare',
                                              fields: { OP: '<' },
                                              inputs: {
                                                A: {
                                                  block: {
                                                    type: 'variables_get',
                                                    fields: { VAR: { id: 'var_distance' } },
                                                  },
                                                },
                                                B: {
                                                  block: { type: 'op_number', fields: { NUM: 20 } },
                                                },
                                              },
                                            },
                                          },
                                        },
                                      },
                                    },
                                    THEN: {
                                      block: {
                                        type: 'arduino_tone',
                                        fields: { PIN: '8' },
                                        inputs: {
                                          FREQ: {
                                            block: { type: 'op_number', fields: { NUM: 880 } },
                                          },
                                          DURATION: {
                                            block: { type: 'op_number', fields: { NUM: 150 } },
                                          },
                                        },
                                      },
                                    },
                                    ELSE: {
                                      block: {
                                        type: 'arduino_no_tone',
                                        fields: { PIN: '8' },
                                      },
                                    },
                                  },
                                  next: {
                                    block: {
                                      type: 'control_wait_ms',
                                      inputs: {
                                        MS: { block: { type: 'op_number', fields: { NUM: 200 } } },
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
    },
  },
  {
    id: 'board-5016b-demo',
    title: '5. 5016B 智慧數控教具板綜合示範',
    description: '結合 OLED、8×8 矩陣、RGB 燈條、超音波、溫濕度、光照度與馬達／伺服／蜂鳴器',
    state: {
      variables: [
        { name: 'dist', id: 'var_b5016_dist' },
        { name: 'temp', id: 'var_b5016_temp' },
      ],
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'scratch_when_flag_clicked',
            x: 40,
            y: 36,
            next: {
              block: {
                type: 'serial_begin',
                fields: { BAUD: '9600' },
                next: {
                  block: {
                    type: 'b5016_oled_clear',
                    next: {
                      block: {
                        type: 'b5016_oled_print',
                        fields: { ROW: '1' },
                        inputs: {
                          TEXT: { block: { type: 'op_text', fields: { TEXT: 'FabLab-NKNU 5016B' } } },
                        },
                        next: {
                          block: {
                            type: 'b5016_matrix_icon',
                            fields: { ICON: 'SMILE' },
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
                                    type: 'control_forever',
                                    inputs: {
                                      BODY: {
                                        block: {
                                          type: 'variables_set',
                                          fields: { VAR: { id: 'var_b5016_dist' } },
                                          inputs: {
                                            VALUE: { block: { type: 'b5016_ultrasonic' } },
                                          },
                                          next: {
                                            block: {
                                              type: 'variables_set',
                                              fields: { VAR: { id: 'var_b5016_temp' } },
                                              inputs: {
                                                VALUE: {
                                                  block: {
                                                    type: 'b5016_dht_read',
                                                    fields: { METRIC: 'TEMP' },
                                                  },
                                                },
                                              },
                                              next: {
                                                block: {
                                                  type: 'b5016_oled_print',
                                                  fields: { ROW: '2' },
                                                  inputs: {
                                                    TEXT: {
                                                      block: {
                                                        type: 'op_join',
                                                        inputs: {
                                                          A: {
                                                            block: {
                                                              type: 'op_text',
                                                              fields: { TEXT: 'Dist:' },
                                                            },
                                                          },
                                                          B: {
                                                            block: {
                                                              type: 'variables_get',
                                                              fields: {
                                                                VAR: { id: 'var_b5016_dist' },
                                                              },
                                                            },
                                                          },
                                                        },
                                                      },
                                                    },
                                                  },
                                                  next: {
                                                    block: {
                                                      type: 'b5016_oled_print',
                                                      fields: { ROW: '3' },
                                                      inputs: {
                                                        TEXT: {
                                                          block: {
                                                            type: 'op_join',
                                                            inputs: {
                                                              A: {
                                                                block: {
                                                                  type: 'op_text',
                                                                  fields: { TEXT: 'Temp:' },
                                                                },
                                                              },
                                                              B: {
                                                                block: {
                                                                  type: 'variables_get',
                                                                  fields: {
                                                                    VAR: { id: 'var_b5016_temp' },
                                                                  },
                                                                },
                                                              },
                                                            },
                                                          },
                                                        },
                                                      },
                                                      next: {
                                                        block: {
                                                          type: 'control_if_else',
                                                          inputs: {
                                                            CONDITION: {
                                                              block: {
                                                                type: 'op_logic',
                                                                fields: { OP: '&&' },
                                                                inputs: {
                                                                  A: {
                                                                    block: {
                                                                      type: 'op_compare',
                                                                      fields: { OP: '>' },
                                                                      inputs: {
                                                                        A: {
                                                                          block: {
                                                                            type: 'variables_get',
                                                                            fields: {
                                                                              VAR: { id: 'var_b5016_dist' },
                                                                            },
                                                                          },
                                                                        },
                                                                        B: {
                                                                          block: {
                                                                            type: 'op_number',
                                                                            fields: { NUM: 0 },
                                                                          },
                                                                        },
                                                                      },
                                                                    },
                                                                  },
                                                                  B: {
                                                                    block: {
                                                                      type: 'op_compare',
                                                                      fields: { OP: '<' },
                                                                      inputs: {
                                                                        A: {
                                                                          block: {
                                                                            type: 'variables_get',
                                                                            fields: {
                                                                              VAR: { id: 'var_b5016_dist' },
                                                                            },
                                                                          },
                                                                        },
                                                                        B: {
                                                                          block: {
                                                                            type: 'op_number',
                                                                            fields: { NUM: 20 },
                                                                          },
                                                                        },
                                                                      },
                                                                    },
                                                                  },
                                                                },
                                                              },
                                                            },
                                                            THEN: {
                                                              block: {
                                                                type: 'b5016_matrix_icon',
                                                                fields: { ICON: 'HEART' },
                                                                next: {
                                                                  block: {
                                                                    type: 'b5016_strip_fill',
                                                                    inputs: {
                                                                      R: {
                                                                        block: {
                                                                          type: 'op_number',
                                                                          fields: { NUM: 255 },
                                                                        },
                                                                      },
                                                                      G: {
                                                                        block: {
                                                                          type: 'op_number',
                                                                          fields: { NUM: 40 },
                                                                        },
                                                                      },
                                                                      B: {
                                                                        block: {
                                                                          type: 'op_number',
                                                                          fields: { NUM: 40 },
                                                                        },
                                                                      },
                                                                    },
                                                                    next: {
                                                                      block: {
                                                                        type: 'b5016_servo',
                                                                        inputs: {
                                                                          ANGLE: {
                                                                            block: {
                                                                              type: 'op_number',
                                                                              fields: { NUM: 150 },
                                                                            },
                                                                          },
                                                                        },
                                                                        next: {
                                                                          block: {
                                                                            type: 'b5016_motor_run',
                                                                            fields: { DIR: 'FWD' },
                                                                            inputs: {
                                                                              SPEED: {
                                                                                block: {
                                                                                  type: 'op_number',
                                                                                  fields: { NUM: 200 },
                                                                                },
                                                                              },
                                                                            },
                                                                            next: {
                                                                              block: {
                                                                                type: 'b5016_buzzer_tone',
                                                                                inputs: {
                                                                                  FREQ: {
                                                                                    block: {
                                                                                      type: 'op_number',
                                                                                      fields: { NUM: 880 },
                                                                                    },
                                                                                  },
                                                                                  DURATION: {
                                                                                    block: {
                                                                                      type: 'op_number',
                                                                                      fields: { NUM: 120 },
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
                                                            ELSE: {
                                                              block: {
                                                                type: 'b5016_matrix_icon',
                                                                fields: { ICON: 'SMILE' },
                                                                next: {
                                                                  block: {
                                                                    type: 'b5016_strip_fill',
                                                                    inputs: {
                                                                      R: {
                                                                        block: {
                                                                          type: 'op_number',
                                                                          fields: { NUM: 0 },
                                                                        },
                                                                      },
                                                                      G: {
                                                                        block: {
                                                                          type: 'op_number',
                                                                          fields: { NUM: 220 },
                                                                        },
                                                                      },
                                                                      B: {
                                                                        block: {
                                                                          type: 'op_number',
                                                                          fields: { NUM: 120 },
                                                                        },
                                                                      },
                                                                    },
                                                                    next: {
                                                                      block: {
                                                                        type: 'b5016_servo',
                                                                        inputs: {
                                                                          ANGLE: {
                                                                            block: {
                                                                              type: 'op_number',
                                                                              fields: { NUM: 30 },
                                                                            },
                                                                          },
                                                                        },
                                                                        next: {
                                                                          block: {
                                                                            type: 'b5016_motor_stop',
                                                                            next: {
                                                                              block: {
                                                                                type: 'b5016_buzzer_state',
                                                                                fields: { STATE: 'OFF' },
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
                                                          next: {
                                                            block: {
                                                              type: 'serial_println',
                                                              inputs: {
                                                                TEXT: {
                                                                  block: {
                                                                    type: 'op_join',
                                                                    inputs: {
                                                                      A: {
                                                                        block: {
                                                                          type: 'op_text',
                                                                          fields: { TEXT: 'Lux=' },
                                                                        },
                                                                      },
                                                                      B: {
                                                                        block: { type: 'b5016_light_lux' },
                                                                      },
                                                                    },
                                                                  },
                                                                },
                                                              },
                                                              next: {
                                                                block: {
                                                                  type: 'control_wait_ms',
                                                                  inputs: {
                                                                    MS: {
                                                                      block: {
                                                                        type: 'op_number',
                                                                        fields: { NUM: 500 },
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
    },
  },
];
