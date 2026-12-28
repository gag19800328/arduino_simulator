#include "Board5016B.h"

#if defined(__AVR__)
#include <avr/interrupt.h>
#include <avr/pgmspace.h>
#else
#ifndef PROGMEM
#define PROGMEM
#endif
#ifndef pgm_read_byte
#define pgm_read_byte(addr) (*(const uint8_t*)(addr))
#endif
#endif

// 10 組內建 8x8 點矩陣圖示（與前端 board5016BIcons.ts 對應）
static const uint8_t B5016_ICONS[10][8] PROGMEM = {
  // 0: SMILE
  {0x3C, 0x42, 0xA5, 0x81, 0xA5, 0x99, 0x42, 0x3C},
  // 1: HEART
  {0x00, 0x66, 0xFF, 0xFF, 0x7E, 0x3C, 0x18, 0x00},
  // 2: SAD
  {0x3C, 0x42, 0xA5, 0x81, 0x99, 0xA5, 0x42, 0x3C},
  // 3: CHECK
  {0x00, 0x01, 0x03, 0x86, 0xCC, 0x78, 0x30, 0x00},
  // 4: CROSS
  {0x81, 0x42, 0x24, 0x18, 0x18, 0x24, 0x42, 0x81},
  // 5: UP
  {0x18, 0x3C, 0x7E, 0xDB, 0x18, 0x18, 0x18, 0x18},
  // 6: DOWN
  {0x18, 0x18, 0x18, 0x18, 0xDB, 0x7E, 0x3C, 0x18},
  // 7: LEFT
  {0x10, 0x30, 0x60, 0xFF, 0xFF, 0x60, 0x30, 0x10},
  // 8: RIGHT
  {0x08, 0x0C, 0x06, 0xFF, 0xFF, 0x06, 0x0C, 0x08},
  // 9: FULL
  {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF},
};

