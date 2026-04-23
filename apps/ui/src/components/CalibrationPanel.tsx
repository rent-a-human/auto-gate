import React, { useState } from 'react';
import { Settings, Save, Smartphone } from 'lucide-react';

interface CalibrationPanelProps {
  onSave: (config: any) => void;
  onConnectController: () => void;
  rawThrottle: number;
  rawSteering: number;
}

export const CalibrationPanel: React.FC<CalibrationPanelProps> = ({ 
  onSave, 
  onConnectController,
  rawThrottle,
  rawSteering
}) => {
  const [deadzone, setDeadzone] = useState(10);
  const [maxThrottle, setMaxThrottle] = useState(100);
  const [steeringInvert, setSteeringInvert] = useState(false);
  const [throttleInvert, setThrottleInvert] = useState(false);

  const handleSave = () => {
    onSave({
      deadzone: deadzone / 100,
      maxThrottle: maxThrottle / 100,
      steeringInvert,
      throttleInvert
    });
  };

  return (
    <div className="glass-panel flex flex-col gap-3">
      {/* Header */}
      <div className="flex justify-between items-center">
        <h2 className="panel-title !mb-0"><Settings size={13} /> CALIBRATION</h2>
        <button 
          onClick={onConnectController}
          className="text-[10px] font-bold bg-white/10 hover:bg-white/20 px-2 py-1 rounded-md flex items-center gap-1.5 transition-colors border border-white/10"
        >
          <Smartphone size={10} /> PS5
        </button>
      </div>

      {/* Sliders */}
      <div className="space-y-3">
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-[10px] text-white/60 font-medium">
            <label>DEADZONE</label>
            <span className="data-mono text-white/80">{deadzone}%</span>
          </div>
          <input 
            type="range" min="0" max="30" 
            value={deadzone} 
            onChange={(e) => setDeadzone(parseInt(e.target.value))}
            className="range-slider"
          />
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-[10px] text-white/60 font-medium">
            <label>MAX THROTTLE</label>
            <span className="data-mono text-white/80">{maxThrottle}%</span>
          </div>
          <input 
            type="range" min="0" max="100" 
            value={maxThrottle} 
            onChange={(e) => setMaxThrottle(parseInt(e.target.value))}
            className="range-slider"
          />
        </div>

        {/* Toggles Row */}
        <div className="flex gap-4">
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-white/50">STR INV</span>
            <button 
              onClick={() => setSteeringInvert(!steeringInvert)}
              className={`toggle-track ${steeringInvert ? 'on' : 'off'}`}
            >
              <span className={`toggle-thumb ${steeringInvert ? 'on' : ''}`} />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-white/50">THR INV</span>
            <button 
              onClick={() => setThrottleInvert(!throttleInvert)}
              className={`toggle-track ${throttleInvert ? 'on' : 'off'}`}
            >
              <span className={`toggle-thumb ${throttleInvert ? 'on' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom: Raw values + Save */}
      <div className="flex items-center gap-2 mt-auto pt-2 border-t border-white/5">
        <div className="flex-1 flex gap-2">
          <span className="data-mono text-[9px] text-white/30 bg-black/30 px-2 py-1 rounded">T:{rawThrottle.toFixed(2)}</span>
          <span className="data-mono text-[9px] text-white/30 bg-black/30 px-2 py-1 rounded">S:{rawSteering.toFixed(2)}</span>
        </div>
        <button onClick={handleSave} className="btn-neon !py-1.5 !px-4 !text-[10px]">
          <Save size={12} /> SAVE
        </button>
      </div>
    </div>
  );
};
