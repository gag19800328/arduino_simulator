import * as Blockly from 'blockly';

const DUPLICATE_ONE_ID = 'arduinoDuplicateOne';
const DUPLICATE_BELOW_ID = 'arduinoDuplicateBelow';
/** Where the pointer holds the new block, in screen pixels from its top-left corner. */
const GRAB_OFFSET = { x: 16, y: 18 };

/**
 * Serialized copy of a block including everything plugged into it (values, loop bodies).
 * `withFollowing` also takes the blocks stacked below it.
 */
export function copyBlockState(
  block: Blockly.Block,
  withFollowing: boolean,
): Blockly.serialization.blocks.State | null {
  return Blockly.serialization.blocks.save(block, { addNextBlocks: withFollowing, saveIds: false });
}

// Blockly's menu callback only receives the event that opened the menu, so the pointer is tracked here.
let lastPointer = { clientX: 0, clientY: 0, pointerType: '' };
function trackPointer(e: PointerEvent): void {
  lastPointer = { clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType };
}

function duplicate(source: Blockly.BlockSvg, withFollowing: boolean): void {
  const ws = source.workspace;
  const state = copyBlockState(source, withFollowing);
  if (!state) return;

  // A touch pointer has no hover position to follow, so the copy is just placed beside the original.
  const follow = lastPointer.pointerType === 'mouse' || lastPointer.pointerType === 'pen';
  const at = follow
    ? Blockly.utils.svgMath.screenToWsCoordinates(
        ws,
        new Blockly.utils.Coordinate(lastPointer.clientX - GRAB_OFFSET.x, lastPointer.clientY - GRAB_OFFSET.y),
      )
    : Blockly.utils.Coordinate.sum(source.getRelativeToSurfaceXY(), new Blockly.utils.Coordinate(48, 48));
  state.x = at.x;
  state.y = at.y;

  // One group for create + move + connect, so a single undo removes the copy.
  Blockly.Events.setGroup(true);
  let following = false;
  try {
    const copy = Blockly.serialization.blocks.append(state, ws, { recordUndo: true }) as Blockly.BlockSvg;
    Blockly.common.setSelected(copy);
    if (follow) {
      followPointer(copy);
      following = true;
    }
  } finally {
    if (!following) Blockly.Events.setGroup(false);
  }
}

/** Keeps a block attached to the mouse without a button held; the next click drops it, Esc discards it. */
function followPointer(block: Blockly.BlockSvg): void {
  const ws = block.workspace;
  const start = { x: lastPointer.clientX, y: lastPointer.clientY };
  const dragger = new Blockly.dragging.Dragger(block, ws);

  // Modifier keys would make Blockly split the stack, so events are rebuilt without them.
  const plainEvent = (clientX: number, clientY: number) =>
    new PointerEvent('pointermove', { clientX, clientY, pointerType: 'mouse' });
  const moveTo = (clientX: number, clientY: number): PointerEvent => {
    const event = plainEvent(clientX, clientY);
    dragger.onDrag(event, new Blockly.utils.Coordinate(clientX - start.x, clientY - start.y));
    return event;
  };
  /** Keeps the block inside the workspace when the pointer is over another panel. */
  const clampToWorkspace = (e: PointerEvent): [number, number] => {
    const r = ws.getInjectionDiv().getBoundingClientRect();
    return [
      Math.max(r.left, Math.min(r.right - 1, e.clientX)),
      Math.max(r.top, Math.min(r.bottom - 1, e.clientY)),
    ];
  };
  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  const listeners: [string, (e: Event) => void][] = [
    ['pointermove', (e) => {
      if (block.isDeadOrDying()) finish();
      else moveTo(...clampToWorkspace(e as PointerEvent));
    }],
    ['pointerdown', (e) => {
      swallow(e);
      if (!block.isDeadOrDying()) dragger.onDragEnd(moveTo(...clampToWorkspace(e as PointerEvent)));
      finish();
      swallowRestOfClick();
    }],
    ['keydown', (e) => {
      swallow(e); // shortcuts such as undo or delete would act on a block that is mid-drag
      if ((e as KeyboardEvent).key !== 'Escape') return;
      if (!block.isDeadOrDying()) {
        // Finish far from everything so nothing gets connected, then discard the copy. The area left
        // of the toolbox counts as a delete zone, so Blockly has usually disposed it by itself.
        dragger.onDragEnd(moveTo(-1e5, -1e5));
        void Blockly.renderManagement.finishQueuedRenders().then(() => {
          if (!block.isDeadOrDying()) block.dispose(false);
        });
      }
      finish();
    }],
    ['wheel', swallow], // scrolling or zooming would shift the block away from the pointer
  ];

  function finish(): void {
    for (const [type, fn] of listeners) window.removeEventListener(type, fn, true);
    // Blockly snaps the dropped block to the grid after the next render; keep that in the same undo step.
    const group = Blockly.Events.getGroup();
    void Blockly.renderManagement.finishQueuedRenders().then(() => {
      if (Blockly.Events.getGroup() === group) Blockly.Events.setGroup(false);
    });
  }

  /** The click that drops the block must not also press whatever is underneath it. */
  function swallowRestOfClick(): void {
    const types = ['mousedown', 'pointerup', 'mouseup', 'click', 'contextmenu'];
    const swallowOnce = (e: Event) => {
      swallow(e);
      // `click` and `contextmenu` follow pointerup within the same input, so stop shortly after it.
      if (e.type === 'pointerup') {
        window.setTimeout(() => {
          for (const type of types) window.removeEventListener(type, swallowOnce, true);
        }, 50);
      }
    };
    for (const type of types) window.addEventListener(type, swallowOnce, true);
  }

  dragger.onDragStart(plainEvent(start.x, start.y));
  for (const [type, fn] of listeners) {
    window.addEventListener(type, fn, { capture: true, passive: false });
  }
}

/** Replaces Blockly's single "Duplicate" entry with 「複製單個」 and 「以下複製」. Safe to call repeatedly. */
export function registerDuplicateMenuItems(): void {
  const registry = Blockly.ContextMenuRegistry.registry;
  if (registry.getItem(DUPLICATE_ONE_ID)) return;
  if (registry.getItem('blockDuplicate')) registry.unregister('blockDuplicate');

  for (const type of ['pointermove', 'pointerdown', 'pointerup'] as const) {
    window.addEventListener(type, trackPointer, { capture: true, passive: true });
  }

  const availability = (block: Blockly.BlockSvg | undefined): string => {
    if (!block || block.isInFlyout || !block.isDeletable() || !block.isMovable()) return 'hidden';
    return block.isDuplicatable() ? 'enabled' : 'disabled';
  };

  registry.register({
    id: DUPLICATE_ONE_ID,
    weight: 1,
    scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK,
    displayText: '複製單個',
    preconditionFn: ({ block }) => availability(block),
    callback: ({ block }) => block && duplicate(block, false),
  });
  registry.register({
    id: DUPLICATE_BELOW_ID,
    weight: 1.1,
    scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK,
    displayText: '以下複製',
    preconditionFn: ({ block }) => {
      // Value blocks can never have anything below them.
      if (!block?.nextConnection) return 'hidden';
      const state = availability(block);
      return state === 'enabled' && !block.getNextBlock() ? 'disabled' : state;
    },
    callback: ({ block }) => block && duplicate(block, true),
  });
}
