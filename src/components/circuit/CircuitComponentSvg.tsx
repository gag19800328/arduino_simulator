import React from 'react';
import type { CircuitSolveResult, NetSignalInfo } from '../../circuit/circuitSolver';
import {
  LED_COLOR_MAP,
  getComponentSpec,
  getScopeChannelCount,
  scopeChannelPinId,
  formatResistance,
  getPotPosition,
  getPotTotalResistance,
  getPotWiperResistance,
  getResistorBandColors,
  POT_ROTATION_DEG,
  type CircuitComponent,
  type WireEndpoint,
} from '../../circuit/circuitTypes';
import type { SimBoard5016BState } from '../../simulator/simTypes';
import { Board5016BComponentSvg } from './Board5016BComponentSvg';
import { dsoChannelColor } from './oscilloscopeRenderer';

export interface HoveredPinInfo {
  componentId: string;
  pinId: string;
  label: string;
  breadboardGroup?: string;
}

interface CircuitComponentSvgProps {
  comp: CircuitComponent;
  isSelected: boolean;
  solved: CircuitSolveResult;
  board5016B: SimBoard5016BState;
  simActive: boolean;
  pendingWireFrom: WireEndpoint | null;
  hoveredPin: HoveredPinInfo | null;
  onSelectAndStartDrag: (e: React.MouseEvent, comp: CircuitComponent) => void;
  onPinClick: (e: React.MouseEvent, componentId: string, pinId: string) => void;
  onHoverPin: (info: HoveredPinInfo | null) => void;
  onToggleButton: (e: React.MouseEvent, compId: string) => void;
  onButtonPressStart: (e: React.MouseEvent, compId: string) => void;
  onButtonPressEnd: () => void;
  onOpenScope?: (compId: string) => void;
}

