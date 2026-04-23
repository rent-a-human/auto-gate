import React from 'react';
import { AlertTriangle, Wifi, Cpu, Gamepad2 } from 'lucide-react';
import { Telemetry } from '../hooks/useWebSocket';

interface ControlPanelProps {
  telemetry: Telemetry;
  wsConnected: boolean;
  onEmergencyStop: () => void;
}

const StatusPill = ({ label, online, icon }: { label: string; online: boolean; icon: React.ReactNode }) => (
  <div className={`status-pill ${online ? 'status-online' : 'status-offline'}`}>
    {icon}
    {label}
  </div>
);

export const ControlPanel: React.FC<ControlPanelProps> = ({ telemetry, wsConnected, onEmergencyStop }) => {
  const joystickX = 50 + telemetry.steering * 50;
  const joystickY = 50 - telemetry.throttle * 50;

  return (
    <div className="glass-panel flex flex-col gap-3">
      {/* Header */}
      <div className="flex justify-between items-center">
        <h2 className="panel-title !mb-0">CONTROLS</h2>
        <div className="flex gap-1.5">
          <StatusPill label="WS" online={wsConnected} icon={<Wifi size={10} />} />
          <StatusPill label="DS" online={telemetry.controllerConnected} icon={<Gamepad2 size={10} />} />
          <StatusPill label="ARD" online={telemetry.serialConnected} icon={<Cpu size={10} />} />
        </div>
      </div>

      {/* Gauges Row */}
      <div className="flex gap-4 items-center justify-center">
        {/* Throttle Gauge (Vertical) */}
        <div className="w-8 h-24 bg-black/30 rounded-lg relative overflow-hidden border border-white/10">
          <div 
            className="absolute left-0 right-0 transition-all duration-75"
            style={{ 
              background: telemetry.throttle >= 0 
                ? 'linear-gradient(to top, rgba(0,255,136,0.6), rgba(0,255,136,0.2))' 
                : 'linear-gradient(to bottom, rgba(255,51,51,0.6), rgba(255,51,51,0.2))',
              height: `${Math.abs(telemetry.throttle) * 50}%`,
              bottom: telemetry.throttle >= 0 ? '50%' : undefined,
              top: telemetry.throttle < 0 ? '50%' : undefined,
            }}
          />
          <div className="absolute inset-0 border-t border-white/20" style={{ top: '50%' }} />
          <div className="absolute bottom-1 left-0 right-0 text-center text-[8px] text-white/40 font-bold">THR</div>
        </div>

        {/* Joystick Visualizer */}
        <div className="w-24 h-24 rounded-full border border-white/15 relative bg-black/30">
          {/* Crosshairs */}
          <div className="absolute top-0 bottom-0 left-1/2 w-px bg-white/10" />
          <div className="absolute left-0 right-0 top-1/2 h-px bg-white/10" />
          {/* Dot */}
          <div 
            className="absolute w-3 h-3 rounded-full transition-all duration-75"
            style={{ 
              left: `${joystickX}%`, 
              top: `${joystickY}%`, 
              transform: 'translate(-50%, -50%)',
              background: 'var(--accent-green)',
              boxShadow: '0 0 10px rgba(0,255,136,0.7), 0 0 20px rgba(0,255,136,0.3)',
            }}
          />
        </div>

        {/* Steering + E-Stop Column */}
        <div className="flex flex-col gap-2 flex-1">
          {/* Steering Gauge (Horizontal) */}
          <div className="w-full h-6 bg-black/30 rounded-lg relative overflow-hidden border border-white/10">
            <div 
              className="absolute top-0 bottom-0 transition-all duration-75"
              style={{ 
                background: telemetry.steering >= 0 
                  ? 'linear-gradient(to right, rgba(0,255,136,0.2), rgba(0,255,136,0.6))' 
                  : 'linear-gradient(to left, rgba(255,51,51,0.2), rgba(255,51,51,0.6))',
                width: `${Math.abs(telemetry.steering) * 50}%`,
                left: telemetry.steering >= 0 ? '50%' : undefined,
                right: telemetry.steering < 0 ? '50%' : undefined,
              }}
            />
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-white/20" />
            <div className="absolute inset-0 flex items-center justify-center text-[8px] text-white/40 font-bold pointer-events-none">STR</div>
          </div>

          {/* Emergency Stop */}
          <button 
            onClick={onEmergencyStop}
            className={`btn-emergency w-full ${telemetry.emergencyStop ? 'active' : ''}`}
          >
            <AlertTriangle size={14} />
            E-STOP
          </button>
        </div>
      </div>
    </div>
  );
};
