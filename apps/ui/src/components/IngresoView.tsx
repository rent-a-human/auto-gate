import React, { useEffect, useMemo, useState } from 'react';
import { CameraPanel } from './CameraPanel';

interface IngresoViewProps {
  wsUrl: string;
  telemetry: any;
  sendCommand: (cmd: any) => void;
  connected?: boolean;
}

const IngresoView: React.FC<IngresoViewProps> = ({
  telemetry,
  sendCommand,
  connected = false,
}) => {
  const [plates, setPlates] = useState<any[]>([]);
  const [fpsInput, setFpsInput] = useState(String(telemetry?.fps || 8));

  useEffect(() => {
    setFpsInput(String(telemetry?.fps || 8));
  }, [telemetry?.fps]);

  useEffect(() => {
    if (!connected) return;
    sendCommand({ type: 'set_vision_mode', value: 'ingreso' });
    sendCommand({ type: 'set_detection_fps', value: 8 }); // Good enough for plates
  }, [connected, sendCommand]);

  const currentDetections = useMemo(() => {
    return (telemetry?.detections || []).filter((det: any) => det?.label?.toLowerCase?.() === 'license plate');
  }, [telemetry?.detections]);

  // Keep track of recent unique plates
  useEffect(() => {
    currentDetections.forEach((det: any) => {
      if (det.plate_name) {
        setPlates(prev => {
          const exists = prev.find(p => p.plate_name === det.plate_name);
          if (exists) {
            // Update timestamp
            return prev.map(p => p.plate_name === det.plate_name ? { ...p, last_seen: Date.now(), plate_crop: det.plate_crop || p.plate_crop } : p);
          }
          return [{ ...det, last_seen: Date.now() }, ...prev].slice(0, 5);
        });
      }
    });
  }, [currentDetections]);

  return (
    <div className="min-h-screen w-screen bg-[#050505] text-slate-100 flex flex-col font-sans selection:bg-cyan-500/30">
      {/* Header */}
      <header className="h-20 border-b border-white/5 flex items-center justify-between px-8 bg-black/40 backdrop-blur-xl z-20 sticky top-0">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/20">
            <svg viewBox="0 0 24 24" className="w-6 h-6 text-white" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight bg-gradient-to-r from-white to-gray-400 bg-clip-text text-transparent">INGRESO INTELIGENTE</h1>
            <p className="text-[10px] uppercase tracking-[0.2em] font-bold text-cyan-500/80">Vehicle Access Control • AI Vision</p>
          </div>
        </div>

        <div className="flex items-center gap-10">
          <div className="flex items-center gap-4">
            <span className="text-[10px] uppercase tracking-widest text-gray-400 font-bold">Detection FPS</span>
            <input
              type="number"
              min="0.1"
              max="30"
              step="0.5"
              className="w-16 bg-white/[0.05] text-white border border-white/10 rounded-lg px-2 py-1 text-sm outline-none focus:border-cyan-500/50 transition-colors font-mono"
              value={fpsInput}
              onChange={(e) => setFpsInput(e.target.value)}
              onBlur={() => {
                const val = parseFloat(fpsInput);
                if (!isNaN(val) && val > 0) sendCommand({ type: 'set_detection_fps', value: val });
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </div>

          <div className="flex flex-col items-end">
            <span className="text-[10px] uppercase tracking-wider text-gray-500 font-bold">System Status</span>
            <div className="flex items-center gap-2">
               <span className={`w-2 h-2 rounded-full animate-pulse ${connected ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]' : 'bg-red-500'}`} />
               <span className="text-xs font-medium">{connected ? 'OPERATIONAL' : 'OFFLINE'}</span>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 flex overflow-hidden">
        {/* Left: Camera Feed */}
        <div className="flex-1 relative bg-black group selection:bg-none">
          <CameraPanel 
            streamUrl="http://localhost:8081/stream" 
            detections={currentDetections}
            fps={telemetry?.fps || 12}
            online={!!telemetry}
          />
          
          {/* HUD Overlay */}
          <div className="absolute inset-x-8 bottom-8 z-10 pointer-events-none opacity-0 group-hover:opacity-100 transition-all duration-700 translate-y-2 group-hover:translate-y-0">
             <div className="glass-panel p-4 flex justify-between items-center bg-black/60 border-white/10 backdrop-blur-md rounded-2xl border">
                <div className="flex gap-8">
                   <div>
                      <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest mb-1">Target FPS</p>
                      <p className="text-xl font-mono text-cyan-400">{(telemetry?.fps || 0).toFixed(1)}</p>
                   </div>
                   <div>
                      <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest mb-1">AI Provider</p>
                      <p className="text-xl font-semibold text-white">XAI_GROK_VISION</p>
                   </div>
                </div>
                <div className="w-px h-10 bg-white/10" />
                <div className="text-right font-mono text-xs text-white/40 italic">
                   System v7 · Low API mode
                </div>
             </div>
          </div>
        </div>

        {/* Right: Plate Roster */}
        <aside className="w-[400px] border-l border-white/5 bg-[#0a0a0a] flex flex-col p-6 gap-6 relative shadow-[20px_0_50px_rgba(0,0,0,0.5)]">
           <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold tracking-widest text-gray-400 uppercase">Recent Captures</h2>
              <div className="flex items-center gap-2">
                 <div className="text-right mr-2">
                    <p className="text-[8px] font-bold text-gray-600 uppercase tracking-[0.2em] leading-none mb-1">Grok Requests</p>
                    <p className="text-xs font-mono font-bold text-cyan-400 leading-none">{telemetry?.stats?.grok_requests || 0}</p>
                 </div>
                 <span className="px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 text-[10px] font-bold border border-cyan-500/20">LIVE</span>
              </div>
           </div>

           <div className="flex flex-col gap-4 overflow-y-auto pr-2 custom-scrollbar">
              {plates.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 opacity-20">
                   <div className="w-16 h-16 border-2 border-dashed border-white rounded-full animate-spin-slow mb-4" />
                   <p className="text-xs uppercase tracking-widest font-bold">Waiting for plates...</p>
                </div>
              ) : (
                plates.map((plate, i) => (
                  <div key={plate.plate_id || i} className="group relative animate-in slide-in-from-right duration-500 ease-out">
                    <div className="relative z-10 p-4 rounded-2xl bg-gradient-to-b from-white/[0.05] to-transparent border border-white/10 hover:border-cyan-500/50 transition-all duration-300 backdrop-blur-sm">
                      <div className="flex gap-4">
                        <div className="w-24 h-16 bg-black rounded-lg overflow-hidden border border-white/10 shrink-0">
                           {plate.plate_crop ? (
                              <img src={`data:image/jpeg;base64,${plate.plate_crop}`} alt="Plate" className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700" />
                           ) : (
                              <div className="w-full h-full flex items-center justify-center text-[10px] text-gray-600 uppercase font-black tracking-tighter italic">No Crop</div>
                           )}
                        </div>
                        <div className="flex flex-col justify-between py-1">
                          <div>
                            <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest leading-none mb-1">Detected ID</p>
                            <h3 className="text-2xl font-black tracking-tighter text-white leading-none font-mono">
                              {plate.plate_name}
                            </h3>
                          </div>
                          <p className="text-[10px] text-cyan-500/60 font-bold tracking-tight">
                            {new Date(plate.last_seen).toLocaleTimeString()}
                          </p>
                        </div>
                      </div>
                    </div>
                    {/* Shadow Decor */}
                    <div className="absolute -inset-1 bg-gradient-to-r from-cyan-500 to-blue-600 rounded-2xl opacity-0 blur group-hover:opacity-10 transition duration-500" />
                  </div>
                ))
              )}
           </div>

           <div className="mt-auto pt-6 border-t border-white/5">
              <div className="p-4 rounded-xl bg-cyan-500/5 border border-cyan-500/10">
                 <p className="text-[10px] font-bold text-cyan-500/60 uppercase tracking-widest mb-1">Detection Note</p>
                 <p className="text-[11px] text-gray-400 leading-relaxed italic">
                    Images are processed via Grok-Vision-Beta for high-precision alphanumeric extraction.
                 </p>
              </div>
           </div>
        </aside>
      </main>
    </div>
  );
};

export default IngresoView;
