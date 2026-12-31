import { describe, expect, it } from 'vitest';
import { findHoleContacts, getPartsOnBoard, settleOnBreadboard } from '../circuit/breadboardPlug';
import { CircuitHistory } from '../circuit/circuitHistory';
import { CIRCUIT_PRESETS } from '../circuit/circuitPresets';
import { solveCircuit } from '../circuit/circuitSolver';
import {
  getPinWorldPos,
  type CircuitComponent,
  type CircuitComponentType,
  type CircuitState,
  type CircuitWire,
} from '../circuit/circuitTypes';
import { validateCircuitState } from '../circuit/circuitValidator';
import { checkWiring } from '../circuit/wiringCheck';
import type { PinUsage } from '../generator/arduinoGenerator';
import { createShareLink, readShareHash } from '../share/shareLink';

const board: CircuitComponent = { id: 'bb', type: 'breadboard', x: 400, y: 100, breadboardSize: '400' };
const uno: CircuitComponent = { id: 'uno', type: 'arduino_uno', x: 0, y: 100 };
const use = (pin: string, mode: PinUsage['mode'] = 'OUTPUT'): PinUsage => ({ pin, mode, explicit: true });

/** Places a part so that `pinId` is a few pixels off the given hole, then lets go of it. */
function drop(id: string, type: CircuitComponentType, pinId: string, hole: string, extra = {}): CircuitComponent {
  const at0: CircuitComponent = { id, type, x: 0, y: 0, ...extra };
  const pin = getPinWorldPos(at0, pinId)!;
  const target = getPinWorldPos(board, hole)!;
  return settleOnBreadboard({ ...at0, x: target.x - pin.x + 4, y: target.y - pin.y - 3 }, [board, at0]);
}

function wire(from: string, to: string): CircuitWire {
  const ep = (s: string) => ({ componentId: s.split(':')[0], pinId: s.split(':')[1] });
  return { id: `${from}-${to}`, from: ep(from), to: ep(to), color: '#fff' };
}

const holes = (comp: CircuitComponent) => findHoleContacts(comp, [board, comp]).map((c) => `${c.pinId}@${c.hole.pinId}`);
const lit = (state: CircuitState) =>
  solveCircuit(state, { '9': { mode: 'OUTPUT', value: 1 } as never }, true).leds.led?.lit;

// D9 → a5 … resistor c5–c10 … LED anode e10 / cathode d9 → rail → GND, with no wire touching a part.
const res = drop('res', 'resistor', 't1', 'c5');
const led = drop('led', 'led', 'anode', 'e10');
const plugged: CircuitState = {
  components: [uno, board, res, led],
  wires: [wire('uno:D9', 'bb:a5'), wire('bb:a9', 'bb:tm_3'), wire('bb:tm_0', 'uno:GND_TOP')],
};

describe('插上麵包板導通', () => {
  it('放開元件時對齊孔位並插上，不需要另外接線', () => {
    expect(holes(res)).toEqual(['t1@c5', 't2@c10']);
    expect(holes(led)).toEqual(['cathode@d9', 'anode@e10']);
    expect([res.plugged, led.plugged]).toEqual([true, true]);
    expect(lit(plugged)).toBe(true);
  });

  it('舊專案中只是疊在麵包板上的元件不會突然導通', () => {
    const { plugged: _p, ...oldLed } = led;
    const checked = validateCircuitState({ ...plugged, components: [uno, board, res, oldLed] });
    if (!checked.ok) throw new Error(checked.error);
    expect(checked.state.components[3].plugged).toBeUndefined();
    expect(lit(checked.state)).toBe(false);
  });

  it('插上的狀態會隨專案儲存，格式錯誤則拒絕', () => {
    const checked = validateCircuitState(JSON.parse(JSON.stringify(plugged)));
    if (!checked.ok) throw new Error(checked.error);
    expect(lit(checked.state)).toBe(true);
    expect(validateCircuitState({ components: [{ ...led, plugged: 'yes' }], wires: [] }).ok).toBe(false);
  });

  it('拿離麵包板就斷開；Uno 與示波器不會插上', () => {
    expect(settleOnBreadboard({ ...led, x: 2000 }, [board, led]).plugged).toBeUndefined();
    for (const type of ['arduino_uno', 'oscilloscope'] as const) {
      expect(settleOnBreadboard({ id: 'x', type, x: 420, y: 100 }, [board]).plugged).toBeUndefined();
    }
  });

  it('Nano 跨在中央溝槽上時兩排腳位互不短路', () => {
    const nano = drop('nano', 'arduino_nano', 'D12', 'e3');
    expect(holes(nano)).toHaveLength(26);
    const state = { components: [board, nano], wires: [] };
    expect(solveCircuit(state, {}, false).warnings).toEqual([]);
    expect(checkWiring(state, [])).toEqual([]);
  });

  it('找得出要跟著麵包板移動的元件', () => {
    expect(getPartsOnBoard('bb', plugged.components).map((c) => c.id)).toEqual(['res', 'led']);
  });
});

