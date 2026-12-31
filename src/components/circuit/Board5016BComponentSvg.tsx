import React from 'react';
import type { SolvedModuleState } from '../../circuit/circuitSolver';
import type { CircuitComponent } from '../../circuit/circuitTypes';
import type { SimBoard5016BState } from '../../simulator/simTypes';

interface Board5016BComponentSvgProps {
  comp: CircuitComponent;
  isSelected: boolean;
  board5016B: SimBoard5016BState;
  solvedModule?: SolvedModuleState;
  simActive: boolean;
  onToggleButton: (e: React.MouseEvent, compId: string) => void;
}

/**
 * Renders SVG illustrations for all 11 onboard modules of the
 * FabLab-NKNU 5016B 智慧數控教具平台.
 */
export const Board5016BComponentSvg: React.FC<Board5016BComponentSvgProps> = ({
  comp,
  isSelected,
  board5016B,
  solvedModule,
  simActive,
  onToggleButton,
}) => {
  const selStroke = isSelected ? '#38bdf8' : undefined;
  const selW = isSelected ? 2.8 : 1.5;
  const powered = solvedModule?.powered ?? false;
  const signalConnected = solvedModule?.signalConnected ?? false;
  const isModuleActive = solvedModule?.active ?? false;
  const pwrLedFill = powered ? '#22c55e' : '#334155';

  switch (comp.type) {
    case 'dc_motor': {
      const speed = solvedModule?.motorSpeed ?? 0;
      const spinning = Math.abs(speed) > 0;
      const dir = speed < 0 ? 'reverse' : 'normal';
      const durSec = spinning ? Math.max(0.28, 1.8 - (Math.abs(speed) / 255) * 1.45) : 0;
      return (
        <g>
          <rect
            x={16}
            y={18}
            width={78}
            height={78}
            rx={8}
            fill="#16a34a"
            stroke={selStroke ?? '#14532d'}
            strokeWidth={selW}
          />
          <rect x={80} y={92} width={28} height={18} rx={3} fill="#0f172a" stroke="#334155" strokeWidth={1} />
          <g
            transform="translate(55, 57)"
            className={spinning ? 'circuit-motor-wheel-spin' : undefined}
            style={
              spinning
                ? {
                    animationDuration: `${durSec.toFixed(2)}s`,
                    animationDirection: dir,
                  }
                : undefined
            }
          >
            <circle cx={0} cy={0} r={42} fill="none" stroke="#4ade80" strokeWidth={6} />
            {[0, 72, 144, 216, 288].map((deg) => (
              <line
                key={deg}
                x1={0}
                y1={0}
                x2={Math.cos((deg * Math.PI) / 180) * 39}
                y2={Math.sin((deg * Math.PI) / 180) * 39}
                stroke="#4ade80"
                strokeWidth={5}
                strokeLinecap="round"
              />
            ))}
            <circle cx={0} cy={0} r={9} fill="#22c55e" stroke="#14532d" strokeWidth={2} />
            <circle cx={0} cy={0} r={3} fill="#e2e8f0" />
          </g>
          <text x={55} y={10} fill="#e2e8f0" fontSize={8} fontWeight={700} textAnchor="middle">
            減速馬達 {spinning ? (speed > 0 ? `正轉 ${speed}` : `反轉 ${-speed}`) : signalConnected ? '停止' : '未接線'}
          </text>
        </g>
      );
    }

    case 'servo_sg90': {
      const angle = solvedModule?.servoAngle ?? 90;
      return (
        <g opacity={powered ? 1 : 0.72}>
          <rect
            x={14}
            y={12}
            width={88}
            height={54}
            rx={6}
            fill="#16a34a"
            stroke={selStroke ?? '#14532d'}
            strokeWidth={selW}
          />
          <rect x={28} y={20} width={60} height={36} rx={4} fill="#2563eb" stroke="#1d4ed8" strokeWidth={1.5} />
          <rect x={44} y={24} width={28} height={28} rx={3} fill="#3b82f6" opacity={0.85} />
          <circle cx={93} cy={20} r={3} fill={pwrLedFill} stroke="#0f172a" strokeWidth={0.6} />
          <g transform={`translate(58, 38) rotate(${angle - 90})`}>
            <circle cx={0} cy={0} r={10} fill="#e2e8f0" stroke="#64748b" strokeWidth={1} />
            <rect x={-4} y={-24} width={8} height={26} rx={4} fill="#f8fafc" stroke="#94a3b8" strokeWidth={1} />
            <circle cx={0} cy={-18} r={1.8} fill="#475569" />
            <circle cx={0} cy={0} r={3} fill="#94a3b8" />
          </g>
          <text x={58} y={8} fill={powered ? '#e2e8f0' : '#fca5a5'} fontSize={8} fontWeight={700} textAnchor="middle">
            伺服 D6 · {powered ? `${angle}°` : '未供電'}
          </text>
        </g>
      );
    }

    case 'ultrasonic_hcsr04': {
      const dist = comp.distanceCm ?? 25;
      return (
        <g opacity={powered ? 1 : 0.72}>
          <rect
            x={4}
            y={6}
            width={108}
            height={58}
            rx={5}
            fill="#1e3a8a"
            stroke={selStroke ?? '#0f172a'}
            strokeWidth={selW}
          />
          <circle cx={34} cy={34} r={20} fill="#cbd5e1" stroke="#475569" strokeWidth={2} />
          <circle cx={34} cy={34} r={13} fill="#334155" stroke="#94a3b8" strokeWidth={1} />
          <circle cx={82} cy={34} r={20} fill="#cbd5e1" stroke="#475569" strokeWidth={2} />
          <circle cx={82} cy={34} r={13} fill="#334155" stroke="#94a3b8" strokeWidth={1} />
          <circle cx={58} cy={14} r={3} fill={pwrLedFill} stroke="#0f172a" strokeWidth={0.6} />
          <rect x={30} y={62} width={56} height={12} rx={2} fill="#0f172a" />
          <text x={58} y={37} fill={powered ? '#38bdf8' : '#94a3b8'} fontSize={9} fontWeight={800} textAnchor="middle" fontFamily="monospace">
            {powered ? `${Math.round(dist)}cm` : 'OFF'}
          </text>
          <text x={58} y={3} fill="#e2e8f0" fontSize={7.5} fontWeight={700} textAnchor="middle">
            超音波 A2,A3
          </text>
        </g>
      );
    }

    case 'buzzer_low': {
      const on = Boolean(solvedModule?.buzzerOn);
      return (
        <g opacity={powered ? 1 : 0.72}>
          <rect
            x={10}
            y={6}
            width={80}
            height={42}
            rx={4}
            fill="#0284c7"
            stroke={selStroke ?? '#0c4a6e'}
            strokeWidth={selW}
          />
          <rect x={4} y={6} width={10} height={42} rx={2} fill="#0f172a" />
          <circle cx={60} cy={27} r={16} fill="#0f172a" stroke="#334155" strokeWidth={1.5} />
          <circle cx={60} cy={27} r={5} fill="#1e293b" stroke="#64748b" strokeWidth={1} />
          <circle cx={22} cy={13} r={2.8} fill={pwrLedFill} stroke="#0f172a" strokeWidth={0.6} />
          {on && (
            <g stroke="#fde047" strokeWidth={2} fill="none">
              <circle cx={60} cy={27} r={20} opacity={0.85} />
              <circle cx={60} cy={27} r={25} opacity={0.5} strokeDasharray="4 3" />
            </g>
          )}
          <text x={32} y={24} fill="#e0f2fe" fontSize={6.5} fontWeight={700} textAnchor="middle">
            低電位
          </text>
          <text x={32} y={34} fill={powered ? '#fde047' : '#fca5a5'} fontSize={6.5} fontWeight={800} textAnchor="middle">
            {powered ? (on ? 'ON' : 'OFF') : '無電'}
          </text>
          <text x={52} y={3} fill="#e2e8f0" fontSize={7.5} fontWeight={700} textAnchor="middle">
            蜂鳴器 D8
          </text>
        </g>
      );
    }

    case 'led_strip8': {
      const canLight = simActive && isModuleActive;
      return (
        <g opacity={powered ? 1 : 0.72} transform="translate(0 4)">
          <rect
            x={10}
            y={4}
            width={162}
            height={28}
            rx={4}
            fill="#15803d"
            stroke={selStroke ?? '#14532d'}
            strokeWidth={selW}
          />
          <rect x={4} y={-3} width={10} height={42} rx={2} fill="#0f172a" />
          <circle cx={16.5} cy={8} r={2.3} fill={pwrLedFill} stroke="#0f172a" strokeWidth={0.5} />
          {Array.from({ length: 8 }).map((_, idx) => {
            const hex = canLight ? board5016B.stripPixels[idx] ?? '#1e293b' : '#334155';
            const isLit = canLight && hex !== '#1e293b' && hex !== '#000000';
            const lx = 26 + idx * 18.5;
            return (
              <g key={idx}>
                {isLit && (
                  <circle
                    cx={lx}
                    cy={18}
                    r={10}
                    fill={hex}
                    opacity={0.45}
                    style={{ filter: 'blur(3px)', pointerEvents: 'none' }}
                  />
                )}
                <rect x={lx - 6.5} y={11.5} width={13} height={13} rx={2} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={0.8} />
                <circle cx={lx} cy={18} r={4.6} fill={hex} />
              </g>
            );
          })}
          <text x={92} y={1} fill="#e2e8f0" fontSize={7.5} fontWeight={700} textAnchor="middle">
            燈條 D4（WS2812 ×8）
          </text>
        </g>
      );
    }

    case 'led_matrix_8x8': {
      const canLight = simActive && isModuleActive;
      return (
        <g opacity={powered ? 1 : 0.72}>
          <rect
            x={10}
            y={4}
            width={118}
            height={94}
            rx={5}
            fill="#166534"
            stroke={selStroke ?? '#052e16'}
            strokeWidth={selW}
          />
          <rect x={4} y={14} width={10} height={74} rx={2} fill="#0f172a" />
          <rect x={16} y={12} width={18} height={78} rx={2} fill="#1e293b" stroke="#0f172a" strokeWidth={1} />
          <circle cx={25} cy={19} r={2.5} fill={pwrLedFill} stroke="#0f172a" strokeWidth={0.5} />
          <text x={25} y={58} fill="#94a3b8" fontSize={6} transform="rotate(-90 25 58)" textAnchor="middle" fontFamily="monospace">
            MAX7219
          </text>
          <rect x={39} y={10} width={82} height={82} rx={3} fill="#0f172a" stroke="#334155" strokeWidth={1} />
          {Array.from({ length: 8 }).map((_, r) => {
            const rowMask = canLight ? board5016B.matrixRows[r] ?? 0 : 0;
            return Array.from({ length: 8 }).map((__, c) => {
              const on = (rowMask & (0x80 >> c)) !== 0;
              return (
                <circle
                  key={`${r}-${c}`}
                  cx={45 + c * 9.8}
                  cy={16 + r * 9.8}
                  r={3.5}
                  fill={on ? '#ef4444' : '#334155'}
                  stroke={on ? '#fca5a5' : 'none'}
                  strokeWidth={on ? 0.6 : 0}
                />
              );
            });
          })}
          <text x={70} y={1} fill="#e2e8f0" fontSize={7.5} fontWeight={700} textAnchor="middle">
            8×8 矩陣 D12,D10,D11
          </text>
        </g>
      );
    }

    case 'oled_ssd1306': {
      const canShow = simActive && isModuleActive;
      const idleBanner = !powered
        ? '未供電'
        : !signalConnected
          ? '未接 A4/A5'
          : 'OLED I2C 0x3C';
      return (
        <g opacity={powered ? 1 : 0.72}>
          <rect
            x={4}
            y={8}
            width={110}
            height={70}
            rx={5}
            fill="#1d4ed8"
            stroke={selStroke ?? '#1e3a8a'}
            strokeWidth={selW}
          />
          <rect x={26} y={4} width={66} height={10} rx={2} fill="#0f172a" />
          <circle cx={14} cy={14} r={2.5} fill={pwrLedFill} stroke="#0f172a" strokeWidth={0.5} />
          <rect x={10} y={20} width={98} height={52} rx={3} fill="#020617" stroke="#334155" strokeWidth={1.2} />
          {board5016B.oledLines.map((line, idx) => (
            <text
              key={idx}
              x={14}
              y={31 + idx * 12}
              fill={!powered && idx === 0 ? '#fca5a5' : idx === 0 ? '#fde047' : '#38bdf8'}
              fontSize={7.6}
              fontFamily="monospace"
              fontWeight={600}
            >
              {(canShow ? line : idx === 0 ? idleBanner : '').slice(0, 17)}
            </text>
          ))}
          <text x={59} y={81} fill="#e2e8f0" fontSize={7} fontWeight={700} textAnchor="middle">
            OLED I2C (A4,A5)
          </text>
        </g>
      );
    }

    case 'hall_sensor': {
      const hv = Math.round(comp.hallValue ?? 512);
      const magnetNear = Math.abs(hv - 512) > 120;
      return (
        <g opacity={powered ? 1 : 0.72}>
          <rect
            x={10}
            y={6}
            width={102}
            height={42}
            rx={4}
            fill="#b91c1c"
            stroke={selStroke ?? '#7f1d1d'}
            strokeWidth={selW}
          />
          <rect x={4} y={-1} width={10} height={56} rx={2} fill="#0f172a" />
          <circle cx={21} cy={13} r={2.6} fill={pwrLedFill} stroke="#0f172a" strokeWidth={0.5} />
          <rect x={36} y={12} width={22} height={18} rx={2} fill="#2563eb" stroke="#1e3a8a" strokeWidth={1} />
          <circle cx={47} cy={21} r={3.5} fill="#eab308" />
          <circle cx={96} cy={27} r={5} fill={powered && magnetNear ? '#22c55e' : '#334155'} stroke="#cbd5e1" strokeWidth={0.8} />
          <text x={66} y={40} fill={powered ? '#fef2f2' : '#fca5a5'} fontSize={8.5} fontWeight={800} fontFamily="monospace" textAnchor="middle">
            {powered ? hv : 'OFF'}
          </text>
          <text x={62} y={3} fill="#e2e8f0" fontSize={7.5} fontWeight={700} textAnchor="middle">
            霍爾感測器 A6
          </text>
        </g>
      );
    }

    case 'light_bh1750': {
      const lux = Math.round(comp.lux ?? 350);
      const sunGlow = powered ? Math.min(1, lux / 1200) : 0;
      return (
        <g opacity={powered ? 1 : 0.72}>
          <rect
            x={10}
            y={6}
            width={102}
            height={44}
            rx={4}
            fill="#0369a1"
            stroke={selStroke ?? '#0c4a6e'}
            strokeWidth={selW}
          />
          <rect x={4} y={0} width={10} height={56} rx={2} fill="#0f172a" />
          <circle cx={21} cy={13} r={2.6} fill={pwrLedFill} stroke="#0f172a" strokeWidth={0.5} />
          <rect x={28} y={16} width={18} height={24} rx={2} fill="#1e293b" stroke="#64748b" strokeWidth={1} />
          <circle cx={82} cy={24} r={10} fill={`rgba(250, 204, 21, ${powered ? 0.2 + sunGlow * 0.75 : 0.08})`} stroke="#fde047" strokeWidth={1.2} />
          <text x={72} y={44} fill={powered ? '#f0f9ff' : '#fca5a5'} fontSize={8.5} fontWeight={800} fontFamily="monospace" textAnchor="middle">
            {powered ? `${lux} lx` : 'OFF'}
          </text>
          <text x={62} y={3} fill="#e2e8f0" fontSize={7.5} fontWeight={700} textAnchor="middle">
            光照度 I2C (A4,A5)
          </text>
        </g>
      );
    }

    case 'dht11': {
      const temp = comp.temperature ?? 25;
      const humi = comp.humidity ?? 60;
      return (
        <g opacity={powered ? 1 : 0.72}>
          <rect
            x={10}
            y={6}
            width={98}
            height={44}
            rx={4}
            fill="#1e40af"
            stroke={selStroke ?? '#1e3a8a'}
            strokeWidth={selW}
          />
          <rect x={4} y={10} width={10} height={36} rx={2} fill="#0f172a" />
          <rect x={48} y={10} width={54} height={36} rx={3} fill="#38bdf8" stroke="#0284c7" strokeWidth={1.2} />
          {[0, 1, 2, 3].map((r) =>
            [0, 1, 2, 3, 4].map((c) => (
              <rect
                key={`${r}-${c}`}
                x={54 + c * 9}
                y={15 + r * 7.5}
                width={5}
                height={4}
                rx={0.6}
                fill="#0c4a6e"
              />
            )),
          )}
          <circle cx={26} cy={20} r={3.5} fill={pwrLedFill} stroke="#0f172a" strokeWidth={0.6} />
          <text x={30} y={38} fill={powered ? '#e0f2fe' : '#fca5a5'} fontSize={7} fontWeight={800} fontFamily="monospace" textAnchor="middle">
            {powered ? `${Math.round(temp)}°/${Math.round(humi)}%` : 'OFF'}
          </text>
          <text x={58} y={3} fill="#e2e8f0" fontSize={7.5} fontWeight={700} textAnchor="middle">
            溫濕度 D5~
          </text>
        </g>
      );
    }

    case 'joystick': {
      const jx = comp.joyX ?? 512;
      const jy = comp.joyY ?? 512;
      const pressed = Boolean(comp.pressed);
      const offX = ((jx - 512) / 512) * 14;
      const offY = ((jy - 512) / 512) * 14;
      return (
        <g opacity={powered ? 1 : 0.72}>
          <rect
            x={10}
            y={8}
            width={92}
            height={68}
            rx={5}
            fill="#1e293b"
            stroke={selStroke ?? '#0f172a'}
            strokeWidth={selW}
          />
          <rect x={4} y={10} width={10} height={64} rx={2} fill="#0f172a" />
          <circle cx={21} cy={16} r={2.6} fill={pwrLedFill} stroke="#0f172a" strokeWidth={0.5} />
          <circle cx={60} cy={42} r={24} fill="#0f172a" stroke="#475569" strokeWidth={1.5} />
          <line x1={38} y1={42} x2={82} y2={42} stroke="#334155" strokeDasharray="2 2" />
          <line x1={60} y1={20} x2={60} y2={64} stroke="#334155" strokeDasharray="2 2" />
          <circle
            cx={60 + offX}
            cy={42 + offY}
            r={pressed ? 14 : 16}
            fill={pressed ? '#0ea5e9' : '#334155'}
            stroke={pressed ? '#e0f2fe' : '#94a3b8'}
            strokeWidth={2}
            style={{ cursor: 'pointer' }}
            data-joystick-cap={comp.id}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => onToggleButton(e, comp.id)}
          />
          <text x={58} y={5} fill="#e2e8f0" fontSize={7.5} fontWeight={700} textAnchor="middle">
            搖桿 D7,A0,A1 {pressed ? '(按下)' : ''}
          </text>
        </g>
      );
    }

    default:
      return null;
  }
};