// 輕量 5x7 ASCII 字型（32..126，存於 PROGMEM，節省 SRAM）
static const uint8_t B5016_FONT5X7[95][5] PROGMEM = {
  {0x00,0x00,0x00,0x00,0x00}, // ' '
  {0x00,0x00,0x5F,0x00,0x00}, // '!'
  {0x00,0x07,0x00,0x07,0x00}, // '"'
  {0x14,0x7F,0x14,0x7F,0x14}, // '#'
  {0x24,0x2A,0x7F,0x2A,0x12}, // '$'
  {0x23,0x13,0x08,0x64,0x62}, // '%'
  {0x36,0x49,0x55,0x22,0x50}, // '&'
  {0x00,0x05,0x03,0x00,0x00}, // '''
  {0x00,0x1C,0x22,0x41,0x00}, // '('
  {0x00,0x41,0x22,0x1C,0x00}, // ')'
  {0x14,0x08,0x3E,0x08,0x14}, // '*'
  {0x08,0x08,0x3E,0x08,0x08}, // '+'
  {0x00,0x50,0x30,0x00,0x00}, // ','
  {0x08,0x08,0x08,0x08,0x08}, // '-'
  {0x00,0x60,0x60,0x00,0x00}, // '.'
  {0x20,0x10,0x08,0x04,0x02}, // '/'
  {0x3E,0x51,0x49,0x45,0x3E}, // '0'
  {0x00,0x42,0x7F,0x40,0x00}, // '1'
  {0x42,0x61,0x51,0x49,0x46}, // '2'
  {0x21,0x41,0x45,0x4B,0x31}, // '3'
  {0x18,0x14,0x12,0x7F,0x10}, // '4'
  {0x27,0x45,0x45,0x45,0x39}, // '5'
  {0x3C,0x4A,0x49,0x49,0x30}, // '6'
  {0x01,0x71,0x09,0x05,0x03}, // '7'
  {0x36,0x49,0x49,0x49,0x36}, // '8'
  {0x06,0x49,0x49,0x29,0x1E}, // '9'
  {0x00,0x36,0x36,0x00,0x00}, // ':'
  {0x00,0x56,0x36,0x00,0x00}, // ';'
  {0x08,0x14,0x22,0x41,0x00}, // '<'
  {0x14,0x14,0x14,0x14,0x14}, // '='
  {0x00,0x41,0x22,0x14,0x08}, // '>'
  {0x02,0x01,0x51,0x09,0x06}, // '?'
  {0x32,0x49,0x79,0x41,0x3E}, // '@'
  {0x7E,0x11,0x11,0x11,0x7E}, // 'A'
  {0x7F,0x49,0x49,0x49,0x36}, // 'B'
  {0x3E,0x41,0x41,0x41,0x22}, // 'C'
  {0x7F,0x41,0x41,0x22,0x1C}, // 'D'
  {0x7F,0x49,0x49,0x49,0x41}, // 'E'
  {0x7F,0x09,0x09,0x09,0x01}, // 'F'
  {0x3E,0x41,0x49,0x49,0x7A}, // 'G'
  {0x7F,0x08,0x08,0x08,0x7F}, // 'H'
  {0x00,0x41,0x7F,0x41,0x00}, // 'I'
  {0x20,0x40,0x41,0x3F,0x01}, // 'J'
  {0x7F,0x08,0x14,0x22,0x41}, // 'K'
  {0x7F,0x40,0x40,0x40,0x40}, // 'L'
  {0x7F,0x02,0x0C,0x02,0x7F}, // 'M'
  {0x7F,0x04,0x08,0x10,0x7F}, // 'N'
  {0x3E,0x41,0x41,0x41,0x3E}, // 'O'
  {0x7F,0x09,0x09,0x09,0x06}, // 'P'
  {0x3E,0x41,0x51,0x21,0x5E}, // 'Q'
  {0x7F,0x09,0x19,0x29,0x46}, // 'R'
  {0x46,0x49,0x49,0x49,0x31}, // 'S'
  {0x01,0x01,0x7F,0x01,0x01}, // 'T'
  {0x3F,0x40,0x40,0x40,0x3F}, // 'U'
  {0x1F,0x20,0x40,0x20,0x1F}, // 'V'
  {0x3F,0x40,0x38,0x40,0x3F}, // 'W'
  {0x63,0x14,0x08,0x14,0x63}, // 'X'
  {0x07,0x08,0x70,0x08,0x07}, // 'Y'
  {0x61,0x51,0x49,0x45,0x43}, // 'Z'
  {0x00,0x7F,0x41,0x41,0x00}, // '['
  {0x02,0x04,0x08,0x10,0x20}, // '\'
  {0x00,0x41,0x41,0x7F,0x00}, // ']'
  {0x04,0x02,0x01,0x02,0x04}, // '^'
  {0x40,0x40,0x40,0x40,0x40}, // '_'
  {0x00,0x01,0x02,0x04,0x00}, // '`'
  {0x20,0x54,0x54,0x54,0x78}, // 'a'
  {0x7F,0x48,0x44,0x44,0x38}, // 'b'
  {0x38,0x44,0x44,0x44,0x20}, // 'c'
  {0x38,0x44,0x44,0x48,0x7F}, // 'd'
  {0x38,0x54,0x54,0x54,0x18}, // 'e'
  {0x08,0x7E,0x09,0x01,0x02}, // 'f'
  {0x0C,0x52,0x52,0x52,0x3E}, // 'g'
  {0x7F,0x08,0x04,0x04,0x78}, // 'h'
  {0x00,0x44,0x7D,0x40,0x00}, // 'i'
  {0x20,0x40,0x44,0x3D,0x00}, // 'j'
  {0x7F,0x10,0x28,0x44,0x00}, // 'k'
  {0x00,0x41,0x7F,0x40,0x00}, // 'l'
  {0x7C,0x04,0x18,0x04,0x78}, // 'm'
  {0x7C,0x08,0x04,0x04,0x78}, // 'n'
  {0x38,0x44,0x44,0x44,0x38}, // 'o'
  {0x7C,0x14,0x14,0x14,0x08}, // 'p'
  {0x08,0x14,0x14,0x18,0x7C}, // 'q'
  {0x7C,0x08,0x04,0x04,0x08}, // 'r'
  {0x48,0x54,0x54,0x54,0x20}, // 's'
  {0x04,0x3F,0x44,0x40,0x20}, // 't'
  {0x3C,0x40,0x40,0x20,0x7C}, // 'u'
  {0x1C,0x20,0x40,0x20,0x1C}, // 'v'
  {0x3C,0x40,0x30,0x40,0x3C}, // 'w'
  {0x44,0x28,0x10,0x28,0x44}, // 'x'
  {0x0C,0x50,0x50,0x50,0x3C}, // 'y'
  {0x44,0x64,0x54,0x4C,0x44}, // 'z'
  {0x00,0x08,0x36,0x41,0x00}, // '{'
  {0x00,0x00,0x7F,0x00,0x00}, // '|'
  {0x00,0x41,0x36,0x08,0x00}, // '}'
  {0x08,0x04,0x08,0x10,0x08}, // '~'
};