describe('接線檢查', () => {
  const messages = (state: CircuitState, pins: PinUsage[] = [use('9')]) =>
    checkWiring(state, pins).map((i) => `${i.severity} ${i.message}`);
  const replace = (comp: CircuitComponent, wires = plugged.wires): CircuitState => ({
    components: plugged.components.map((c) => (c.id === comp.id ? comp : c)),
    wires,
  });

  it('正確的電路與內建範本沒有任何提示', () => {
    expect(messages(plugged)).toEqual([]);
    const pins: Record<string, PinUsage[]> = {
      'uno-blink': [use('LED_BUILTIN')],
      'uno-button-led': [use('2', 'INPUT_PULLUP'), use('13')],
      'nano-pwm': [use('9')],
    };
    for (const preset of CIRCUIT_PRESETS) {
      expect([preset.id, checkWiring(preset.state, pins[preset.id] ?? [])]).toEqual([preset.id, []]);
    }
  });

  it('程式用到但沒接線、或開發板沒有的腳位', () => {
    expect(messages(plugged, [use('9'), use('6'), use('A6', 'ANALOG_IN')])).toEqual([
      'warning 程式使用了 D6，但這個腳位沒有接線',
      'warning 程式使用了 A6，但電路中的開發板沒有這個腳位',
    ]);
  });

  it('LED 接反、忘了接 GND、沒有限流電阻', () => {
    // Flipped so the cathode is on the resistor's column and the anode on the grounded one.
    const reversed = drop('led', 'led', 'cathode', 'd10', { flipX: true });
    const wires = [wire('uno:D9', 'bb:a5'), wire('bb:a9', 'bb:tm_3'), wire('bb:tm_0', 'uno:GND_TOP')];
    expect(holes(reversed)).toEqual(['cathode@d10', 'anode@e9']);
    expect(messages(replace(reversed, wires))[0]).toMatch(/^error LED 燈：正負極接反/);

    expect(messages(replace(led, plugged.wires.slice(0, 2)))[0]).toMatch(/陰極.*沒有接回 GND/);
    const noResistor = {
      components: [uno, board, led],
      wires: [wire('uno:D9', 'bb:a10'), ...plugged.wires.slice(1)],
    };
    expect(messages(noResistor)[0]).toMatch(/沒有串聯限流電阻/);
  });

  it('LED 與按鈕串聯時不誤報', () => {
    const btn: CircuitComponent = { id: 'btn', type: 'button', x: 0, y: 600 };
    const wires = [
      wire('uno:D9', 'bb:a5'),
      wire('bb:a9', 'btn:1a'),
      wire('btn:2a', 'uno:GND_TOP'),
    ];
    expect(messages({ components: [...plugged.components, btn], wires })).toEqual([]);
  });

  it('按鈕腳位沒有上拉或下拉電阻', () => {
    const btn: CircuitComponent = { id: 'btn', type: 'button', x: 0, y: 600, pressed: true };
    const state = { components: [uno, btn], wires: [wire('uno:D2', 'btn:1a'), wire('btn:2a', 'uno:GND_1')] };
    expect(messages(state, [use('2', 'INPUT')])[0]).toMatch(/D2 的按鈕放開時電位不固定/);
    expect(messages(state, [use('2', 'INPUT_PULLUP')])).toEqual([]);
  });

  it('模組直插同一欄造成短路，旋轉後正常；電源沒接會指出', () => {
    const upright = drop('servo', 'servo_sg90', 'SIG', 'a5');
    expect(messages({ components: [uno, board, upright], wires: [] }, [])[0]).toMatch(/^error .*SIG.*VCC.*GND.*短路/);
    const turned = drop('servo', 'servo_sg90', 'SIG', 'c5', { rotation: 90 });
    const only = { components: [uno, board, turned], wires: [wire('uno:D6', 'bb:a5')] };
    expect(messages(only, [use('6', 'SERVO')])).toEqual([
      'warning 伺服馬達 SG90：VCC 沒有接到 5V；GND 沒有接到 GND',
    ]);
  });
});

