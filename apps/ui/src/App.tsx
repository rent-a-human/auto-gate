import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { CameraPanel } from './components/CameraPanel';
import { ControlPanel } from './components/ControlPanel';
import { CalibrationPanel } from './components/CalibrationPanel';
import { TelemetryPanel } from './components/TelemetryPanel';
import { useWebSocket } from './hooks/useWebSocket';
import AgenteView from './components/AgenteView';
import IngresoView from './components/IngresoView';

const WS_URL = `ws://127.0.0.1:8080`;
const CAMERA_URL = `http://127.0.0.1:8081/stream`;

function Dashboard() {
  const { telemetry, detections, connected, sendCommand } = useWebSocket(WS_URL);

  const handleEmergencyStop = () => {
    sendCommand({ type: 'emergency_stop' });
  };

  const handleSaveCalibration = (config: any) => {
    sendCommand({ type: 'set_calibration', ...config });
  };

  const handleConnectController = () => {
    sendCommand({ type: 'connect_controller' });
  };

  return (
    <div className="w-screen h-screen overflow-hidden relative">
      {/* Layer 0: Fullscreen Camera Feed */}
      <CameraPanel 
        streamUrl={CAMERA_URL} 
        fps={telemetry.fps} 
        online={true}
        detections={detections}
      />

      {/* Layer 1: Bottom Panel Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-10 p-3">
        <div className="grid grid-cols-3 gap-3 max-w-[1400px] mx-auto">
          <ControlPanel 
            telemetry={telemetry} 
            wsConnected={connected} 
            onEmergencyStop={handleEmergencyStop} 
          />
          
          <CalibrationPanel 
            onSave={handleSaveCalibration} 
            onConnectController={handleConnectController}
            rawThrottle={telemetry.throttle}
            rawSteering={telemetry.steering}
          />

          <TelemetryPanel 
            voltage={telemetry.batteryVoltage} 
            emergencyStop={telemetry.emergencyStop}
            proximity={telemetry.proximity}
          />
        </div>
      </div>

      {/* Layer 2: Emergency Stop Banner */}
      {telemetry.emergencyStop && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-20 animate-pulse-danger">
          <div className="glass-panel !bg-red-900/60 !border-red-500/40 px-8 py-3 flex items-center gap-3">
            <div className="w-3 h-3 rounded-full bg-red-500 animate-ping" />
            <span className="font-black text-lg tracking-wider text-red-100">EMERGENCY STOP ACTIVE</span>
            <div className="w-3 h-3 rounded-full bg-red-500 animate-ping" />
          </div>
        </div>
      )}
    </div>
  );
}

function AgenteRoute() {
  const { telemetry, detections, sendCommand, connected } = useWebSocket(WS_URL);

  return (
    <AgenteView
      wsUrl={WS_URL}
      telemetry={{ ...telemetry, detections }}
      sendCommand={sendCommand}
      connected={connected}
      title="Agente Vision System"
      visionMode="all"
    />
  );
}

function CarsRoute() {
  const { telemetry, detections, sendCommand, connected } = useWebSocket(WS_URL);

  return (
    <AgenteView
      wsUrl={WS_URL}
      telemetry={{ ...telemetry, detections }}
      sendCommand={sendCommand}
      connected={connected}
      title="Cars Vision System"
      visionMode="plates"
    />
  );
}

function IngresoRoute() {
  const { telemetry, detections, stats, sendCommand, connected } = useWebSocket(WS_URL);

  return (
    <IngresoView
      wsUrl={WS_URL}
      telemetry={{ ...telemetry, detections, stats }}
      sendCommand={sendCommand}
      connected={connected}
    />
  );
}

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/agente" element={<AgenteRoute />} />
        <Route path="/cars" element={<CarsRoute />} />
        <Route path="/ingreso" element={<IngresoRoute />} />
      </Routes>
    </Router>
  );
}

export default App;
