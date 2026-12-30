import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import { registerArduinoBlocks } from '../blocks/arduinoBlocks';
import { copyBlockState } from '../blocks/duplicateBlocks';
import { SAMPLE_PROJECTS } from '../examples/sampleProjects';

describe('copyBlockState', () => {
  beforeAll(() => registerArduinoBlocks());

  const chain = (b: Blockly.Block | null): string[] => (b ? [b.type, ...chain(b.getNextBlock())] : []);

  it('copies one block, or the block with everything stacked below, leaving the original intact', () => {
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(SAMPLE_PROJECTS[0].state, ws);
    const source = ws.getAllBlocks(false).find((b) => chain(b).length >= 3 && b.getPreviousBlock())!;
    const original = chain(source);

    const one = Blockly.serialization.blocks.append(copyBlockState(source, false)!, ws);
    expect(chain(one)).toEqual([source.type]);
    expect(one.getChildren(false).length).toBe(source.getChildren(false).length - 1);

    const below = Blockly.serialization.blocks.append(copyBlockState(source, true)!, ws);
    expect(chain(below)).toEqual(original);
    expect(below.id).not.toBe(source.id);
    expect(below.getParent()).toBeNull();
    expect(chain(source)).toEqual(original);
    ws.dispose();
  });
});
