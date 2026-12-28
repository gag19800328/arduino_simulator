import { describe, expect, it, beforeAll } from 'vitest';
import JSZip from 'jszip';
import * as Blockly from 'blockly';
import { registerArduinoBlocks } from '../blocks/arduinoBlocks';
import { generateArduinoCode } from '../generator/arduinoGenerator';
import {
  convertSb3TargetToWorkspace,
  listSb3Targets,
  parseSb3File,
} from '../sb3/sb3Importer';
import type { Sb3ProjectJson } from '../sb3/sb3Types';

describe('sb3Importer', () => {
  beforeAll(() => {
    registerArduinoBlocks();
  });

  function buildSampleSb3Json(): Sb3ProjectJson {
    return {
      targets: [
        {
          isStage: true,
          name: 'Stage',
          variables: {
            var_count_id: ['counter', 0],
          },
          blocks: {},
        },
        {
          isStage: false,
          name: 'Sprite1',
          variables: {},
          blocks: {
            hat1: {
              opcode: 'event_whenflagclicked',
              next: 'set1',
              parent: null,
              inputs: {},
              fields: {},
              shadow: false,
              topLevel: true,
            },
            set1: {
              opcode: 'data_setvariableto',
              next: 'forever1',
              parent: 'hat1',
              inputs: {
                VALUE: [1, [10, '0']],
              },
              fields: {
                VARIABLE: ['counter', 'var_count_id'],
              },
              shadow: false,
              topLevel: false,
            },
            forever1: {
              opcode: 'control_forever',
              next: null,
              parent: 'set1',
              inputs: {
                SUBSTACK: [2, 'change1'],
              },
              fields: {},
              shadow: false,
              topLevel: false,
            },
            change1: {
              opcode: 'data_changevariableby',
              next: 'say1',
              parent: 'forever1',
              inputs: {
                VALUE: [1, [4, '1']],
              },
              fields: {
                VARIABLE: ['counter', 'var_count_id'],
              },
              shadow: false,
              topLevel: false,
            },
            say1: {
              opcode: 'looks_sayforsecs',
              next: 'move1',
              parent: 'change1',
              inputs: {
                MESSAGE: [3, [12, 'counter', 'var_count_id'], [10, 'Hello!']],
                SECS: [1, [4, '1']],
              },
              fields: {},
              shadow: false,
              topLevel: false,
            },
            move1: {
              opcode: 'motion_movesteps',
              next: null,
              parent: 'say1',
              inputs: {
                STEPS: [1, [4, '10']],
              },
              fields: {},
              shadow: false,
              topLevel: false,
            },
          },
        },
      ],
    };
  }

  it('parses a zipped .sb3 archive, lists targets, converts blocks, and transpiles to Arduino C++', async () => {
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify(buildSampleSb3Json()));
    const archiveBytes = await zip.generateAsync({ type: 'uint8array' });

    const project = await parseSb3File(archiveBytes);
    const targets = listSb3Targets(project);

    expect(targets).toHaveLength(2);
    expect(targets[0].isStage).toBe(true);
    expect(targets[1].name).toBe('Sprite1');
    expect(targets[1].blockCount).toBe(6);

    const imported = convertSb3TargetToWorkspace(project, 1);
    expect(imported.targetName).toBe('Sprite1');
    expect(imported.unsupportedOpcodes).toContain('motion_movesteps');

    // Load converted workspace state into Blockly and transpile end-to-end!
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(imported.workspaceState, ws);
    const transpiled = generateArduinoCode(ws);
    ws.dispose();

    expect(transpiled.code).toContain('int counter = 0;');
    expect(transpiled.code).toContain('Serial.begin(9600);');
    expect(transpiled.code).toContain('counter = 0;');
    expect(transpiled.code).toContain('counter += 1;');
    expect(transpiled.code).toContain('Serial.println(counter);');
    expect(transpiled.code).toContain('delay(1000);');
    expect(transpiled.code).toContain('// [未對應 Scratch 積木: motion_movesteps]');
  });

  it('BUG-03: maps Scratch control_stop to valid control_stop C++ instead of illegal break', () => {
    const project: Sb3ProjectJson = {
      targets: [
        {
          isStage: false,
          name: 'Sprite1',
          variables: {},
          blocks: {
            hat: {
              opcode: 'event_whenflagclicked',
              next: 'forever1',
              parent: null,
              inputs: {},
              fields: {},
              shadow: false,
              topLevel: true,
            },
            forever1: {
              opcode: 'control_forever',
              next: null,
              parent: 'hat',
              inputs: { SUBSTACK: [2, 'stop1'] },
              fields: {},
              shadow: false,
              topLevel: false,
            },
            stop1: {
              opcode: 'control_stop',
              next: null,
              parent: 'forever1',
              inputs: {},
              fields: { STOP_OPTION: ['all', null] },
              shadow: false,
              topLevel: false,
            },
          },
        },
      ],
    };

    const imported = convertSb3TargetToWorkspace(project, 0);
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(imported.workspaceState, ws);
    const transpiled = generateArduinoCode(ws);
    ws.dispose();

    expect(transpiled.code).toContain('while (true) { delay(100); } // 停止執行程式');
    expect(transpiled.code).not.toContain('\n  break;');
  });
});
