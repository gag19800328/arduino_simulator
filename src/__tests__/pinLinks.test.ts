import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import pkg from '../../package.json';
import { registerArduinoBlocks } from '../blocks/arduinoBlocks';
import { generateArduinoCode } from '../generator/arduinoGenerator';
import { blocksOfPins, boardPinName, formatPins, pinsOfBlocks } from '../utils/pinLinks';
import { APP_VERSION } from '../version';

describe('積木與腳位對照', () => {
  beforeAll(() => registerArduinoBlocks());

  const transpile = (blocks: unknown[]) => {
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load({ blocks: { languageVersion: 0, blocks } }, ws);
    const result = generateArduinoCode(ws);
    ws.dispose();
    return result;
  };
  const chain = (...blocks: Array<Record<string, unknown>>): Record<string, unknown> =>
    blocks.reduceRight((next, block) => (Object.keys(next).length ? { ...block, next: { block: next } } : block), {});

  it('記錄每個腳位由哪些積木使用，包含數值積木與 noTone', () => {
    const { pinBlocks } = transpile([
      chain(
        { type: 'scratch_when_flag_clicked', id: 'flag' },
        { type: 'arduino_digital_write', id: 'w9', fields: { PIN: '9', STATE: 'HIGH' } },
        { type: 'arduino_builtin_led', id: 'led', fields: { STATE: 'HIGH' } },
        {
          type: 'arduino_analog_write',
          id: 'pwm9',
          fields: { PIN: '9' },
          inputs: { VALUE: { block: { type: 'arduino_analog_read', id: 'a0', fields: { PIN: 'A0' } } } },
        },
        { type: 'arduino_no_tone', id: 'quiet', fields: { PIN: '8' } },
        { type: 'b5016_motor_stop', id: 'motor' },
      ),
    ]);
    expect(pinBlocks).toEqual({
      '2': ['motor'],
      '3': ['motor'],
      '8': ['quiet'],
      '9': ['w9', 'pwm9'],
      '13': ['led'],
      A0: ['a0'],
    });
    expect(pinsOfBlocks(pinBlocks, ['pwm9', 'a0'])).toEqual(['9', 'A0']);
    expect(pinsOfBlocks(pinBlocks, ['flag'])).toEqual([]);
    expect(blocksOfPins(pinBlocks, ['2', '3', '9', '7'])).toEqual(['motor', 'w9', 'pwm9']);
  });

  it('統一同一腳位的不同名稱', () => {
    expect(['LED_BUILTIN', '14', '19', 'A3', '9'].map(boardPinName)).toEqual(['13', 'A0', 'A5', 'A3', '9']);
    expect(formatPins(['9', 'A0'])).toBe('D9、A0');
  });

  it('畫面上的版本與 package.json 一致', () => {
    expect(APP_VERSION).toBe(pkg.version);
  });
});