Board5016B::Board5016B()
    : _initialized(false),
      _servoAttached(false),
      _lastDhtMs(0),
      _lastTemp(0.0f),
      _lastHumi(0.0f),
      _dhtValid(false),
      _bh1750Ready(false),
      _oledReady(false) {
  memset(_pixels, 0, sizeof(_pixels));
  memset(_matrixBuf, 0, sizeof(_matrixBuf));
}

void Board5016B::begin() {
  if (_initialized) return;
  _initialized = true;

  // 減速馬達 (D2, D3)
  pinMode(B5016_MOTOR_INA, OUTPUT);
  pinMode(B5016_MOTOR_INB, OUTPUT);
  motorStop();

  // WS2812B 燈條 (D4)
  pinMode(B5016_STRIP_PIN, OUTPUT);
  digitalWrite(B5016_STRIP_PIN, LOW);
  stripClear();

  // 搖桿按鈕 (D7 內建上拉)
  pinMode(B5016_JOY_SW, INPUT_PULLUP);

  // 低電位觸發蜂鳴器 (D8 預設 HIGH 為靜音)
  pinMode(B5016_BUZZER_PIN, OUTPUT);
  digitalWrite(B5016_BUZZER_PIN, HIGH);

  // 超音波 (A2/A3)
  pinMode(B5016_TRIG_PIN, OUTPUT);
  pinMode(B5016_ECHO_PIN, INPUT);
  digitalWrite(B5016_TRIG_PIN, LOW);

  // MAX7219 8x8 點矩陣 (CS=D10, CLK=D11, DIN=D12)
  pinMode(B5016_MATRIX_CS, OUTPUT);
  pinMode(B5016_MATRIX_CLK, OUTPUT);
  pinMode(B5016_MATRIX_DIN, OUTPUT);
  digitalWrite(B5016_MATRIX_CS, HIGH);
  matrixWriteReg(0x09, 0x00); // decode mode: none
  matrixWriteReg(0x0A, 0x06); // intensity: medium
  matrixWriteReg(0x0B, 0x07); // scan limit: 8 rows
  matrixWriteReg(0x0C, 0x01); // shutdown: normal operation
  matrixWriteReg(0x0F, 0x00); // display test: off
  matrixClear();

  // I2C 匯流排 (BH1750 + SSD1306 OLED)
  Wire.begin();
  bh1750Init();
  oledInit();
}

// ==========================================
// 減速馬達 (L9110S: D2, D3~)
// ==========================================
void Board5016B::motorRun(int speed) {
  speed = constrain(speed, -255, 255);
  if (speed > 0) {
    digitalWrite(B5016_MOTOR_INA, LOW);
    analogWrite(B5016_MOTOR_INB, speed);
  } else if (speed < 0) {
    digitalWrite(B5016_MOTOR_INA, HIGH);
    analogWrite(B5016_MOTOR_INB, 255 - (-speed));
  } else {
    motorStop();
  }
}

void Board5016B::motorStop() {
  digitalWrite(B5016_MOTOR_INA, LOW);
  digitalWrite(B5016_MOTOR_INB, LOW);
}

// ==========================================
// 伺服馬達 (SG90: D6~)
// ==========================================
void Board5016B::servoWrite(int angle) {
  if (!_servoAttached) {
    _servo.attach(B5016_SERVO_PIN);
    _servoAttached = true;
  }
  _servo.write(constrain(angle, 0, 180));
}

// ==========================================
// 蜂鳴器 (低電位觸發: D8)
// ==========================================
void Board5016B::buzzerSet(bool on) {
  noTone(B5016_BUZZER_PIN);
  pinMode(B5016_BUZZER_PIN, OUTPUT);
  digitalWrite(B5016_BUZZER_PIN, on ? LOW : HIGH);
}

