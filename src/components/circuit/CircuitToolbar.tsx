import React from 'react';
import { createPortal } from 'react-dom';
import { Activity, ClipboardCheck, Minus, Pause, Play, Plus, Redo2, RotateCw, Square, StepForward, Trash2, Undo2 } from 'lucide-react';
import { CIRCUIT_PRESETS } from '../../circuit/circuitPresets';
import {
  BREADBOARD_SIZES,
  LED_COLOR_MAP,
  POT_PRESETS,
  RESISTOR_PRESETS,
  SCOPE_MAX_CHANNELS,
  SCOPE_MIN_CHANNELS,
  WIRE_COLOR_PRESETS,
  formatResistance,
  getBreadboardSize,
  getPotPosition,
  getPotTotalResistance,
  getPotWiperResistance,
  getScopeChannelCount,
  type BreadboardSize,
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
  scopeOpen?: boolean;
  hasScope?: boolean;
  onToggleScope?: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  checkOpen: boolean;
  checkCount: number;
  /** The automatic check during a run found nothing. */
  checkPassed: boolean;
  onToggleCheck: () => void;
  /** Where settings of the selected part go when the toolbar has no room; null keeps them inline. */
  selectionHost: HTMLElement | null;
  onLoadPreset: (presetId: string) => void;
  onApplyWireColor: (hex: string) => void;
  onRunSim: () => void;
  onPauseSim: () => void;
  onStepSim: () => void;
  onStopSim: () => void;
  onChangeResistance: (compId: string, ohms: number) => void;
  onChangeLedColor: (compId: string, color: LedColorName) => void;
  onUpdateComponentProp?: (compId: string, patch: Partial<CircuitComponent>) => void;
  onChangeScopeChannels?: (compId: string, count: number) => void;
  onChangeBreadboardSize?: (compId: string, size: BreadboardSize) => void;
  onRotateSelected: () => void;
  onFlipHorizontal?: () => void;
  onFlipVertical?: () => void;
  onResetWireRoute?: () => void;
  onDeleteSelected: () => void;
}

