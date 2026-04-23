import React, { useEffect, useState } from 'react';
import { Activity, Clock, Battery, Radar } from 'lucide-react';

interface TelemetryPanelProps {
  voltage: number | null;
  emergencyStop: boolean;
  proximity: number[];
}

const PROX_LABELS = ['FRT', 'BCK', 'LFT', 'RGT'];
const MAX_DIST = 150; // cm

function getProxColor(dist: number): string {
  if (dist > 60) return '#00ff88';     // green — safe
  if (dist > 30) return '#ffaa00';     // yellow — caution
  return '#ff3333';                     // red — danger
}

function getProxGlow(dist: number): string {
  if (dist > 60) return 'rgba(0,255,136,0.3)';
  if (dist > 30) return 'rgba(255,170,0,0.3)';
  return 'rgba(255,51,51,0.5)';
}

export const TelemetryPanel: React.FC<TelemetryPanelProps> = ({ voltage, emergencyStop, proximity }) => {
  const [uptime, setUptime] = useState(0);
  const [events, setEvents] = useState<string[]>([]);

  useEffect(() => {
    const timer = setInterval(() => setUptime(prev => prev + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (emergencyStop) {
      const time = new Date().toLocaleTimeString();
      setEvents(prev => [time + " E-STOP", ...prev].slice(0, 3));
    }
  }, [emergencyStop]);

  const formatUptime = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const getVoltageColor = (v: number) => {
    if (v > 11.5) return '#00ff88';
    if (v > 10.5) return '#ffaa00';
    return '#ff3333';
  };

  return (
    <div className="glass-panel flex flex-col gap-2">
      {/* Header */}
      <h2 className="panel-title !mb-0"><Activity size={13} /> TELEMETRY</h2>

      {/* Top Row: Battery + Uptime */}
      <div className="flex gap-2">
        <div className="flex-1 bg-black/30 rounded-lg p-2 flex items-center gap-2 border border-white/5">
          <Battery size={16} style={{ color: voltage ? getVoltageColor(voltage) : '#444' }} />
          <div>
            <div className="data-mono text-sm font-bold" style={{ color: voltage ? getVoltageColor(voltage) : '#444' }}>
              {voltage ? `${voltage.toFixed(1)}V` : '--.-V'}
            </div>
            <div className="text-[7px] text-white/30 font-bold tracking-widest">BATT</div>
          </div>
        </div>
        <div className="flex-1 bg-black/30 rounded-lg p-2 flex items-center gap-2 border border-white/5">
          <Clock size={16} className="text-cyan-400" />
          <div>
            <div className="data-mono text-sm font-bold text-cyan-400">{formatUptime(uptime)}</div>
            <div className="text-[7px] text-white/30 font-bold tracking-widest">UPTIME</div>
          </div>
        </div>
      </div>

      {/* Proximity Sensors */}
      <div className="bg-black/30 rounded-lg p-2 border border-white/5">
        <div className="flex items-center gap-1 mb-2">
          <Radar size={10} className="text-white/40" />
          <span className="text-[8px] font-bold text-white/40 tracking-widest">PROXIMITY</span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {proximity.map((dist, i) => {
            const pct = Math.min((dist / MAX_DIST) * 100, 100);
            const color = getProxColor(dist);
            const glow = getProxGlow(dist);
            return (
              <div key={i} className="flex flex-col items-center gap-1">
                <div className="text-[8px] font-bold text-white/40">{PROX_LABELS[i]}</div>
                <div className="w-full h-10 bg-black/40 rounded relative overflow-hidden border border-white/5">
                  <div 
                    className="absolute bottom-0 left-0 right-0 transition-all duration-200 rounded-t"
                    style={{ 
                      height: `${pct}%`, 
                      background: `linear-gradient(to top, ${color}, ${color}44)`,
                      boxShadow: `0 0 8px ${glow}`,
                    }} 
                  />
                </div>
                <div className="data-mono text-[9px] font-bold" style={{ color }}>
                  {dist > 0 ? `${Math.round(dist)}` : '--'}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Event Log */}
      <div className="bg-black/40 rounded-lg p-2 data-mono text-[9px] space-y-0.5 max-h-10 overflow-y-auto">
        {events.length === 0 ? (
          <div className="text-white/15 italic">No events...</div>
        ) : (
          events.map((e, i) => (
            <div key={i} className={e.includes('E-STOP') ? 'text-red-400' : 'text-white/40'}>{e}</div>
          ))
        )}
      </div>
    </div>
  );
};
