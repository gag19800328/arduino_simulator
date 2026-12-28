import React from 'react';
import { Pause, Play, RotateCw, Square, StepForward, Trash2 } from 'lucide-react';
import { CIRCUIT_PRESETS } from '../../circuit/circuitPresets';
import {
  LED_COLOR_MAP,
  RESISTOR_PRESETS,
  WIRE_COLOR_PRESETS,
  formatResistance,
  type CircuitComponent,
  type CircuitWire,
  type LedColorName,
} from '../../circuit/circuitTypes';

interface CircuitToolbarProps {
  activeWireColor: string;
  selectedComp: CircuitComponent | null;
  selectedWire: CircuitWire | null;
  simRunning: boolean;
  simIdle: boolean;
  onLoadPreset: (presetId: string) => void;
  onApplyWireColor: (hex: string) => void;
  onRunSim: () => void;
  onPauseSim: () => void;
  onStepSim: () => void;
  onStopSim: () => void;
  onChangeResistance: (compId: string, ohms: number) => void;
  onChangeLedColor: (compId: string, color: LedColorName) => void;
  onRotateSelected: () => void;
  onResetWireRoute?: () => void;
  onDeleteSelected: () => void;
}

export const CircuitToolbar: React.FC<CircuitToolbarProps> = ({
  activeWireColor,
  selectedComp,
  selectedWire,
  simRunning,
  simIdle,
  onLoadPreset,
  onApplyWireColor,
  onRunSim,
  onPauseSim,
  onStepSim,
  onStopSim,
  onChangeResistance,
  onChangeLedColor,
  onRotateSelected,
  onResetWireRoute,
  onDeleteSelected,
}) => {
  return (
    <div className="circuit-toolbar">
      <select
        className="circuit-select"
        defaultValue=""
        aria-label="載入電路範本"
        onChange={(e) => {
          if (e.target.value) {
            onLoadPreset(e.target.value);
            e.target.value = '';
          }
        }}
      >
        <option value="" disabled>
          電路範本…
        </option>
        {CIRCUIT_PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>

      <div className="circuit-divider" />

      <div className="wire-color-group" role="group" aria-label="接線顏色">
        <span className="circuit-mini-label">線色</span>
        {WIRE_COLOR_PRESETS.map((c) => {
          const isActive =
            (selectedWire?.color ?? activeWireColor).toLowerCase() === c.hex.toLowerCase();
          return (
            <button
              key={c.hex}
              type="button"
              className={`wire-color-swatch ${isActive ? 'active' : ''}`}
              style={{ background: c.hex }}
              title={`接線顏色：${c.name}${selectedWire ? '（套用至選取接線）' : ''}`}
              aria-label={`選擇${c.name}色接線`}
              onClick={() => onApplyWireColor(c.hex)}
            />
          );
        })}
        <input
          type="color"
          className="waveform-color-input"
          value={selectedWire?.color ?? activeWireColor}
          onChange={(e) => onApplyWireColor(e.target.value)}
          title="自訂接線顏色"
          aria-label="自訂接線顏色"
        />
      </div>

      <div className="circuit-divider" />

      <div className="circuit-sim-group">
        {simRunning ? (
          <button
            type="button"
            className="sim-c-btn pause"
            onClick={onPauseSim}
            title="暫停模擬"
          >
            <Pause size={12} />
            暫停
          </button>
        ) : (
          <button
            type="button"
            className="sim-c-btn run"
            onClick={onRunSim}
            title="執行模擬（同步驅動電路與積木／程式碼）"
          >
            <Play size={12} />
            執行
          </button>
        )}
        <button
          type="button"
          className="sim-c-btn step"
          onClick={onStepSim}
          title="單步執行（同步觀察 LED、按鈕與高亮）"
        >
          <StepForward size={12} />
          單步
        </button>
        <button
          type="button"
          className="sim-c-btn stop"
          onClick={onStopSim}
          disabled={simIdle}
          title="停止模擬"
        >
          <Square size={10} />
          停止
        </button>
      </div>

      {(selectedComp || selectedWire) && (
        <>
          <div className="circuit-divider" />
          <div className="circuit-props-group">
            {selectedComp?.type === 'resistor' && (
              <select
                className="circuit-select small"
                value={selectedComp.resistance ?? 220}
                aria-label="電阻值"
                onChange={(e) => onChangeResistance(selectedComp.id, Number(e.target.value))}
              >
                {RESISTOR_PRESETS.map((r) => (
                  <option key={r} value={r}>
                    {formatResistance(r)}
                  </option>
                ))}
              </select>
            )}

            {selectedComp?.type === 'led' && (
              <select
                className="circuit-select small"
                value={selectedComp.ledColor ?? 'red'}
                aria-label="LED 顏色"
                onChange={(e) => onChangeLedColor(selectedComp.id, e.target.value as LedColorName)}
              >
                {Object.entries(LED_COLOR_MAP).map(([k, cfg]) => (
                  <option key={k} value={k}>
                    {cfg.name}
                  </option>
                ))}
              </select>
            )}

            {selectedComp &&
              selectedComp.type !== 'arduino_uno' &&
              selectedComp.type !== 'arduino_nano' &&
              selectedComp.type !== 'breadboard' && (
                <button
                  type="button"
                  className="circuit-tool-btn"
                  onClick={onRotateSelected}
                  title="旋轉 90°"
                >
                  <RotateCw size={13} />
                  旋轉
                </button>
              )}

            {selectedWire && (selectedWire.waypoints?.length ?? 0) > 0 && onResetWireRoute && (
              <button
                type="button"
                className="circuit-tool-btn"
                onClick={onResetWireRoute}
                title="清除自訂折點，恢復預設曲線"
              >
                拉直走線
              </button>
            )}

            <button
              type="button"
              className="circuit-tool-btn danger"
              onClick={onDeleteSelected}
              title="刪除選取項目 (Delete)"
            >
              <Trash2 size={13} />
              {selectedWire ? '刪線' : '刪除'}
            </button>
          </div>
        </>
      )}
    </div>
  );
};
