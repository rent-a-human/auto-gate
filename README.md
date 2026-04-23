# Scooter Control System 🛴

Browser-based RC scooter control system running on an Ubuntu 24.04 mini PC (Intel J3455, 8GB RAM). Controlled via a PS5 DualSense controller and Arduino Mega.

## 🚀 Quick Start (Ubuntu 24.04)

### 1. Prerequisites
```bash
sudo apt update
sudo apt install -y nodejs npm ffmpeg bluez bluetooth tailscale
```

### 2. PS5 Controller & HID Permissions (Linux)
1. Put DualSense into pairing mode (Options + PS button until it blinks).
2. Pair via Bluetooth:
```bash
bluetoothctl
# scan on, pair <MAC>, trust <MAC>, connect <MAC>
```
3. **Fix "Cannot open device" permissions**:
To allow the server to access the controller without `sudo`, create a robust udev rule:
```bash
# This rule covers both USB and Bluetooth connections
echo 'KERNEL=="hidraw*", SUBSYSTEM=="hidraw", KERNELS=="*054C:0CE6*", MODE="0666"' | sudo tee /etc/udev/rules.d/99-dualsense.rules
sudo udevadm control --reload-rules && sudo udevadm trigger
```
*(Disconnect and reconnect the controller after running this)*

### 3. Tailscale (Remote Access)
```bash
sudo tailscale up
# Visit the Tailscale IP from any device on your tailnet
```

### 4. Running the Project
```bash
# Install dependencies
npm install

# Start both Server and UI in development mode
npm run dev

# Or build and start server
npm run build
npm run start:server
```

## 🛠 Hardware Architecture

### Arduino Mega Wiring Diagram
```text
[ Arduino Mega ]
Pin 9  (PWM) ----> [ ESC Signal ]  (Throttle)
Pin 10 (PWM) ----> [ Servo Signal ] (Steering)
GND          ----> [ Common GND ]
Pin A0       ----> [ Voltage Divider OUT ] (0-5V)
Pin 13       ----> [ Status LED ] (Onboard)

[ Voltage Divider ]
BATT+ (12V) ----[ 15kΩ Resistor ]----(A0)----[ 10kΩ Resistor ]---- GND
```

## 🧪 Testing and Simulation

### Without Arduino (Mock Serial)
The server defaults to "auto" port detection. If no Arduino is connected, it will log an error. To test UI without hardware, you can use a virtual serial port or simply observe the WebSocket telemetry broadcasting 0.0 values.

## ⚙️ Configuration
Settings are persisted in `apps/server/config/calibration.json`:
- `deadzone`: Default 10%
- `maxThrottle`: Default 100%
- `steeringInvert`: Swap direction
- `throttleInvert`: Swap direction
- `cameraDevice`: Default `/dev/video0`

## 📊 Dashboard UI
- **Camera POV**: MJPEG stream on port 8081.
- **Controls**: Live visualization of sticks and emergency stop buttons.
- **Calibration**: Real-time tuning of controller logic.
- **Telemetry**: Battery voltage and system uptime.

## 👁 Vision Modes And Recognition

### Routes
- `/agente`: full vision mode. Runs both face recognition and license plate recognition.
- `/cars`: plate-only vision mode. The Python vision service skips face detection work in this route to free processing time for plate recognition.

### Detection FPS
- The vision header now uses a manual numeric `Processing FPS` input instead of a dropdown.
- The value is persisted in `apps/server/config/calibration.json` as `detectionFps`.
- `/agente` and `/cars` share the same persisted FPS setting.

### Face Recognition
- Faces are stored in `apps/server/config/faces_db.json`.
- Unknown faces appear in the right-side `Face Roster`.
- Clicking a face card lets the operator assign an uppercase name.
- If the same name already exists, samples are merged into the existing record instead of creating a duplicate identity.
- Dismissing a face with `X` removes it from the roster and deletes it from `faces_db.json`.
- Unknown faces draw green boxes. Identified faces draw blue boxes and linger briefly after detection loss.

### Plate Recognition
- Plates are stored in `apps/server/config/plates_db.json`.
- New unmatched plates are OCR-attempted with Tesseract. If at least 4 alphanumeric characters are extracted, that value is used as the initial uppercase plate label.
- Plate matching uses normalized yellow-plate preprocessing so comparison focuses more on dark characters over the yellow background, which is more robust to tilt and lighting than comparing raw crops directly.
- Unknown or newly detected plates appear in the left-side `Plate Roster`.
- Clicking a plate card lets the operator correct the plate text. If the same plate already exists, samples are merged into the existing record instead of creating duplicates.
- Dismissing a plate with `X` removes it from the roster and deletes it from `plates_db.json`.

### Plate Border Colors
- Yellow: plate detected, but not yet recognized as a known saved plate.
- Orange: recognized plate with a saved label, but not yet classified by the allowlist layer.
- Green: recognized plate exists in the allowlist and `isEnabled` is `true`.
- Red: recognized plate is either not present in the allowlist, or present with `isEnabled: false`.

### Allowed Vehicles
- Allowed vehicle records live in `apps/server/config/allowed_vehicles.json`.
- Each entry uses:
  - `plateNumber`
  - `isEnabled`
  - `houseNumber`
- The repository currently seeds demo values for `OMG650`, `ABC123`, and `XYZ789`.

### OCR Dependency
- Plate OCR requires both the Python `pytesseract` package and the system `tesseract` binary to be available.
- On Ubuntu, install the binary with:

```bash
sudo apt install -y tesseract-ocr
```