void Board5016B::buzzerTone(unsigned int freq, unsigned long durationMs) {
  if (freq == 0) {
    buzzerSet(false);
    return;
  }
  tone(B5016_BUZZER_PIN, freq, durationMs);
}

// ==========================================
// WS2812B 8 顆 RGB 燈條 (D4)
// ==========================================
void Board5016B::stripSetPixel(uint8_t idx1Based, uint8_t r, uint8_t g, uint8_t b) {
  if (idx1Based < 1 || idx1Based > B5016_STRIP_COUNT) return;
  uint8_t i = idx1Based - 1;
  _pixels[i][0] = g;
  _pixels[i][1] = r;
  _pixels[i][2] = b;
}

void Board5016B::stripFill(uint8_t r, uint8_t g, uint8_t b) {
  for (uint8_t i = 0; i < B5016_STRIP_COUNT; i++) {
    _pixels[i][0] = g;
    _pixels[i][1] = r;
    _pixels[i][2] = b;
  }
}

void Board5016B::stripClear() {
  memset(_pixels, 0, sizeof(_pixels));
  stripShow();
}

void Board5016B::stripShow() {
#if defined(__AVR_ATmega328P__) || defined(__AVR_ATmega328__) || defined(__AVR_ATmega168__)
  // D4 位於 PORTD bit 4，以 16MHz 精確時序輸出 GRB 位元流
  const uint8_t* ptr = &_pixels[0][0];
  uint16_t count = sizeof(_pixels);
  uint8_t hi = PORTD | (1 << 4);
  uint8_t lo = PORTD & ~(1 << 4);
  uint8_t b = 0;
  uint8_t bitCount = 0;

  noInterrupts();
  asm volatile(
    "head_%=:\n\t"
    "ld   %[byte], %a[ptr]+\n\t"
    "ldi  %[bit], 8\n\t"
    "loop_%=:\n\t"
    "out  %[port], %[hi]\n\t"
    "sbrs %[byte], 7\n\t"
    "out  %[port], %[lo]\n\t"
    "lsl  %[byte]\n\t"
    "rjmp .+0\n\t"
    "rjmp .+0\n\t"
    "rjmp .+0\n\t"
    "out  %[port], %[lo]\n\t"
    "rjmp .+0\n\t"
    "dec  %[bit]\n\t"
    "brne loop_%= \n\t"
    "sbiw %[cnt], 1\n\t"
    "brne head_%= \n\t"
    : [ptr] "+e" (ptr),
      [cnt] "+w" (count),
      [byte] "+r" (b),
      [bit] "+r" (bitCount)
    : [port] "I" (_SFR_IO_ADDR(PORTD)),
      [hi] "r" (hi),
      [lo] "r" (lo)
  );
  interrupts();
#else
  (void)_pixels;
#endif
  delayMicroseconds(60);
}

// ==========================================
// MAX7219 8x8 LED 點矩陣 (CS=D10, CLK=D11, DIN=D12)
// ==========================================
void Board5016B::matrixWriteReg(uint8_t reg, uint8_t val) {
  digitalWrite(B5016_MATRIX_CS, LOW);
  shiftOut(B5016_MATRIX_DIN, B5016_MATRIX_CLK, MSBFIRST, reg);
  shiftOut(B5016_MATRIX_DIN, B5016_MATRIX_CLK, MSBFIRST, val);
  digitalWrite(B5016_MATRIX_CS, HIGH);
}

void Board5016B::matrixFlush() {
  for (uint8_t row = 0; row < 8; row++) {
    matrixWriteReg(row + 1, _matrixBuf[row]);
  }
}

void Board5016B::matrixClear() {
  memset(_matrixBuf, 0, sizeof(_matrixBuf));
  matrixFlush();
}

void Board5016B::matrixSetPixel(uint8_t row, uint8_t col, bool on) {
  if (row >= 8 || col >= 8) return;
  uint8_t mask = (uint8_t)(0x80 >> col);
  if (on) {
    _matrixBuf[row] |= mask;
  } else {
    _matrixBuf[row] &= (uint8_t)(~mask);
  }
  matrixWriteReg(row + 1, _matrixBuf[row]);
}

void Board5016B::matrixShowIcon(uint8_t iconId) {
  if (iconId >= 10) iconId = 0;
  for (uint8_t row = 0; row < 8; row++) {
    _matrixBuf[row] = pgm_read_byte(&B5016_ICONS[iconId][row]);
  }
  matrixFlush();
}

