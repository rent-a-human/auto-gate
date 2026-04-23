#include <Stepper.h>

// Number of steps per revolution for your motor
// For 28BYJ-48 with internal gear reduction, it's typically 2048
// For a standard NEMA 17, it's 200
const int stepsPerRevolution = 2048; 

// Initialize the stepper library on pins 9 through 12:
// Connection: 
// Nano D9  -> IN1
// Nano D10 -> IN2
// Nano D11 -> IN3
// Nano D12 -> IN4
Stepper myStepper(stepsPerRevolution, 9, 11, 10, 12);

void setup() {
  // Set the speed at 15 rpm:
  myStepper.setSpeed(15);
  
  // Initialize the serial port:
  Serial.begin(115200);
  while (!Serial) {
    ; // wait for serial port to connect. Needed for native USB port only
  }
  
  Serial.println("--- Stepper Motor HW-095 Demo ---");
  Serial.println("Initialised. Starting movement loop...");
}

void loop() {
  // Step one revolution in one direction:
  Serial.println(">> Moving Clockwise...");
  myStepper.step(stepsPerRevolution);
  Serial.println("Movement CW Complete.");
  delay(1000);

  // Step one revolution in the other direction:
  Serial.println(">> Moving Counter-Clockwise...");
  myStepper.step(-stepsPerRevolution);
  Serial.println("Movement CCW Complete.");
  delay(1000);
}
