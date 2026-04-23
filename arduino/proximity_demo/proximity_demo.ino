// Pin definitions for HC-SR04 Ultrasonic Sensor
const int TRIG_PIN = 5;
const int ECHO_PIN = 6;

void setup() {
  // Initialize serial communication:
  Serial.begin(115200);
  
  // Define pin modes:
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  Serial.println("--- Proximity Sensor HC-SR04 Demo ---");
  Serial.println("Initialised. Starting measurement loop...");
}

void loop() {
  long duration;
  float distance;

  // Clear the trigger pin:
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);

  // Send a 10 microsecond pulse to trigger the sensor:
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  // Read the echo pin (duration of the pulse in microseconds):
  duration = pulseIn(ECHO_PIN, HIGH);

  // Calculate the distance:
  // Speed of sound = 343 m/s = 0.0343 cm/us
  // distance = (duration * 0.0343) / 2
  distance = duration * 0.01715;

  // Print results to Serial Monitor:
  Serial.print("Distance: ");
  if (duration == 0) {
    Serial.println("Out of range / No sensor detected");
  } else {
    Serial.print(distance);
    Serial.println(" cm");
  }

  // Wait 100ms before next reading:
  delay(100);
}