void Board5016B::matrixSetBrightness(uint8_t level) {
  matrixWriteReg(0x0A, level > 15 ? 15 : level);
}

// ==========================================
// SSD1306 128x64 I2C OLED (A4/A5, 0x3C)
// ==========================================
void Board5016B::oledCmd(uint8_t cmd) {
  Wire.beginTransmission(B5016_OLED_ADDR);
  Wire.write(0x00);
  Wire.write(cmd);
  Wire.endTransmission();
}

void Board5016B::oledInit() {
  Wire.beginTransmission(B5016_OLED_ADDR);
  if (Wire.endTransmission() != 0) {
    _oledReady = false;
    return;
  }
  static const uint8_t initSeq[] PROGMEM = {
    0xAE,       // display off
    0xD5, 0x80, // clock divide
    0xA8, 0x3F, // multiplex 64
    0xD3, 0x00, // offset 0
    0x40,       // start line 0
    0x8D, 0x14, // charge pump on
    0x20, 0x02, // page addressing mode
    0xA1,       // segment remap
    0xC8,       // COM scan dec
    0xDA, 0x12, // COM pins
    0x81, 0xCF, // contrast
    0xD9, 0xF1, // pre-charge
    0xDB, 0x40, // VCOMH
    0xA4,       // resume RAM
    0xA6,       // normal display
    0xAF        // display on
  };
  for (uint8_t i = 0; i < sizeof(initSeq); i++) {
    oledCmd(pgm_read_byte(&initSeq[i]));
  }
  _oledReady = true;
  oledClear();
}

void Board5016B::oledClear() {
  if (!_oledReady) return;
  for (uint8_t page = 0; page < 8; page++) {
    oledCmd(0xB0 + page);
    oledCmd(0x00);
    oledCmd(0x10);
    for (uint8_t col = 0; col < 128; col += 16) {
      Wire.beginTransmission(B5016_OLED_ADDR);
      Wire.write(0x40);
      for (uint8_t k = 0; k < 16; k++) {
        Wire.write(0x00);
      }
      Wire.endTransmission();
    }
  }
}

void Board5016B::oledPrint(uint8_t row1Based, const char* text) {
  if (!_oledReady || !text) return;
  if (row1Based < 1) row1Based = 1;
  if (row1Based > 4) row1Based = 4;
  uint8_t page = (row1Based - 1) * 2; // 4 行對應第 0, 2, 4, 6 頁

  oledCmd(0xB0 + page);
  oledCmd(0x00);
  oledCmd(0x10);

  // 每行最多顯示 21 個 6px 字元（21 * 6 = 126px <= 128px）
  uint8_t colUsed = 0;
  for (uint8_t ci = 0; ci < 21; ci++) {
    char c = *text ? *text++ : ' ';
    if (c < 32 || c > 126) c = '?';
    uint8_t idx = (uint8_t)(c - 32);

    Wire.beginTransmission(B5016_OLED_ADDR);
    Wire.write(0x40);
    for (uint8_t k = 0; k < 5; k++) {
      Wire.write(pgm_read_byte(&B5016_FONT5X7[idx][k]));
    }
    Wire.write(0x00);
    Wire.endTransmission();
    colUsed += 6;
  }
  // 清除行尾剩餘 2 像素
  if (colUsed < 128) {
    Wire.beginTransmission(B5016_OLED_ADDR);
    Wire.write(0x40);
    for (uint8_t k = colUsed; k < 128; k++) Wire.write(0x00);
    Wire.endTransmission();
  }
}

void Board5016B::oledPrint(uint8_t row1Based, const String& text) {
  oledPrint(row1Based, text.c_str());
}

void Board5016B::oledPrint(uint8_t row1Based, long value) {
  char buf[16];
  ltoa(value, buf, 10);
  oledPrint(row1Based, buf);
}

void Board5016B::oledPrint(uint8_t row1Based, int value) {
  oledPrint(row1Based, (long)value);
}

void Board5016B::oledPrint(uint8_t row1Based, double value) {
  char buf[18];
  dtostrf(value, 0, 1, buf);
  oledPrint(row1Based, buf);
}