export const CircuitToolbar: React.FC<CircuitToolbarProps> = ({
  activeWireColor,
  selectedComp,
  selectedWire,
  simRunning,
  simIdle,
  scopeOpen = false,
  hasScope = false,
  onToggleScope,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  checkOpen,
  checkCount,
  checkPassed,
  onToggleCheck,
  selectionHost,
  onLoadPreset,
  onApplyWireColor,
  onRunSim,
  onPauseSim,
  onStepSim,
  onStopSim,
  onChangeResistance,
  onChangeLedColor,
  onUpdateComponentProp,
  onChangeScopeChannels,
  onChangeBreadboardSize,
  onRotateSelected,
  onFlipHorizontal,
  onFlipVertical,
  onResetWireRoute,
  onDeleteSelected,
}) => {
  const selectionTools = (selectedComp || selectedWire) && (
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

        {selectedComp?.type === 'breadboard' && onChangeBreadboardSize && (
          <select
            className="circuit-select small"
            style={{ maxWidth: 'none' }}
            value={getBreadboardSize(selectedComp)}
            aria-label="麵包板尺寸"
            title="麵包板尺寸（縮小時會移除接在已不存在孔位上的接線）"
            onChange={(e) => onChangeBreadboardSize(selectedComp.id, e.target.value as BreadboardSize)}
          >
            {(Object.keys(BREADBOARD_SIZES) as BreadboardSize[]).map((size) => (
              <option key={size} value={size}>
                {BREADBOARD_SIZES[size].label}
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

        {selectedComp?.type === 'potentiometer' && (() => {
          const total = getPotTotalResistance(selectedComp);
          const presets: number[] = POT_PRESETS.includes(total as (typeof POT_PRESETS)[number])
            ? [...POT_PRESETS]
            : [...POT_PRESETS, total].sort((a, b) => a - b);
          return (
            <>
              <select
                className="circuit-select small"
                value={total}
                aria-label="可變電阻總阻值"
                title="可變電阻總阻值（1–3 腳之間）"
                onChange={(e) => onChangeResistance(selectedComp.id, Number(e.target.value))}
              >
                {presets.map((r) => (
                  <option key={r} value={r}>
                    總阻值 {formatResistance(r)}
                  </option>
                ))}
              </select>
              {onUpdateComponentProp && (
                <label
                  className="circuit-sensor-slider"
                  title="旋鈕位置；選取可變電阻後，游標停在可變電阻上滾動滑鼠滾輪即可轉動（向上為順時針）"
                >
                  1–2 腳 <b className="circuit-pot-readout">{formatResistance(getPotWiperResistance(selectedComp))}</b>
                  <input
                    type="range"
                    min={0}
                    max={1000}
                    value={Math.round(getPotPosition(selectedComp) * 1000)}
                    aria-label="可變電阻旋鈕位置"
                    onChange={(e) =>
                      onUpdateComponentProp(selectedComp.id, { potPosition: Number(e.target.value) / 1000 })
                    }
                  />
                </label>
              )}
            </>
          );
        })()}

        {selectedComp?.type === 'ultrasonic_hcsr04' && onUpdateComponentProp && (
          <label className="circuit-sensor-slider" title="調整超音波測距數值">
            距離 {Math.round(selectedComp.distanceCm ?? 25)} cm
            <input
              type="range"
              min={2}
              max={200}
              value={selectedComp.distanceCm ?? 25}
              onChange={(e) =>
                onUpdateComponentProp(selectedComp.id, { distanceCm: Number(e.target.value) })
              }
            />
          </label>
        )}

        {selectedComp?.type === 'hall_sensor' && onUpdateComponentProp && (
          <label className="circuit-sensor-slider" title="調整霍爾磁場數值">
            磁場 {Math.round(selectedComp.hallValue ?? 512)}
            <input
              type="range"
              min={0}
              max={1023}
              value={selectedComp.hallValue ?? 512}
              onChange={(e) =>
                onUpdateComponentProp(selectedComp.id, { hallValue: Number(e.target.value) })
              }
            />
          </label>
        )}

        {selectedComp?.type === 'light_bh1750' && onUpdateComponentProp && (
          <label className="circuit-sensor-slider" title="調整環境光照度">
            照度 {Math.round(selectedComp.lux ?? 350)} lx
            <input
              type="range"
              min={0}
              max={2000}
              step={10}
              value={selectedComp.lux ?? 350}
              onChange={(e) =>
                onUpdateComponentProp(selectedComp.id, { lux: Number(e.target.value) })
              }
            />
          </label>
        )}

        {selectedComp?.type === 'dht11' && onUpdateComponentProp && (
          <>
            <label className="circuit-sensor-slider" title="調整 DHT11 溫度">
              溫 {Math.round(selectedComp.temperature ?? 25)}°C
              <input
                type="range"
                min={0}
                max={50}
                value={selectedComp.temperature ?? 25}
                onChange={(e) =>
                  onUpdateComponentProp(selectedComp.id, { temperature: Number(e.target.value) })
                }
              />
            </label>
            <label className="circuit-sensor-slider" title="調整 DHT11 濕度">
              濕 {Math.round(selectedComp.humidity ?? 60)}%
              <input
                type="range"
                min={20}
                max={90}
                value={selectedComp.humidity ?? 60}
                onChange={(e) =>
                  onUpdateComponentProp(selectedComp.id, { humidity: Number(e.target.value) })
                }
              />
            </label>
          </>
        )}

        {selectedComp?.type === 'joystick' && onUpdateComponentProp && (
          <>
            <label className="circuit-sensor-slider" title="調整搖桿 X 軸 (A0)">
              X {Math.round(selectedComp.joyX ?? 512)}
              <input
                type="range"
                min={0}
                max={1023}
                value={selectedComp.joyX ?? 512}
                onChange={(e) =>
                  onUpdateComponentProp(selectedComp.id, { joyX: Number(e.target.value) })
                }
              />
            </label>
            <label className="circuit-sensor-slider" title="調整搖桿 Y 軸 (A1)">
              Y {Math.round(selectedComp.joyY ?? 512)}
              <input
                type="range"
                min={0}
                max={1023}
                value={selectedComp.joyY ?? 512}
                onChange={(e) =>
                  onUpdateComponentProp(selectedComp.id, { joyY: Number(e.target.value) })
                }
              />
            </label>
          </>
        )}

        {selectedComp?.type === 'oscilloscope' && onChangeScopeChannels && (() => {
          const count = getScopeChannelCount(selectedComp);
          return (
            <span className="circuit-scope-channels" role="group" aria-label="示波器通道數">
              通道
              <button
                type="button"
                className="circuit-tool-btn"
                onClick={() => onChangeScopeChannels(selectedComp.id, count - 1)}
                disabled={count <= SCOPE_MIN_CHANNELS}
                title="減少一個通道（移除最後一個通道與其探棒接線）"
                aria-label="減少示波器通道"
              >
                <Minus size={12} />
              </button>
              <b>{count}CH</b>
              <button
                type="button"
                className="circuit-tool-btn"
                onClick={() => onChangeScopeChannels(selectedComp.id, count + 1)}
                disabled={count >= SCOPE_MAX_CHANNELS}
                title="增加一個通道"
                aria-label="增加示波器通道"
              >
                <Plus size={12} />
              </button>
            </span>
          );
        })()}

        {selectedComp &&
          selectedComp.type !== 'arduino_uno' &&
          selectedComp.type !== 'arduino_nano' &&
          selectedComp.type !== 'breadboard' &&
          selectedComp.type !== 'oscilloscope' && (
            <>
              <button
                type="button"
                className="circuit-tool-btn"
                onClick={onRotateSelected}
                title="旋轉 90°"
              >
                <RotateCw size={13} />
                旋轉
              </button>
              {onFlipHorizontal && (
                <button
                  type="button"
                  className="circuit-tool-btn"
                  onClick={onFlipHorizontal}
                  title="左右鏡像翻轉"
                >
                  <svg width={13} height={13} viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <line x1="8" y1="2" x2="8" y2="14" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 1.5" />
                    <polygon points="6,4 2,8 6,12" fill="currentColor" />
                    <polygon points="10,4 14,8 10,12" stroke="currentColor" strokeWidth="1.3" fill="none" />
                  </svg>
                  左右翻轉
                </button>
              )}
              {onFlipVertical && (
                <button
                  type="button"
                  className="circuit-tool-btn"
                  onClick={onFlipVertical}
                  title="上下鏡像翻轉"
                >
                  <svg width={13} height={13} viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <line x1="2" y1="8" x2="14" y2="8" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 1.5" />
                    <polygon points="4,6 8,2 12,6" fill="currentColor" />
                    <polygon points="4,10 8,14 12,10" stroke="currentColor" strokeWidth="1.3" fill="none" />
                  </svg>
                  上下翻轉
                </button>
              )}
            </>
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
  );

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

      <button type="button" className="circuit-tool-btn" onClick={onUndo} disabled={!canUndo} title="復原 (Ctrl+Z)" aria-label="復原">
        <Undo2 size={13} />
      </button>
      <button type="button" className="circuit-tool-btn" onClick={onRedo} disabled={!canRedo} title="重做 (Ctrl+Y)" aria-label="重做">
        <Redo2 size={13} />
      </button>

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

      <div className="circuit-divider" />
      <button
        type="button"
        className={`circuit-tool-btn ${checkOpen ? 'active' : ''}`}
        onClick={onToggleCheck}
        aria-pressed={checkOpen}
        title="檢查常見的接線錯誤：腳位沒接線、LED 接反、忘了接 GND…（執行或單步時會自動檢查）"
      >
        <ClipboardCheck size={13} />
        接線檢查
        {checkCount > 0 && <span className="wiring-check-count">{checkCount}</span>}
        {checkPassed && (
          <span className="wiring-check-count passed" aria-label="沒有發現接線問題">
            ✓
          </span>
        )}
      </button>

      {onToggleScope && (
        <>
          <div className="circuit-divider" />
          <button
            type="button"
            className={`circuit-tool-btn ${scopeOpen ? 'active' : ''}`}
            onClick={onToggleScope}
            aria-pressed={scopeOpen}
            title={hasScope ? (scopeOpen ? '隱藏數位示波器面板' : '開啟數位示波器面板') : '新增並開啟數位示波器 (DSO)'}
          >
            <Activity size={13} />
            示波器
          </button>
        </>
      )}

      {selectionTools &&
        (selectionHost ? (
          createPortal(selectionTools, selectionHost)
        ) : (
          <>
            <div className="circuit-divider" />
            {selectionTools}
          </>
        ))}
    </div>
  );
};
