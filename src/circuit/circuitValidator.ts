import {
  BREADBOARD_DEFAULT_SIZE,
  BREADBOARD_SIZES,
  type BreadboardSize,
  COMPONENT_SPECS,
  LED_COLOR_MAP,
  SCOPE_MAX_CHANNELS,
  SCOPE_MIN_CHANNELS,
  getComponentSpec,
  type CircuitComponent,
  type CircuitComponentType,
  type CircuitState,
  type CircuitWire,
  type LedColorName,
  type WirePoint,
} from './circuitTypes';

export type CircuitValidationResult =
  | { ok: true; state: CircuitState }
  | { ok: false; error: string };

const VALID_ROTATIONS = new Set([0, 90, 180, 270]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Strictly validates an untrusted circuit payload (from .json project file or localStorage)
 * before allowing it into React state or the circuit solver (BUG-05).
 */
/**
 * Breadboards saved before sizes existed had rows A–D above and E–H below the centre gap.
 * Current boards have A–E above and F–J below, so the lower bank moves down one letter
 * to stay on the same side of the gap (and therefore on the same net).
 */
function upgradeLegacyBreadboardPin(pinId: string): string {
  const m = /^([e-h])(\d+)$/.exec(pinId);
  return m ? `${String.fromCharCode(m[1].charCodeAt(0) + 1)}${m[2]}` : pinId;
}

export function validateCircuitState(raw: unknown): CircuitValidationResult {
  if (!isPlainObject(raw)) {
    return { ok: false, error: '無效的電路資料格式：必須為物件' };
  }
  if (!Array.isArray(raw.components) || !Array.isArray(raw.wires)) {
    return { ok: false, error: '無效的電路資料格式：缺少 components 或 wires 陣列' };
  }

  const components: CircuitComponent[] = [];
  const compById = new Map<string, CircuitComponent>();
  const legacyBreadboards = new Set<string>();

  for (let i = 0; i < raw.components.length; i++) {
    const item = raw.components[i];
    if (!isPlainObject(item)) {
      return { ok: false, error: `電路元件 #${i + 1} 格式錯誤` };
    }
    const id = item.id;
    if (typeof id !== 'string' || !id.trim()) {
      return { ok: false, error: `電路元件 #${i + 1} 缺少有效 id` };
    }
    if (compById.has(id)) {
      return { ok: false, error: `電路包含重複的元件 id：${id}` };
    }
    const type = item.type;
    if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(COMPONENT_SPECS, type)) {
      return { ok: false, error: `電路包含未知元件類型：${String(type)}` };
    }
    if (typeof item.x !== 'number' || !Number.isFinite(item.x) || typeof item.y !== 'number' || !Number.isFinite(item.y)) {
      return { ok: false, error: `電路元件「${id}」座標無效` };
    }
    if (item.rotation !== undefined && (typeof item.rotation !== 'number' || !VALID_ROTATIONS.has(item.rotation))) {
      return { ok: false, error: `電路元件「${id}」旋轉角度無效` };
    }
    if (item.flipX !== undefined && typeof item.flipX !== 'boolean') {
      return { ok: false, error: `電路元件「${id}」水平翻轉設定無效` };
    }
    if (item.flipY !== undefined && typeof item.flipY !== 'boolean') {
      return { ok: false, error: `電路元件「${id}」垂直翻轉設定無效` };
    }
    if (item.plugged !== undefined && typeof item.plugged !== 'boolean') {
      return { ok: false, error: `電路元件「${id}」插孔狀態無效` };
    }
    if (item.resistance !== undefined && (typeof item.resistance !== 'number' || !Number.isFinite(item.resistance) || item.resistance <= 0)) {
      return { ok: false, error: `電阻元件「${id}」電阻值無效` };
    }
    if (
      item.ledColor !== undefined &&
      (typeof item.ledColor !== 'string' || !Object.prototype.hasOwnProperty.call(LED_COLOR_MAP, item.ledColor))
    ) {
      return { ok: false, error: `LED 元件「${id}」顏色無效：${String(item.ledColor)}` };
    }
    if (item.pressed !== undefined && typeof item.pressed !== 'boolean') {
      return { ok: false, error: `按鈕元件「${id}」狀態無效` };
    }
    if (item.label !== undefined && typeof item.label !== 'string') {
      return { ok: false, error: `電路元件「${id}」標籤格式無效` };
    }

    if (
      item.breadboardSize !== undefined &&
      (typeof item.breadboardSize !== 'string' ||
        !Object.prototype.hasOwnProperty.call(BREADBOARD_SIZES, item.breadboardSize))
    ) {
      return { ok: false, error: `麵包板「${id}」尺寸無效：${String(item.breadboardSize)}` };
    }

    if (
      item.potPosition !== undefined &&
      (typeof item.potPosition !== 'number' ||
        !Number.isFinite(item.potPosition) ||
        item.potPosition < 0 ||
        item.potPosition > 1)
    ) {
      return { ok: false, error: `可變電阻「${id}」旋鈕位置必須介於 0 到 1` };
    }

    if (
      item.scopeChannels !== undefined &&
      (typeof item.scopeChannels !== 'number' ||
        !Number.isInteger(item.scopeChannels) ||
        item.scopeChannels < SCOPE_MIN_CHANNELS ||
        item.scopeChannels > SCOPE_MAX_CHANNELS)
    ) {
      return {
        ok: false,
        error: `示波器「${id}」通道數必須為 ${SCOPE_MIN_CHANNELS}–${SCOPE_MAX_CHANNELS} 的整數`,
      };
    }

    const sensorNumFields = [
      'distanceCm',
      'hallValue',
      'lux',
      'temperature',
      'humidity',
      'joyX',
      'joyY',
    ] as const;
    const sensorProps: Partial<CircuitComponent> = {};
    for (const key of sensorNumFields) {
      const val = item[key];
      if (val !== undefined) {
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          return { ok: false, error: `電路元件「${id}」屬性 ${key} 必須為有效數值` };
        }
        sensorProps[key] = val;
      }
    }

    if (type === 'breadboard' && item.breadboardSize === undefined) legacyBreadboards.add(id);

    const sanitized: CircuitComponent = {
      id,
      type: type as CircuitComponentType,
      x: item.x,
      y: item.y,
      ...(item.rotation !== undefined ? { rotation: item.rotation as 0 | 90 | 180 | 270 } : {}),
      ...(item.flipX !== undefined ? { flipX: item.flipX } : {}),
      ...(item.flipY !== undefined ? { flipY: item.flipY } : {}),
      // Absent in projects saved before parts could be plugged in: those keep connecting by wires only.
      ...(item.plugged === true ? { plugged: true } : {}),
      ...(item.resistance !== undefined ? { resistance: item.resistance } : {}),
      ...(item.ledColor !== undefined ? { ledColor: item.ledColor as LedColorName } : {}),
      ...(item.pressed !== undefined ? { pressed: item.pressed } : {}),
      ...(item.label !== undefined ? { label: item.label } : {}),
      ...(type === 'breadboard'
        ? { breadboardSize: (item.breadboardSize as BreadboardSize | undefined) ?? BREADBOARD_DEFAULT_SIZE }
        : {}),
      ...(type === 'potentiometer' && item.potPosition !== undefined
        ? { potPosition: item.potPosition as number }
        : {}),
      ...(type === 'oscilloscope' && item.scopeChannels !== undefined
        ? { scopeChannels: item.scopeChannels as number }
        : {}),
      ...sensorProps,
    };
    components.push(sanitized);
    compById.set(id, sanitized);
  }

  const wires: CircuitWire[] = [];
  const wireIds = new Set<string>();

  for (let i = 0; i < raw.wires.length; i++) {
    const item = raw.wires[i];
    if (!isPlainObject(item)) {
      return { ok: false, error: `接線 #${i + 1} 格式錯誤` };
    }
    const id = item.id;
    if (typeof id !== 'string' || !id.trim()) {
      return { ok: false, error: `接線 #${i + 1} 缺少有效 id` };
    }
    if (wireIds.has(id)) {
      return { ok: false, error: `電路包含重複的接線 id：${id}` };
    }
    if (!isPlainObject(item.from) || !isPlainObject(item.to)) {
      return { ok: false, error: `接線「${id}」缺少端點資訊` };
    }
    const fromCompId = item.from.componentId;
    const rawFromPinId = item.from.pinId;
    const toCompId = item.to.componentId;
    const rawToPinId = item.to.pinId;
    if (
      typeof fromCompId !== 'string' ||
      typeof rawFromPinId !== 'string' ||
      typeof toCompId !== 'string' ||
      typeof rawToPinId !== 'string'
    ) {
      return { ok: false, error: `接線「${id}」端點型別無效` };
    }

    const fromPinId = legacyBreadboards.has(fromCompId) ? upgradeLegacyBreadboardPin(rawFromPinId) : rawFromPinId;
    const toPinId = legacyBreadboards.has(toCompId) ? upgradeLegacyBreadboardPin(rawToPinId) : rawToPinId;

    const fromComp = compById.get(fromCompId);
    const toComp = compById.get(toCompId);
    if (!fromComp || !toComp) {
      return { ok: false, error: `接線「${id}」參照了不存在的元件` };
    }
    const fromHasPin = getComponentSpec(fromComp).pins.some((p) => p.id === fromPinId);
    const toHasPin = getComponentSpec(toComp).pins.some((p) => p.id === toPinId);
    if (!fromHasPin || !toHasPin) {
      return { ok: false, error: `接線「${id}」參照了不存在的腳位` };
    }
    if (typeof item.color !== 'string' || !item.color.trim()) {
      return { ok: false, error: `接線「${id}」缺少顏色` };
    }

    let sanitizedWaypoints: WirePoint[] | undefined;
    if (item.waypoints !== undefined) {
      if (!Array.isArray(item.waypoints)) {
        return { ok: false, error: `接線「${id}」折點資料必須為陣列` };
      }
      sanitizedWaypoints = [];
      for (let wIdx = 0; wIdx < item.waypoints.length; wIdx++) {
        const pt = item.waypoints[wIdx];
        if (
          !isPlainObject(pt) ||
          typeof pt.x !== 'number' ||
          !Number.isFinite(pt.x) ||
          typeof pt.y !== 'number' ||
          !Number.isFinite(pt.y)
        ) {
          return { ok: false, error: `接線「${id}」第 ${wIdx + 1} 個折點座標無效` };
        }
        sanitizedWaypoints.push({ x: pt.x, y: pt.y });
      }
    }

    wireIds.add(id);
    wires.push({
      id,
      from: { componentId: fromCompId, pinId: fromPinId },
      to: { componentId: toCompId, pinId: toPinId },
      color: item.color,
      ...(sanitizedWaypoints && sanitizedWaypoints.length > 0 ? { waypoints: sanitizedWaypoints } : {}),
    });
  }

  return { ok: true, state: { components, wires } };
}