// ==========================================
// 光照度感測器 GY-30 / BH1750 (I2C 0x23)
// ==========================================
void Board5016B::bh1750Init() {
  Wire.beginTransmission(B5016_BH1750_ADDR);
  Wire.write(0x01); // Power on
  if (Wire.endTransmission() != 0) {
    _bh1750Ready = false;
    return;
  }
  Wire.beginTransmission(B5016_BH1750_ADDR);
  Wire.write(0x10); // Continuous High-Res Mode (1 lux resolution)
  _bh1750Ready = (Wire.endTransmission() == 0);
}

float Board5016B::readLightLux() {
  if (!_bh1750Ready) bh1750Init();
  if (!_bh1750Ready) return -1.0f;
  if (Wire.requestFrom((uint8_t)B5016_BH1750_ADDR, (uint8_t)2) == 2) {
    uint16_t raw = ((uint16_t)Wire.read() << 8) | Wire.read();
    return raw / 1.2f;
  }
  return -1.0f;
}

// ==========================================
// 超音波感測器 HC-SR04 (TRIG=A2, ECHO=A3)
// ==========================================
float Board5016B::readUltrasonicCm() {
  digitalWrite(B5016_TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(B5016_TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(B5016_TRIG_PIN, LOW);
  unsigned long duration = pulseIn(B5016_ECHO_PIN, HIGH, 30000UL);
  if (duration == 0) return -1.0f;
  return duration * 0.0343f / 2.0f;
}

// ==========================================
// 溫濕度感測器 DHT11 (D5~)
// ==========================================
bool Board5016B::readDhtRaw() {
  unsigned long now = millis();
  if (_dhtValid && (now - _lastDhtMs < 1000UL)) {
    return true;
  }
  _lastDhtMs = now;

  uint8_t data[5] = {0, 0, 0, 0, 0};

  pinMode(B5016_DHT_PIN, OUTPUT);
  digitalWrite(B5016_DHT_PIN, LOW);
  delay(20);
  digitalWrite(B5016_DHT_PIN, HIGH);
  delayMicroseconds(40);
  pinMode(B5016_DHT_PIN, INPUT_PULLUP);

  auto waitLevel = [](uint8_t level, unsigned long timeoutUs) -> unsigned long {
    unsigned long start = micros();
    while (digitalRead(B5016_DHT_PIN) != level) {
      if ((micros() - start) > timeoutUs) return 0;
    }
    return micros() - start;
  };

  if (!waitLevel(LOW, 120)) return false;
  if (!waitLevel(HIGH, 120)) return false;
  if (!waitLevel(LOW, 120)) return false;

  noInterrupts();
  for (uint8_t i = 0; i < 40; i++) {
    unsigned long lowStart = micros();
    while (digitalRead(B5016_DHT_PIN) == LOW) {
      if ((micros() - lowStart) > 100) {
        interrupts();
        return false;
      }
    }
    unsigned long highStart = micros();
    while (digitalRead(B5016_DHT_PIN) == HIGH) {
      if ((micros() - highStart) > 120) {
        interrupts();
        return false;
      }
    }
    unsigned long highDur = micros() - highStart;
    data[i / 8] <<= 1;
    if (highDur > 40) {
      data[i / 8] |= 1;
    }
  }
  interrupts();

  uint8_t checksum = (uint8_t)(data[0] + data[1] + data[2] + data[3]);
  if (data[4] != checksum) return false;

  _lastHumi = data[0] + data[1] * 0.1f;
  _lastTemp = data[2] + data[3] * 0.1f;
  _dhtValid = true;
  return true;
}

float Board5016B::readTemperatureC() {
  if (readDhtRaw() || _dhtValid) return _lastTemp;
  return -1.0f;
}

float Board5016B::readHumidity() {
  if (readDhtRaw() || _dhtValid) return _lastHumi;
  return -1.0f;
}

// ==========================================
// 霍爾感測器 (A6) 與 搖桿 (D7, A0, A1)
// ==========================================
int Board5016B::readHall() {
  return analogRead(B5016_HALL_PIN);
}

int Board5016B::readJoystickX() {
  return analogRead(B5016_JOY_X);
}

int Board5016B::readJoystickY() {
  return analogRead(B5016_JOY_Y);
}

bool Board5016B::isJoystickPressed() {
  return digitalRead(B5016_JOY_SW) == LOW;
}
