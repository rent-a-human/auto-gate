import React, { useEffect, useMemo, useState } from 'react';
import { CameraPanel } from './CameraPanel';

// Assuming Telemetry is available, we use any as a fallback to ensure it works
interface AgenteViewProps {
  wsUrl: string;
  telemetry: any;
  sendCommand: (cmd: any) => void;
  connected?: boolean;
  title?: string;
  visionMode?: 'all' | 'plates';
}

const AgenteView: React.FC<AgenteViewProps> = ({
  telemetry,
  sendCommand,
  connected = false,
  title = 'Agente Vision System',
  visionMode = 'all',
}) => {
  const [fpsInput, setFpsInput] = useState(String(telemetry?.fps ?? 12));

  useEffect(() => {
    setFpsInput(String(telemetry?.fps ?? 12));
  }, [telemetry?.fps]);

  useEffect(() => {
    if (!connected) {
      return;
    }
    if (telemetry?.visionMode === visionMode) {
      return;
    }
    sendCommand({ type: 'set_vision_mode', value: visionMode });
  }, [connected, sendCommand, telemetry?.visionMode, visionMode]);

  const visibleDetections = useMemo(() => {
    const allDetections = telemetry?.detections || [];
    if (visionMode !== 'plates') {
      return allDetections;
    }
    return allDetections.filter((det: any) => det?.label?.toLowerCase?.() === 'license plate');
  }, [telemetry?.detections, visionMode]);

  const commitFpsInput = () => {
    const nextValue = parseFloat(fpsInput);
    if (!Number.isFinite(nextValue) || nextValue <= 0) {
      setFpsInput(String(telemetry?.fps ?? 12));
      return;
    }

    sendCommand({ type: 'set_detection_fps', value: nextValue });
  };

  return (
    <div className="agente-view-container h-screen w-screen bg-black">
      <div className="agente-view-header absolute top-0 left-0 z-10 w-full p-4 flex justify-between items-center bg-black/50 text-white">
        <h1 className="text-xl font-bold">{title}</h1>
        
        <div className="flex gap-6 items-center">
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-300">Processing FPS:</span>
            <input
              type="number"
              min="0.1"
              step="0.1"
              inputMode="decimal"
              className="w-24 bg-gray-800 text-white border border-gray-600 rounded px-2 py-1 text-sm outline-none"
              value={fpsInput}
              onChange={(e) => setFpsInput(e.target.value)}
              onBlur={commitFpsInput}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setFpsInput(String(telemetry?.fps ?? 12));
                  e.currentTarget.blur();
                }
              }}
            />
          </div>

          {visionMode !== 'plates' && (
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
          )}

          <div className={`status-indicator flex items-center gap-2 ${telemetry ? 'text-green-400' : 'text-red-400'}`}>
              <span className={`w-3 h-3 rounded-full ${telemetry ? 'bg-green-400' : 'bg-red-400'}`}></span>
              {telemetry ? 'Connected' : 'Disconnected'}
          </div>
        </div>
      </div>
      <div className="agente-camera-container w-full h-full">
        <CameraPanel 
          streamUrl="http://localhost:8081/stream" 
          detections={visibleDetections}
          fps={telemetry?.fps || 12}
          online={!!telemetry}
        />
      </div>
    </div>
  );
};

export default AgenteView;