export const CircuitComponentSvg: React.FC<CircuitComponentSvgProps> = ({
  comp,
  isSelected,
  solved,
  board5016B,
  simActive,
  pendingWireFrom,
  hoveredPin,
  onSelectAndStartDrag,
  onPinClick,
  onHoverPin,
  onToggleButton,
  onButtonPressStart,
  onButtonPressEnd,
  onOpenScope,
}) => {
  const spec = getComponentSpec(comp);
  if (!spec) return null;

  const pinNodes = spec.pins.map((pin) => {
    const isPending =
      pendingWireFrom?.componentId === comp.id && pendingWireFrom.pinId === pin.id;
    const isSameBbGroup =
      Boolean(pin.breadboardGroup) &&
      hoveredPin?.componentId === comp.id &&
      hoveredPin.breadboardGroup === pin.breadboardGroup;
    const isHovered = hoveredPin?.componentId === comp.id && hoveredPin.pinId === pin.id;

    const r =
      comp.type === 'breadboard'
        ? isPending || isHovered
          ? 5.2
          : 3.6
        : isPending || isHovered
          ? 6
          : 4.5;

    const fill = isPending
      ? '#facc15'
      : isSameBbGroup
        ? '#22c55e'
        : comp.type === 'breadboard'
          ? '#0f172a'
          : '#f8fafc';

    const stroke = isPending
      ? '#ffffff'
      : isSameBbGroup
        ? '#86efac'
        : isHovered
          ? '#38bdf8'
          : comp.type === 'breadboard'
            ? '#64748b'
            : '#0f172a';

    return (
      <circle
        key={pin.id}
        cx={pin.x}
        cy={pin.y}
        r={r}
        fill={fill}
        stroke={stroke}
        strokeWidth={isPending || isHovered || isSameBbGroup ? 2 : 1.2}
        className="circuit-pin-dot"
        data-comp-id={comp.id}
        data-pin-id={pin.id}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => onPinClick(e, comp.id, pin.id)}
        onMouseEnter={() =>
          onHoverPin({
            componentId: comp.id,
            pinId: pin.id,
            label: `${spec.name} · ${pin.label}`,
            breadboardGroup: pin.breadboardGroup,
          })
        }
        onMouseLeave={() => onHoverPin(null)}
      />
    );
  });

  let body: React.ReactNode = null;

  if (comp.type === 'arduino_uno') {
    const lAlpha = solved.boardLedBrightness;
    body = (
      <g>
        <rect
          x={10}
          y={4}
          width={286}
          height={202}
          rx={8}
          fill="#007c82"
          stroke={isSelected ? '#38bdf8' : '#004e52'}
          strokeWidth={isSelected ? 3 : 2}
        />
        <rect x={0} y={32} width={38} height={46} rx={3} fill="#cbd5e1" stroke="#475569" strokeWidth={1.5} />
        <rect x={8} y={38} width={22} height={34} fill="#94a3b8" />
        <rect x={0} y={136} width={44} height={42} rx={3} fill="#1e293b" stroke="#0f172a" strokeWidth={1.5} />
        <rect x={28} y={8} width={22} height={18} rx={3} fill="#e2e8f0" stroke="#64748b" />
        <circle cx={39} cy={17} r={6} fill="#ef4444" />
        <text x={122} y={76} fill="#f8fafc" fontSize={18} fontWeight={800} fontFamily="sans-serif">
          ARDUINO
        </text>
        <text x={156} y={96} fill="#bae6fd" fontSize={14} fontWeight={700} fontFamily="sans-serif">
          UNO
        </text>
        <rect x={118} y={128} width={144} height={34} rx={3} fill="#1e293b" stroke="#0f172a" strokeWidth={1.5} />
        <circle cx={126} cy={145} r={3} fill="#475569" />
        <text x={148} y={149} fill="#94a3b8" fontSize={10} fontFamily="monospace">
          ATmega328P
        </text>
        <rect x={70} y={6} width={104} height={16} rx={2} fill="#0f172a" />
        <rect x={178} y={6} width={118} height={16} rx={2} fill="#0f172a" />
        <rect x={110} y={188} width={58} height={16} rx={2} fill="#0f172a" />
        <rect x={196} y={188} width={86} height={16} rx={2} fill="#0f172a" />
        {spec.pins
          .filter((p) => p.y < 100)
          .map((p) => (
            <text
              key={`lbl-${p.id}`}
              x={p.x}
              y={33}
              fill="#f1f5f9"
              fontSize={7}
              fontWeight={700}
              textAnchor="middle"
              fontFamily="monospace"
            >
              {p.arduinoPin === 'GND' ? 'G' : p.arduinoPin}
            </text>
          ))}
        {spec.pins
          .filter((p) => p.y > 100)
          .map((p) => (
            <text
              key={`lbl-${p.id}`}
              x={p.x}
              y={182}
              fill="#f1f5f9"
              fontSize={7}
              fontWeight={700}
              textAnchor="middle"
              fontFamily="monospace"
            >
              {p.arduinoPin === 'GND' ? 'G' : p.arduinoPin === '3V3' ? '3V' : p.arduinoPin}
            </text>
          ))}
        <circle cx={268} cy={104} r={4.5} fill="#22c55e" />
        <text x={268} y={118} fill="#e2e8f0" fontSize={7} textAnchor="middle">
          ON
        </text>
        {lAlpha > 0.02 && (
          <circle cx={78} cy={92} r={14} fill={`rgba(250, 204, 21, ${0.75 * lAlpha})`} />
        )}
        <circle
          cx={78}
          cy={92}
          r={5}
          fill={lAlpha > 0.02 ? '#fde047' : '#713f12'}
          stroke="#fef9c3"
          strokeWidth={0.8}
        />
        <text x={92} y={95} fill="#f8fafc" fontSize={8} fontWeight={700}>
          L
        </text>
      </g>
    );
  } else if (comp.type === 'arduino_nano') {
    const lAlpha = solved.boardLedBrightness;
    body = (
      <g>
        <rect
          x={10}
          y={4}
          width={228}
          height={88}
          rx={6}
          fill="#007c82"
          stroke={isSelected ? '#38bdf8' : '#004e52'}
          strokeWidth={isSelected ? 3 : 2}
        />
        <rect x={0} y={30} width={28} height={36} rx={3} fill="#cbd5e1" stroke="#475569" strokeWidth={1.5} />
        <rect x={30} y={6} width={198} height={12} rx={2} fill="#0f172a" />
        <rect x={30} y={78} width={170} height={12} rx={2} fill="#0f172a" />
        <rect
          x={100}
          y={34}
          width={28}
          height={28}
          rx={2}
          transform="rotate(45 114 48)"
          fill="#1e293b"
          stroke="#0f172a"
        />
        <circle cx={158} cy={48} r={8} fill="#e2e8f0" stroke="#475569" />
        <circle cx={158} cy={48} r={4.5} fill="#94a3b8" />
        <text x={182} y={45} fill="#f8fafc" fontSize={9} fontWeight={800}>
          NANO
        </text>
        <circle cx={196} cy={58} r={3.8} fill="#22c55e" />
        {lAlpha > 0.02 && (
          <circle cx={68} cy={48} r={11} fill={`rgba(250, 204, 21, ${0.75 * lAlpha})`} />
        )}
        <circle cx={68} cy={48} r={4} fill={lAlpha > 0.02 ? '#fde047' : '#713f12'} />
        <text x={78} y={51} fill="#f8fafc" fontSize={7} fontWeight={700}>
          L
        </text>
        {spec.pins
          .filter((p) => p.y < 48)
          .map((p) => (
            <text
              key={`lbl-${p.id}`}
              x={p.x}
              y={26}
              fill="#f1f5f9"
              fontSize={6.5}
              fontWeight={700}
              textAnchor="middle"
              fontFamily="monospace"
            >
              {p.arduinoPin === 'GND' ? 'G' : p.arduinoPin}
            </text>
          ))}
        {spec.pins
          .filter((p) => p.y > 48)
          .map((p) => (
            <text
              key={`lbl-${p.id}`}
              x={p.x}
              y={73}
              fill="#f1f5f9"
              fontSize={6.5}
              fontWeight={700}
              textAnchor="middle"
              fontFamily="monospace"
            >
              {p.arduinoPin === 'GND' ? 'G' : p.arduinoPin === '3V3' ? '3V' : p.arduinoPin}
            </text>
          ))}
      </g>
    );
  } else if (comp.type === 'breadboard') {
    body = (
      <g>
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
        <line x1={22} y1={10} x2={298} y2={10} stroke="#ef4444" strokeWidth={2} />
        <line x1={22} y1={34} x2={298} y2={34} stroke="#3b82f6" strokeWidth={2} />
        <line x1={22} y1={152} x2={298} y2={152} stroke="#ef4444" strokeWidth={2} />
        <line x1={22} y1={176} x2={298} y2={176} stroke="#3b82f6" strokeWidth={2} />
        <text x={11} y={20} fill="#ef4444" fontSize={12} fontWeight={800}>+</text>
        <text x={12} y={32} fill="#3b82f6" fontSize={12} fontWeight={800}>-</text>
        <text x={11} y={162} fill="#ef4444" fontSize={12} fontWeight={800}>+</text>
        <text x={12} y={174} fill="#3b82f6" fontSize={12} fontWeight={800}>-</text>
        <rect x={14} y={91} width={292} height={7} rx={2} fill="#e2e8f0" />
        {Array.from({ length: 15 }).map((_, c) => (
          <text
            key={`c-${c}`}
            x={34 + c * 18}
            y={149}
            fill="#64748b"
            fontSize={7}
            textAnchor="middle"
            fontFamily="monospace"
          >
            {c + 1}
          </text>
        ))}
      </g>
    );
  } else if (comp.type === 'resistor') {
    const ohms = comp.resistance ?? 220;
    const [b1, b2, b3, b4] = getResistorBandColors(ohms);
    body = (
      <g>
        <line x1={4} y1={14} x2={74} y2={14} stroke="#94a3b8" strokeWidth={3.5} />
        <rect
          x={16}
          y={5}
          width={46}
          height={18}
          rx={6}
          fill="#e7cba0"
          stroke={isSelected ? '#38bdf8' : '#a16207'}
          strokeWidth={isSelected ? 2.5 : 1.2}
        />
        <rect x={24} y={5.5} width={4.5} height={17} fill={b1} />
        <rect x={32} y={5.5} width={4.5} height={17} fill={b2} />
        <rect x={40} y={5.5} width={4.5} height={17} fill={b3} />
        <rect x={51} y={5.5} width={4.5} height={17} fill={b4} />
        <text
          x={39}
          y={-3}
          fill="#e2e8f0"
          fontSize={9}
          fontWeight={700}
          textAnchor="middle"
          fontFamily="monospace"
        >
          {formatResistance(ohms)}
        </text>
      </g>
    );
  } else if (comp.type === 'potentiometer') {
    const pos = getPotPosition(comp);
    const kx = 30;
    const ky = 25;
    const startDeg = -POT_ROTATION_DEG / 2;
    const angle = startDeg + POT_ROTATION_DEG * pos;
    const polar = (deg: number, r: number) => {
      const rad = (deg * Math.PI) / 180;
      return { x: kx + r * Math.sin(rad), y: ky - r * Math.cos(rad) };
    };
    const arcPath = (fromDeg: number, toDeg: number, r: number) => {
      const a = polar(fromDeg, r);
      const b = polar(toDeg, r);
      const large = toDeg - fromDeg > 180 ? 1 : 0;
      return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
    };
    // Keep the value badge upright and readable whatever the rotation/flip of the part.
    const rot = comp.rotation ?? 0;
    const fx = comp.flipX ? -1 : 1;
    const fy = comp.flipY ? -1 : 1;
    const badgeY = -16;
    const upright = `translate(${kx} ${badgeY}) scale(${fx} ${fy}) rotate(${-rot}) translate(${-kx} ${-badgeY})`;
    body = (
      <g>
        <title>
          {`可變電阻 ${formatResistance(getPotTotalResistance(comp))}：1–2 腳 ${formatResistance(
            getPotWiperResistance(comp),
          )}（選取後游標停在元件上滾動滑鼠滾輪轉動，向上為順時針）`}
        </title>
        {[12, 30, 48].map((x) => (
          <line key={x} x1={x} y1={46} x2={x} y2={60} stroke="#cbd5e1" strokeWidth={3} />
        ))}
        <rect
          x={4}
          y={2}
          width={52}
          height={46}
          rx={5}
          fill="#1d4ed8"
          stroke={isSelected ? '#38bdf8' : '#1e3a8a'}
          strokeWidth={isSelected ? 2.5 : 1.4}
        />
        <path d={arcPath(startDeg, -startDeg, 18)} fill="none" stroke="#1e3a8a" strokeWidth={3} strokeLinecap="round" />
        {pos > 0.001 && (
          <path d={arcPath(startDeg, angle, 18)} fill="none" stroke="#fbbf24" strokeWidth={3} strokeLinecap="round" />
        )}
        <circle cx={kx} cy={ky} r={13} fill="#e5e7eb" stroke="#94a3b8" strokeWidth={1.2} />
        <g transform={`rotate(${angle} ${kx} ${ky})`}>
          <rect x={kx - 1.6} y={ky - 11} width={3.2} height={22} rx={1.2} fill="#64748b" />
          <circle cx={kx} cy={ky - 9} r={2} fill="#dc2626" />
        </g>
        {['1', '2', '3'].map((n, i) => (
          <text
            key={n}
            x={12 + i * 18}
            y={46}
            fill="#dbeafe"
            fontSize={7}
            fontWeight={700}
            textAnchor="middle"
            fontFamily="monospace"
          >
            {n}
          </text>
        ))}
        {isSelected && (
          <g transform={upright} pointerEvents="none">
            <rect x={kx - 34} y={badgeY - 11} width={68} height={16} rx={4} fill="#0f172a" stroke="#fbbf24" strokeWidth={1.2} />
            <text
              x={kx}
              y={badgeY + 1}
              fill="#fbbf24"
              fontSize={10}
              fontWeight={800}
              textAnchor="middle"
              fontFamily="monospace"
            >
              {formatResistance(getPotWiperResistance(comp))}
            </text>
          </g>
        )}
      </g>
    );
  } else if (comp.type === 'led') {
    const colorCfg = LED_COLOR_MAP[comp.ledColor ?? 'red'] ?? LED_COLOR_MAP.red;
    const ledState = solved.leds[comp.id];
    const lit = !!ledState?.lit;
    const brightness = ledState?.brightness ?? 0;

    body = (
      <g>
        <line x1={13} y1={34} x2={13} y2={50} stroke="#cbd5e1" strokeWidth={3} />
        <path d="M 27 34 L 27 42 L 27 64" stroke="#cbd5e1" strokeWidth={3} fill="none" />
        {lit && (
          <circle
            cx={20}
            cy={18}
            r={16 + brightness * 14}
            fill={colorCfg.glow}
            opacity={0.28 + brightness * 0.6}
            style={{ filter: 'blur(6px)', pointerEvents: 'none' }}
          />
        )}
        <path
          d="M 8 32 L 8 18 A 12 12 0 0 1 32 18 L 32 32 Z"
          fill={lit ? colorCfg.on : colorCfg.off}
          stroke={isSelected ? '#38bdf8' : '#e2e8f0'}
          strokeWidth={isSelected ? 2.5 : 1.2}
        />
        <rect
          x={6}
          y={31}
          width={28}
          height={5}
          rx={1.5}
          fill={lit ? colorCfg.on : colorCfg.off}
          stroke="#cbd5e1"
          strokeWidth={0.8}
        />
        <ellipse cx={16} cy={14} rx={3} ry={5} fill="rgba(255,255,255,0.45)" />
        <text x={8} y={47} fill="#94a3b8" fontSize={8} fontWeight={800}>-</text>
        <text x={31} y={56} fill="#fca5a5" fontSize={9} fontWeight={900}>+</text>
        {ledState?.overcurrent && (
          <g transform="translate(24, -2)">
            <circle cx={8} cy={8} r={8} fill="#f59e0b" stroke="#0f172a" strokeWidth={1.2} />
            <text x={8} y={12} fill="#0f172a" fontSize={11} fontWeight={900} textAnchor="middle">
              !
            </text>
          </g>
        )}
      </g>
    );
  } else if (comp.type === 'button') {
    const pressed = !!comp.pressed;
    body = (
      <g>
        <rect x={2} y={9} width={10} height={6} fill="#cbd5e1" />
        <rect x={40} y={9} width={10} height={6} fill="#cbd5e1" />
        <rect x={2} y={37} width={10} height={6} fill="#cbd5e1" />
        <rect x={40} y={37} width={10} height={6} fill="#cbd5e1" />
        <rect
          x={8}
          y={6}
          width={36}
          height={40}
          rx={4}
          fill="#cbd5e1"
          stroke={isSelected ? '#38bdf8' : '#334155'}
          strokeWidth={isSelected ? 2.5 : 1.5}
        />
        <rect x={12} y={10} width={28} height={32} rx={3} fill="#334155" />
        <circle
          cx={26}
          cy={26}
          r={pressed ? 10 : 11}
          fill={pressed ? '#38bdf8' : '#1e293b'}
          stroke={pressed ? '#e0f2fe' : '#64748b'}
          strokeWidth={2}
          style={{ cursor: 'pointer' }}
          data-button-cap={comp.id}
          onMouseDown={(e) => onButtonPressStart(e, comp.id)}
          onMouseUp={(e) => {
            e.stopPropagation();
            onButtonPressEnd();
          }}
          onClick={(e) => e.stopPropagation()}
        />
        <text
          x={26}
          y={-3}
          fill={pressed ? '#38bdf8' : '#94a3b8'}
          fontSize={9}
          fontWeight={700}
          textAnchor="middle"
        >
          {pressed ? '已按下' : '按住按鈕'}
        </text>
      </g>
    );
  } else if (comp.type === 'oscilloscope') {
    const channelCount = getScopeChannelCount(comp);
    const W = spec.width;
    const screenX = 12;
    const screenY = 13;
    const screenW = W - 62;
    const screenH = 52;
    const traceX0 = screenX + 2;
    const traceX1 = screenX + screenW - 2;
    const laneH = screenH / channelCount;
    const amp = Math.min(10, laneH * 0.4);
    const knobX = screenX + screenW + 14;

    const buildMiniTrace = (sig: NetSignalInfo | null, baseY: number): string => {
      if (!sig) return `M ${traceX0} ${baseY} L ${traceX1} ${baseY}`;
      if (sig.kind === 'dc') {
        const norm = Math.max(-1, Math.min(1, sig.dcVoltage / 5));
        const y = baseY - norm * amp;
        return `M ${traceX0} ${y.toFixed(1)} L ${traceX1} ${y.toFixed(1)}`;
      }
      const lo = baseY - Math.max(-1, Math.min(1, sig.lowVoltage / 5)) * amp;
      const hi = baseY - Math.max(-1, Math.min(1, sig.highVoltage / 5)) * amp;
      const duty = Math.max(0.12, Math.min(0.88, sig.dutyCycle));
      const period = (traceX1 - traceX0) / 3;
      const hiW = period * duty;
      const parts: string[] = [];
      for (let i = 0; i < 3; i++) {
        const sx = traceX0 + i * period;
        const midX = sx + hiW;
        const ex = sx + period;
        if (i === 0) parts.push(`M ${sx.toFixed(1)} ${lo.toFixed(1)}`);
        parts.push(
          `L ${sx.toFixed(1)} ${hi.toFixed(1)}`,
          `L ${midX.toFixed(1)} ${hi.toFixed(1)}`,
          `L ${midX.toFixed(1)} ${lo.toFixed(1)}`,
          `L ${Math.min(traceX1, ex).toFixed(1)} ${lo.toFixed(1)}`,
        );
      }
      return parts.join(' ');
    };

    const traces = Array.from({ length: channelCount }, (_, i) => {
      const sig = solved.netSignals?.[`${comp.id}:${scopeChannelPinId(i)}`] ?? null;
      const isActive = Boolean(sig && (sig.kind !== 'dc' || Math.abs(sig.dcVoltage) > 0.05));
      return (
        <path
          key={`trace-${i}`}
          d={buildMiniTrace(sig, screenY + laneH * (i + 0.5))}
          fill="none"
          stroke={dsoChannelColor(i)}
          strokeWidth={channelCount > 4 ? 1.1 : 1.4}
          opacity={isActive ? 0.95 : 0.42}
        />
      );
    });

    body = (
      <g
        onDoubleClick={(e) => {
          e.stopPropagation();
          onOpenScope?.(comp.id);
        }}
        style={{ cursor: 'pointer' }}
      >
        <title>雙擊開啟數位示波器面板</title>
        {/* Chassis */}
        <rect
          x={2}
          y={2}
          width={W - 4}
          height={94}
          rx={8}
          fill="#1e293b"
          stroke={isSelected ? '#38bdf8' : '#475569'}
          strokeWidth={isSelected ? 2.5 : 1.8}
        />
        {/* Recessed front bezel */}
        <rect x={8} y={8} width={W - 16} height={68} rx={5} fill="#0f172a" stroke="#334155" strokeWidth={1} />
        {/* LCD CRT screen */}
        <rect x={screenX} y={screenY} width={screenW} height={screenH} rx={3} fill="#06101c" stroke="#1e3a5f" strokeWidth={1} />
        {/* Mini graticule */}
        {[1, 2, 3, 4].map((k) => {
          const gx = screenX + (screenW * k) / 5;
          return (
            <line key={`sgx-${k}`} x1={gx} y1={screenY} x2={gx} y2={screenY + screenH} stroke="rgba(56,189,248,0.16)" strokeWidth={0.7} />
          );
        })}
        {[1, 2, 3].map((k) => {
          const gy = screenY + (screenH * k) / 4;
          return (
            <line key={`sgy-${k}`} x1={screenX} y1={gy} x2={screenX + screenW} y2={gy} stroke="rgba(56,189,248,0.16)" strokeWidth={0.7} />
          );
        })}
        {/* Live mini waveform traces, one lane per channel */}
        {traces}
        {/* Right-side decorative knobs & buttons */}
        <circle cx={knobX} cy={22} r={5.5} fill="#334155" stroke="#64748b" strokeWidth={1} />
        <line x1={knobX} y1={22} x2={knobX + 3} y2={18.5} stroke={dsoChannelColor(0)} strokeWidth={1.2} />
        <circle cx={knobX + 17} cy={22} r={5.5} fill="#334155" stroke="#64748b" strokeWidth={1} />
        <line x1={knobX + 17} y1={22} x2={knobX + 14} y2={18.5} stroke={dsoChannelColor(1)} strokeWidth={1.2} />
        <circle cx={knobX + 8} cy={41} r={8} fill="#334155" stroke="#94a3b8" strokeWidth={1} />
        <line x1={knobX + 8} y1={41} x2={knobX + 8} y2={35} stroke="#f8fafc" strokeWidth={1.4} />
        <rect x={knobX - 7} y={55} width={13} height={7} rx={1.5} fill="#10b981" />
        <rect x={knobX + 10} y={55} width={13} height={7} rx={1.5} fill="#475569" />
        {/* Model & status LED */}
        <circle cx={18} cy={71} r={2.2} fill={simActive ? '#22c55e' : '#64748b'} />
        <text x={24} y={73.5} fill="#cbd5e1" fontSize={7.2} fontWeight={800} fontFamily="monospace">
          DSO-{channelCount}CH
        </text>
        <text x={W - 12} y={73.5} fill="#64748b" fontSize={6.2} textAnchor="end">
          雙擊開啟示波器
        </text>
        {/* BNC terminal labels & rings aligned to the probe pins */}
        {spec.pins.map((pin, i) => {
          const isGnd = pin.id === 'GND';
          const color = isGnd ? '#94a3b8' : dsoChannelColor(i);
          return (
            <g key={`bnc-${pin.id}`}>
              <circle cx={pin.x} cy={pin.y} r={7} fill="#0f172a" stroke={color} strokeWidth={1.6} />
              <text
                x={pin.x}
                y={85}
                fill={isGnd ? '#cbd5e1' : color}
                fontSize={7.5}
                fontWeight={800}
                textAnchor="middle"
                fontFamily="monospace"
              >
                {pin.id}
              </text>
            </g>
          );
        })}
      </g>
    );
  } else {
    body = (
      <Board5016BComponentSvg
        comp={comp}
        isSelected={isSelected}
        board5016B={board5016B}
        solvedModule={solved.modules[comp.id]}
        simActive={simActive}
        onToggleButton={onToggleButton}
      />
    );
  }

  const rot = comp.rotation ?? 0;
  const cx = spec.width / 2;
  const cy = spec.height / 2;
  const sx = comp.flipX ? -1 : 1;
  const sy = comp.flipY ? -1 : 1;
  const flipTransform =
    sx !== 1 || sy !== 1 ? ` translate(${cx}, ${cy}) scale(${sx}, ${sy}) translate(${-cx}, ${-cy})` : '';

  return (
    <g
      transform={`translate(${comp.x}, ${comp.y}) rotate(${rot} ${cx} ${cy})${flipTransform}`}
      className="circuit-component-group"
      data-comp-id={comp.id}
      onMouseDown={(e) => onSelectAndStartDrag(e, comp)}
      onClick={(e) => e.stopPropagation()}
    >
      {body}
      {pinNodes}
    </g>
  );
};
