#ifndef BOARD_5016B_H
#define BOARD_5016B_H

#include <Arduino.h>
#include <Servo.h>
#include <Wire.h>

// FabLab-NKNU 5016B 智慧數控教具平台腳位定義
#define B5016_MOTOR_INA   2
#define B5016_MOTOR_INB   3
#define B5016_STRIP_PIN   4
#define B5016_STRIP_COUNT 8
#define B5016_DHT_PIN     5
#define B5016_SERVO_PIN   6
#define B5016_JOY_SW      7
#define B5016_BUZZER_PIN  8
#define B5016_MATRIX_CS   10
#define B5016_MATRIX_CLK  11
#define B5016_MATRIX_DIN  12
#define B5016_JOY_X       A0
#define B5016_JOY_Y       A1
#define B5016_TRIG_PIN    A2
#define B5016_ECHO_PIN    A3
#define B5016_HALL_PIN    A6

#define B5016_BH1750_ADDR 0x23
#define B5016_OLED_ADDR   0x3C

enum B5016Icon : uint8_t {
  B5016_ICON_SMILE = 0,
  B5016_ICON_HEART = 1,
  B5016_ICON_SAD   = 2,
  B5016_ICON_CHECK = 3,
  B5016_ICON_CROSS = 4,
  B5016_ICON_UP    = 5,
  B5016_ICON_DOWN  = 6,
  B5016_ICON_LEFT  = 7,
  B5016_ICON_RIGHT = 8,
  B5016_ICON_FULL  = 9
};

class Board5016B {
public:
  Board5016B();

  // 初始化板上所有模組
  void begin();

  // 減速馬達 (D2, D3~) : speed -255..255
  void motorRun(int speed);
  void motorStop();

  // 伺服馬達 (D6~) : angle 0..180
  void servoWrite(int angle);

  // 低電位觸發蜂鳴器 (D8)
  void buzzerSet(bool on);
  void buzzerTone(unsigned int freq, unsigned long durationMs);

  // WS2812B 8 顆 RGB 燈條 (D4)
  void stripSetPixel(int idx1Based, int r, int g, int b);
  void stripFill(int r, int g, int b);
  void stripClear();
  void stripShow();

  // MAX7219 8x8 LED 點矩陣 (DIN=D12, CS=D10, CLK=D11)
  void matrixClear();
  void matrixSetPixel(int row, int col, bool on);
  void matrixShowIcon(uint8_t iconId);
  void matrixSetBrightness(int level);

  // SSD1306 128x64 I2C OLED (A4/A5, 0x3C)
  void oledClear();
  void oledPrint(int row1Based, const char* text);
  void oledPrint(int row1Based, const String& text);
  void oledPrint(int row1Based, long value);
  void oledPrint(int row1Based, unsigned long value);
  void oledPrint(int row1Based, int value);
  void oledPrint(int row1Based, unsigned int value);
  void oledPrint(int row1Based, float value);
  void oledPrint(int row1Based, double value);
  void oledPrint(int row1Based, bool value);

  // 感測器
  float readUltrasonicCm();
  float readTemperatureC();
  float readHumidity();
  float readLightLux();
  int readHall();
  int readJoystickX();
  int readJoystickY();
  bool isJoystickPressed();

private:
  bool _initialized;
  bool _servoAttached;
  Servo _servo;
  uint8_t _pixels[B5016_STRIP_COUNT][3]; // GRB order
  uint8_t _matrixBuf[8];
  unsigned long _lastDhtMs;
  float _lastTemp;
  float _lastHumi;
  bool _dhtValid;
  bool _bh1750Ready;
  bool _oledReady;

  static void delayUsSafe(unsigned long us);
  uint32_t dhtExpectPulse(uint8_t level, uint32_t maxCycles);
  void matrixWriteReg(uint8_t reg, uint8_t val);
  void matrixFlush();
  void oledCmd(uint8_t cmd);
  void oledInit();
  void bh1750Init();
  bool readDhtRaw();
};

#endif
