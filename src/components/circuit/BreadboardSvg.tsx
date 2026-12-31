import React, { useMemo } from 'react';
import {
  BREADBOARD_SIZES,
  getBreadboardSize,
  getComponentSpec,
  type BreadboardSize,
  type CircuitComponent,
  type PinDef,
} from '../../circuit/circuitTypes';

const HOLE_R = 3.6;

/** Static artwork: board, rails, labels and holes. Memoized because the largest board has 830 holes. */
const BreadboardArt = React.memo(function BreadboardArt({
  compId,
  size,
}: {
  compId: string;
  size: BreadboardSize;
}) {
  const spec = getComponentSpec({ type: 'breadboard', breadboardSize: size });
  const { cols } = BREADBOARD_SIZES[size];
  const pinAt = (id: string) => spec.pins.find((p) => p.id === id);
  const e1 = pinAt('e1')!;
  const f1 = pinAt('f1')!;
  const right = spec.width - 14;

  const rail = (prefix: 't' | 'b') => {
    const plus = pinAt(`${prefix}p_0`);
    const minus = pinAt(`${prefix}m_0`);
    if (!plus || !minus) return null;
    return (
      <g key={prefix}>
        <line x1={20} y1={plus.y - 8} x2={right} y2={plus.y - 8} stroke="#ef4444" strokeWidth={1.6} />
        <line x1={20} y1={minus.y + 8} x2={right} y2={minus.y + 8} stroke="#3b82f6" strokeWidth={1.6} />
        <text x={12} y={plus.y + 4} fill="#ef4444" fontSize={12} fontWeight={800} textAnchor="middle">+</text>
        <text x={12} y={minus.y + 4} fill="#3b82f6" fontSize={12} fontWeight={800} textAnchor="middle">−</text>
      </g>
    );
  };

  const colNumbers = Array.from({ length: cols }, (_, c) => c + 1).filter((n) => n === 1 || n % 5 === 0);

  return (
    <g>
      <rect x={8} y={(e1.y + f1.y) / 2 - 4} width={spec.width - 16} height={8} rx={2} fill="#e2e8f0" />
      {rail('t')}
      {rail('b')}
      {['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((row) => (
        <text
          key={row}
          x={12}
          y={pinAt(`${row}1`)!.y + 2.5}
          fill="#64748b"
          fontSize={7}
          textAnchor="middle"
          fontFamily="monospace"
        >
          {row}
        </text>
      ))}
      {colNumbers.map((n) => (
        <React.Fragment key={n}>
          <text x={pinAt(`a${n}`)!.x} y={pinAt(`a${n}`)!.y - 9} fill="#64748b" fontSize={7} textAnchor="middle" fontFamily="monospace">
            {n}
          </text>
          <text x={pinAt(`j${n}`)!.x} y={pinAt(`j${n}`)!.y + 14} fill="#64748b" fontSize={7} textAnchor="middle" fontFamily="monospace">
            {n}
          </text>
        </React.Fragment>
      ))}
      {spec.pins.map((pin) => (
        <circle
          key={pin.id}
          cx={pin.x}
          cy={pin.y}
          r={HOLE_R}
          fill="#0f172a"
          stroke="#64748b"
          strokeWidth={1.2}
          className="circuit-pin-dot"
          data-comp-id={compId}
          data-pin-id={pin.id}
        />
      ))}
    </g>
  );
});

interface BreadboardSvgProps {
  comp: CircuitComponent;
  isSelected: boolean;
  pendingPinId: string | null;
  hoveredPinId: string | null;
  hoveredGroup: string | null;
  onPinMouseDown: (e: React.MouseEvent, pinId: string) => void;
  onPinClick: (e: React.MouseEvent, pinId: string) => void;
  onHoverPin: (pin: PinDef | null) => void;
}

export const BreadboardSvg: React.FC<BreadboardSvgProps> = ({
  comp,
  isSelected,
  pendingPinId,
  hoveredPinId,
  hoveredGroup,
  onPinMouseDown,
  onPinClick,
  onHoverPin,
}) => {
  const size = getBreadboardSize(comp);
  const spec = getComponentSpec(comp);
  const pinById = useMemo(() => new Map(spec.pins.map((p) => [p.id, p])), [spec]);
  const pinIdOf = (e: React.MouseEvent): string | null =>
    e.target instanceof Element ? e.target.getAttribute('data-pin-id') : null;

  const highlighted = spec.pins.filter(
    (p) =>
      p.id === pendingPinId ||
      p.id === hoveredPinId ||
      (hoveredGroup !== null && p.breadboardGroup === hoveredGroup),
  );

  return (
    <g
      onPointerDown={(e) => {
        const id = pinIdOf(e);
        if (id) onPinMouseDown(e, id);
      }}
      onClick={(e) => {
        const id = pinIdOf(e);
        if (id) onPinClick(e, id);
      }}
      onPointerOver={(e) => {
        const id = pinIdOf(e);
        onHoverPin((id && pinById.get(id)) || null);
      }}
      onPointerLeave={() => onHoverPin(null)}
    >
      <rect
        x={0}
        y={0}
        width={spec.width}
        height={spec.height}
        rx={8}
        fill="#f8fafc"
        stroke={isSelected ? '#38bdf8' : '#cbd5e1'}
        strokeWidth={isSelected ? 3 : 2}
      />
      <BreadboardArt compId={comp.id} size={size} />
      <g pointerEvents="none">
        {highlighted.map((p) => {
          const pending = p.id === pendingPinId;
          return (
            <circle
              key={p.id}
              cx={p.x}
              cy={p.y}
              r={pending || p.id === hoveredPinId ? 5.2 : HOLE_R}
              fill={pending ? '#facc15' : '#22c55e'}
              stroke={pending ? '#ffffff' : '#86efac'}
              strokeWidth={2}
            />
          );
        })}
      </g>
    </g>
  );
};
