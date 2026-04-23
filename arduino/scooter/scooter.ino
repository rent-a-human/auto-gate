#include <Servo.h>
#include <ArduinoJson.h>

// Pins
const int THROTTLE_PIN = 9;  // ESC
const int STEERING_PIN = 10; // Servo
const int VOLTAGE_PIN = A0;  // Voltage divider
const int LED_PIN = 13;      // Status LED

// Proximity sensor pins (analog)
const int PROX_FRONT_PIN = A1;
const int PROX_BACK_PIN  = A2;
const int PROX_LEFT_PIN  = A3;
const int PROX_RIGHT_PIN = A4;

// Constants
const int NEUTRAL_PWM = 1500;
const long WATCHDOG_MS = 500;
const long TELEMETRY_MS = 200; // Faster telemetry for proximity updates

// Globals
Servo throttle;
Servo steering;
JsonDocument doc;
unsigned long lastMessageTime = 0;
unsigned long lastTelemetryTime = 0;
bool emergencyStop = false;

// Convert raw analog reading to distance in cm
// Generic formula for Sharp GP2Y0A21YK-style IR sensors
// Adjust this formula based on your actual sensor datasheet
float analogToDistance(int raw) {
  if (raw < 10) return 150.0; // Max range / no object
  float voltage = raw * (5.0 / 1023.0);
  // Generic inverse relationship: distance ≈ k / voltage
  // Clamp between 2cm and 150cm
  float dist = 27.86 / (voltage - 0.1);
  if (dist < 2.0) dist = 2.0;
  if (dist > 150.0) dist = 150.0;
  return dist;
}

void setup() {
  Serial.begin(115200);
  delay(2000); // Wait for serial to stabilize after reset
  
  throttle.attach(THROTTLE_PIN);
  steering.attach(STEERING_PIN);
  
  throttle.writeMicroseconds(NEUTRAL_PWM);
  steering.writeMicroseconds(NEUTRAL_PWM);
  
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  // 1. Read Serial Command
  if (Serial.available() > 0) {
    String input = Serial.readStringUntil('\n');
    DeserializationError error = deserializeJson(doc, input);

    if (!error) {
      float t = doc["t"] | 0.0;
      float s = doc["s"] | 0.0;
      bool e = doc["e"] | false;

      emergencyStop = e;
      lastMessageTime = millis();

      if (!emergencyStop) {
        // Map -1.0..1.0 to 1000..2000
        int throttlePWM = NEUTRAL_PWM + (t * 500);
        int steeringPWM = NEUTRAL_PWM + (s * 500);
        
        throttle.writeMicroseconds(constrain(throttlePWM, 1000, 2000));
        steering.writeMicroseconds(constrain(steeringPWM, 1000, 2000));
      }
    }
  }

  // 2. Watchdog & Emergency Stop
  if (millis() - lastMessageTime > WATCHDOG_MS) {
    emergencyStop = true;
  }

  if (emergencyStop) {
    throttle.writeMicroseconds(NEUTRAL_PWM);
    steering.writeMicroseconds(NEUTRAL_PWM);
  }

  // 3. Telemetry (Battery Voltage + Proximity Sensors)
  if (millis() - lastTelemetryTime > TELEMETRY_MS) {
    // Battery voltage
    int rawV = analogRead(VOLTAGE_PIN);
    float voltage = rawV * (5.0 / 1023.0) * (25.0 / 10.0);

    // Proximity sensors (distance in cm)
    float pFront = analogToDistance(analogRead(PROX_FRONT_PIN));
    float pBack  = analogToDistance(analogRead(PROX_BACK_PIN));
    float pLeft  = analogToDistance(analogRead(PROX_LEFT_PIN));
    float pRight = analogToDistance(analogRead(PROX_RIGHT_PIN));

    JsonDocument telemetry;
    telemetry["v"] = voltage;
    JsonArray p = telemetry["p"].to<JsonArray>();
    p.add(round(pFront));
    p.add(round(pBack));
    p.add(round(pLeft));
    p.add(round(pRight));

    serializeJson(telemetry, Serial);
    Serial.println();
    
    lastTelemetryTime = millis();
  }

  // 4. Status LED
  updateStatusLED();
}

void updateStatusLED() {
  if (emergencyStop) {
    // Fast blink
    digitalWrite(LED_PIN, (millis() / 100) % 2);
  } else if (millis() - lastMessageTime > 2000) {
    // No message for 2s - slow blink
    digitalWrite(LED_PIN, (millis() / 500) % 2);
  } else {
    // Connected - solid
    digitalWrite(LED_PIN, HIGH);
  }
}