describe('電路復原與重做', () => {
  const at = (x: number, extra = {}): CircuitState => ({
    components: [{ id: 'p', type: 'potentiometer', x, y: 0, ...extra }],
    wires: [],
  });

  it('一次拖曳只算一步，復原後可以重做', () => {
    const h = new CircuitHistory(at(0));
    h.record(at(5), false);
    h.record(at(9), true);
    h.record(at(20), false);
    expect(h.undo()!.components[0].x).toBe(9);
    expect(h.undo()!.components[0].x).toBe(0);
    expect(h.undo()).toBeNull();
    expect(h.redo()!.components[0].x).toBe(9);
    h.record(at(50), false);
    expect(h.canRedo).toBe(false);
  });

  it('按鈕、旋鈕與感測器操作不佔步驟，復原時也不會被改回', () => {
    const h = new CircuitHistory(at(0, { potPosition: 0.1 }));
    h.record(at(0, { potPosition: 0.9, pressed: true }), false);
    expect(h.canUndo).toBe(false);
    h.record(at(30, { potPosition: 0.9 }), false);
    h.record(at(30, { potPosition: 0.6 }), false);
    expect(h.undo()!.components[0]).toMatchObject({ x: 0, potPosition: 0.6 });
  });

  it('拖回原位不留下步驟', () => {
    const h = new CircuitHistory(at(0));
    h.record(at(5), false);
    h.record(at(0), true);
    expect(h.canUndo).toBe(false);
  });
});

describe('分享連結', () => {
  const workspace = {
    blocks: {
      languageVersion: 0,
      blocks: [{
        type: 'a', id: 'random-id', fields: { VAR: { id: 'var-id' } },
        inputs: { DO: { block: { type: 'b', id: 'random-2' }, shadow: { type: 's', id: 'random-3' } } },
        next: { block: { type: 'c', id: 'random-4' } },
      }],
    },
    variables: [{ name: '計數', id: 'var-id' }],
  };

  it('還原專案名稱、積木、變數與電路', async () => {
    const link = await createShareLink({ projectName: '小夜燈 1', workspace, circuit: plugged });
    expect(link).toMatch(/^https:\/\/gag19800328\.github\.io\/arduino_simulator\/#project=[\w-]+$/);
    const back = await readShareHash(new URL(link).hash);
    expect(back.projectName).toBe('小夜燈 1');
    expect(JSON.stringify(back.workspace)).not.toContain('random');
    expect(back.workspace).toMatchObject({ variables: workspace.variables });
    expect(JSON.stringify(back.workspace)).toContain('"VAR":{"id":"var-id"}');
    const checked = validateCircuitState(back.circuit);
    if (!checked.ok) throw new Error(checked.error);
    expect(lit({ ...checked.state, components: checked.state.components.map((c) => (c.type === 'led' ? { ...c, id: 'led' } : c)),
      wires: checked.state.wires })).toBe(true);
  });

  it('不完整的連結會說明原因', async () => {
    const hash = new URL(await createShareLink({ projectName: 'x', workspace, circuit: plugged })).hash;
    await expect(readShareHash(hash.slice(0, -20))).rejects.toThrow('連結不完整');
    await expect(readShareHash('#project=%%%')).rejects.toThrow('連結不完整');
  });
});
