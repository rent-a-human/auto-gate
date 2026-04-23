import React from 'react';
import { CameraPanel } from './CameraPanel';

// Assuming Telemetry is available, we use any as a fallback to ensure it works
interface AgenteViewProps {
  wsUrl: string;
  telemetry: any; 
  sendCommand: (cmd: any) => void;
}

const AgenteView: React.FC<AgenteViewProps> = ({ telemetry, sendCommand }) => {
  return (
    <div className="agente-view-container h-screen w-screen bg-black">
      <div className="agente-view-header absolute top-0 left-0 z-10 w-full p-4 flex justify-between items-center bg-black/50 text-white">
        <h1 className="text-xl font-bold">Agente Vision System</h1>
        
        <div className="flex gap-6 items-center">
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-300">Processing FPS:</span>
            <select 
              className="bg-gray-800 text-white border border-gray-600 rounded px-2 py-1 text-sm outline-none"
              value={String(telemetry?.fps ?? 12)}
              onChange={(e) => sendCommand({ type: 'set_detection_fps', value: parseFloat(e.target.value) })}
            >
              <option value="30">30 FPS</option>
              <option value="12">12 FPS</option>
              <option value="1">1 FPS</option>
              <option value="0.5">0.5 FPS</option>
              <option value="0.1">0.1 FPS</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-300">Face Threshold:</span>
            <input
              type="range"
              min="4"
              max="20"
              step="1"
              value={telemetry?.faceMatchThreshold ?? 12}
              onChange={(e) => sendCommand({ type: 'set_face_match_threshold', value: parseInt(e.target.value, 10) })}
              className="w-28"
            />
            <span className="w-6 text-right text-sm text-cyan-300">
              {telemetry?.faceMatchThreshold ?? 12}
            </span>
          </div>

          <div className={`status-indicator flex items-center gap-2 ${telemetry ? 'text-green-400' : 'text-red-400'}`}>
              <span className={`w-3 h-3 rounded-full ${telemetry ? 'bg-green-400' : 'bg-red-400'}`}></span>
              {telemetry ? 'Connected' : 'Disconnected'}
          </div>
        </div>
      </div>
      <div className="agente-camera-container w-full h-full">
        <CameraPanel 
          streamUrl="http://localhost:8081/stream" 
          detections={telemetry?.detections || []} 
          fps={telemetry?.fps || 12}
          online={!!telemetry}
        />
      </div>
    </div>
  );
};

export default AgenteView;
