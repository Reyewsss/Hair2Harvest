#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <math.h>

// =====================================================
// HAIRC2HARVEST
// ESP32 + 7-in-1 RS485 NPK SENSOR
// Themed Wi-Fi portal, network scan dropdown, password
// show/hide toggle, saved credentials (auto-reconnect),
// 24-hour upload interval.
// =====================================================

// Wi-Fi setup hotspot
const char* AP_SSID = "ESP32-Setup";
const char* AP_PASSWORD = "12345678";

// Backend credentials
const char* API_URL = "https://hair2-harvest-7q8q.vercel.app/api/sensor-data";
const char* API_HOST = "hair2-harvest-7q8q.vercel.app";
const char* DEVICE_API_KEY = "hair2harvest-device-api-key";
const char* DEVICE_ID = "ESP32-001";

// Automatic-direction TTL-to-RS485 converter
// ESP32 GPIO16 (RX2) <- converter RXD
// ESP32 GPIO17 (TX2) -> converter TXD
// No DE/RE pins required.
static const int RS485_RX_PIN = 16;
static const int RS485_TX_PIN = 17;

static const uint32_t MODBUS_BAUD = 4800;
static const uint8_t MODBUS_SLAVE_ID = 1;

// Sensor registers: 0x0000 through 0x0006
static const uint16_t SENSOR_START_REGISTER = 0x0000;
static const uint16_t SENSOR_REGISTER_COUNT = 7;

// MQ-137 ammonia sensor (analog output, ADC1 pin required for Wi-Fi use)
// AOUT goes through a voltage detection module (resistive divider).
// Common 0-25V module: 30k/7.5k divider, so Vout = Vin * 7.5 / 37.5 = Vin / 5.
// With 5V at AOUT the module outputs 1V, which is safe for the ESP32 ADC.
// If you use another module, measure Vout for a known Vin and set:
// MQ137_DIVIDER_RATIO = Vin / Vout.
static const int MQ137_ANALOG_PIN = 34;
static const float MQ137_VC = 5.0f;
static const float MQ137_RL_KOHM = 47.0f;
static const float MQ137_DIVIDER_RATIO = 5.0f;
static const float MQ137_CLEAN_AIR_RATIO = 3.6f;
static const float MQ137_CURVE_M = -0.263f;
static const float MQ137_CURVE_B = 0.42f;
static const float MQ137_DEFAULT_R0_KOHM = 30.0f;
static const float MQ137_MAX_PPM = 1000.0f;
static const uint8_t MQ137_SAMPLE_COUNT = 16;
static const unsigned long MQ137_SAMPLE_INTERVAL_MS = 2000;
static const unsigned long MQ137_LOG_INTERVAL_MS = 60000;
static const unsigned long MQ137_WARMUP_MS = 300000UL;  // 5 min; datasheet recommends 24-48 h preheat

// Timing
const unsigned long SEND_INTERVAL_MS = 86400000UL;       // 24 hours
const unsigned long WIFI_TIMEOUT_MS = 15000;
const unsigned long MODBUS_TIMEOUT_MS = 2000;
const unsigned long RECONNECT_INTERVAL_MS = 30000;       // retry saved Wi-Fi every 30 s

// true  = take one reading right after Wi-Fi connects, then every 24 hours
// false = first reading happens 24 hours after boot
const bool READ_IMMEDIATELY_AFTER_WIFI = true;

// Web server
WebServer server(80);
DNSServer dnsServer;
HardwareSerial RS485(2);
Preferences prefs;

const byte DNS_PORT = 53;

// Wi-Fi state
bool connecting = false;
bool autoReconnect = false;       // true when the attempt uses saved credentials
bool wifiWasConnected = false;
bool firstUploadAttempted = false;

unsigned long connectionStartTime = 0;
unsigned long lastSendTime = 0;
unsigned long lastReconnectAttempt = 0;

String attemptedSSID = "";
String connectionMessage = "";

// Credentials typed in the portal (saved only after a successful connection)
String pendingSSID = "";
String pendingPassword = "";

// Credentials loaded from flash
String savedSSID = "";
String savedPassword = "";

// =====================================================
// NETWORK SCAN RESULTS
// =====================================================

struct NetInfo {
  String ssid;
  int32_t rssi;
  bool open;
};

const int MAX_NETWORKS = 20;
NetInfo networks[MAX_NETWORKS];
int networkCount = 0;

bool scanning = false;
bool hasScanned = false;

// =====================================================
// SENSOR DATA
// =====================================================

struct SoilReadings {
  float moisture = NAN;
  float temperatureC = NAN;
  uint16_t conductivity = 0;
  float pH = NAN;

  uint16_t nitrogenRegister = 0;
  uint16_t phosphorusRegister = 0;
  uint16_t potassiumRegister = 0;

  bool valid = false;
  unsigned long lastReadMs = 0;
} soil;

struct AmmoniaReadings {
  float adcMilliVolts = NAN;
  float vrl = NAN;
  float rsKOhm = NAN;
  float r0KOhm = MQ137_DEFAULT_R0_KOHM;
  float ppm = NAN;

  bool valid = false;
  bool calibrated = false;
  bool warmingUp = true;

  unsigned long lastReadMs = 0;
  unsigned long lastLogMs = 0;
} ammonia;

// =====================================================
// HTML HELPERS
// =====================================================

String htmlEscape(const String& in) {
  String out;
  out.reserve(in.length() + 8);

  for (size_t i = 0; i < in.length(); i++) {
    char c = in[i];

    switch (c) {
      case '&':  out += "&amp;";  break;
      case '<':  out += "&lt;";   break;
      case '>':  out += "&gt;";   break;
      case '"':  out += "&quot;"; break;
      case '\'': out += "&#39;";  break;
      default:   out += c;        break;
    }
  }

  return out;
}

// =====================================================
// THEME (converted from oklch to hex for phone browsers)
// =====================================================

const char* PORTAL_CSS = R"rawliteral(
:root{
--background:#ffffff;--foreground:#0a0a0a;
--card:#ffffff;--card-foreground:#0a0a0a;
--primary:#171717;--primary-foreground:#fafafa;
--secondary:#f5f5f5;--secondary-foreground:#171717;
--muted:#f5f5f5;--muted-foreground:#737373;
--accent:#f5f5f5;--accent-foreground:#171717;
--destructive:#e7000b;
--border:#e5e5e5;--input:#e5e5e5;--ring:#a1a1a1;
--radius:10px;
}
*{box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
background:var(--secondary);color:var(--foreground);margin:0;padding:20px;line-height:1.5}
.card{max-width:420px;margin:32px auto;background:var(--card);color:var(--card-foreground);
border:1px solid var(--border);border-radius:14px;padding:24px;box-shadow:0 1px 2px rgba(0,0,0,.05)}
h2{margin:0 0 4px;font-size:20px;font-weight:600;letter-spacing:-.01em}
h3{margin:20px 0 4px;font-size:16px;font-weight:600}
p.sub{color:var(--muted-foreground);font-size:14px;margin:0 0 16px}
label{display:block;font-size:14px;font-weight:500;margin:14px 0 6px}
input,select{width:100%;height:40px;padding:0 12px;border:1px solid var(--input);
border-radius:var(--radius);background:var(--background);color:var(--foreground);font-size:15px}
input:focus,select:focus{outline:none;border-color:var(--ring);box-shadow:0 0 0 3px rgba(161,161,161,.35)}
button{display:block;width:100%;height:40px;margin-top:16px;padding:0;border:0;
border-radius:var(--radius);background:var(--primary);color:var(--primary-foreground);
font-size:15px;font-weight:500;cursor:pointer}
button.destructive{background:var(--destructive);color:#fff}
a.link{display:block;text-align:center;color:var(--muted-foreground);font-size:13px;margin-top:12px;text-decoration:none}
.alert{border:1px solid var(--destructive);color:var(--destructive);border-radius:var(--radius);
padding:10px 12px;font-size:14px;margin-bottom:12px}
.row{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid var(--border);font-size:14px}
.row span:first-child{color:var(--muted-foreground)}
.badge{display:inline-block;padding:1px 10px;border-radius:999px;font-size:12px;font-weight:500;
background:var(--secondary);border:1px solid var(--border)}
.badge.ok{background:var(--primary);color:var(--primary-foreground);border-color:var(--primary)}
.muted{color:var(--muted-foreground);font-size:12px;margin-top:10px}
.center{text-align:center}
.spinner{width:28px;height:28px;margin:16px auto;border:3px solid var(--border);
border-top-color:var(--primary);border-radius:50%;animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.pw-wrap{position:relative}
.pw-wrap input{padding-right:68px}
button.pw-toggle{position:absolute;right:6px;top:50%;transform:translateY(-50%);
width:auto;height:28px;margin:0;padding:0 10px;background:transparent;
color:var(--muted-foreground);font-size:13px;font-weight:500;border-radius:6px}
button.pw-toggle:active{background:var(--secondary)}
)rawliteral";

String pageHead(const String& title, const String& extraHead = "") {
  String h = "<!DOCTYPE html><html><head><meta charset=\"UTF-8\">"
             "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">";
  h += extraHead;
  h += "<title>" + title + "</title><style>";
  h += PORTAL_CSS;
  h += "</style></head><body><div class=\"card\">";
  return h;
}

const char* PAGE_FOOT = "</div></body></html>";

String connectingPageHTML() {
  String h = pageHead("Connecting", "<meta http-equiv=\"refresh\" content=\"2;url=/result\">");
  h += "<div class=\"center\"><h2>Connecting to Wi-Fi...</h2>"
       "<div class=\"spinner\"></div>"
       "<p class=\"sub\">Please wait a few seconds.</p>"
       "<a class=\"link\" href=\"/result\">Check status</a></div>";
  h += PAGE_FOOT;
  return h;
}

String scanningPageHTML() {
  String h = pageHead("Scanning", "<meta http-equiv=\"refresh\" content=\"3;url=/\">");
  h += "<div class=\"center\"><h2>Scanning for networks...</h2>"
       "<div class=\"spinner\"></div>"
       "<p class=\"sub\">This page will refresh automatically.</p></div>";
  h += PAGE_FOOT;
  return h;
}

// =====================================================
// WI-FI SCANNING
// =====================================================

void startScan() {
  if (scanning || connecting) return;

  WiFi.scanDelete();
  WiFi.scanNetworks(true, false);  // async, skip hidden networks

  scanning = true;

  Serial.println("Scanning for Wi-Fi networks...");
}

void updateScan() {
  if (!scanning) return;

  int n = WiFi.scanComplete();

  if (n == WIFI_SCAN_RUNNING) return;

  scanning = false;
  hasScanned = true;

  if (n < 0) {
    Serial.println("Wi-Fi scan failed.");
    networkCount = 0;
    return;
  }

  networkCount = 0;

  for (int i = 0; i < n; i++) {
    String s = WiFi.SSID(i);

    if (!s.length()) continue;

    int32_t r = WiFi.RSSI(i);
    bool open = (WiFi.encryptionType(i) == WIFI_AUTH_OPEN);

    // Same network name may appear several times (multiple routers/bands);
    // keep only the strongest.
    int found = -1;

    for (int j = 0; j < networkCount; j++) {
      if (networks[j].ssid == s) {
        found = j;
        break;
      }
    }

    if (found >= 0) {
      if (r > networks[found].rssi) {
        networks[found].rssi = r;
        networks[found].open = open;
      }
    } else if (networkCount < MAX_NETWORKS) {
      networks[networkCount].ssid = s;
      networks[networkCount].rssi = r;
      networks[networkCount].open = open;
      networkCount++;
    }
  }

  // Sort strongest signal first (insertion sort)
  for (int i = 1; i < networkCount; i++) {
    NetInfo key = networks[i];
    int j = i - 1;

    while (j >= 0 && networks[j].rssi < key.rssi) {
      networks[j + 1] = networks[j];
      j--;
    }

    networks[j + 1] = key;
  }

  WiFi.scanDelete();

  Serial.printf("Scan complete: %d network(s) found.\n", networkCount);
}

// =====================================================
// SAVED WI-FI CREDENTIALS (FLASH STORAGE)
// =====================================================

void loadSavedWiFi() {
  prefs.begin("wifi", true);  // read-only
  savedSSID = prefs.getString("ssid", "");
  savedPassword = prefs.getString("pass", "");
  prefs.end();

  if (savedSSID.length()) {
    Serial.printf("Saved Wi-Fi found: %s\n", savedSSID.c_str());
  } else {
    Serial.println("No saved Wi-Fi credentials.");
  }
}

void saveWiFi(const String& ssid, const String& password) {
  prefs.begin("wifi", false);  // read-write
  prefs.putString("ssid", ssid);
  prefs.putString("pass", password);
  prefs.end();

  savedSSID = ssid;
  savedPassword = password;

  Serial.printf("Wi-Fi credentials saved: %s\n", ssid.c_str());
}

void clearSavedWiFi() {
  prefs.begin("wifi", false);
  prefs.clear();
  prefs.end();

  savedSSID = "";
  savedPassword = "";

  Serial.println("Saved Wi-Fi credentials erased.");
}

// =====================================================
// START A WI-FI CONNECTION ATTEMPT
// =====================================================

void startConnection(const String& ssid, const String& password, bool useSaved) {
  // A running scan would block the connection attempt.
  if (scanning) {
    WiFi.scanDelete();
    scanning = false;
  }

  attemptedSSID = ssid;
  autoReconnect = useSaved;
  wifiWasConnected = false;

  WiFi.mode(WIFI_AP_STA);
  WiFi.disconnect(false, false);

  delay(100);

  WiFi.begin(ssid.c_str(), password.c_str());

  connecting = true;
  connectionStartTime = millis();
  lastReconnectAttempt = millis();

  Serial.printf(
    "Connecting to Wi-Fi \"%s\" (%s)...\n",
    ssid.c_str(),
    useSaved ? "saved credentials" : "portal input"
  );
}

// =====================================================
// MODBUS CRC16
// =====================================================

uint16_t modbusCRC16(const uint8_t* data, size_t length) {
  uint16_t crc = 0xFFFF;

  for (size_t pos = 0; pos < length; pos++) {
    crc ^= (uint16_t)data[pos];

    for (uint8_t i = 0; i < 8; i++) {
      if (crc & 0x0001) {
        crc >>= 1;
        crc ^= 0xA001;
      } else {
        crc >>= 1;
      }
    }
  }

  return crc;
}

// =====================================================
// MODBUS HOLDING REGISTER READ
// =====================================================

bool readHoldingRegisters(
  uint8_t slave,
  uint16_t startAddress,
  uint16_t quantity,
  uint16_t* values
) {
  if (quantity == 0 || quantity > 20) {
    return false;
  }

  uint8_t request[8];

  request[0] = slave;
  request[1] = 0x03;
  request[2] = highByte(startAddress);
  request[3] = lowByte(startAddress);
  request[4] = highByte(quantity);
  request[5] = lowByte(quantity);

  uint16_t crc = modbusCRC16(request, 6);

  request[6] = lowByte(crc);
  request[7] = highByte(crc);

  while (RS485.available()) {
    RS485.read();
  }

  Serial.printf(
    "Sending Modbus request: slave=%u, function=0x03, start=0x%04X, quantity=%u\n",
    slave,
    startAddress,
    quantity
  );

  RS485.write(request, sizeof(request));
  RS485.flush();

  const size_t expectedLength = 5 + (quantity * 2);

  uint8_t response[64];
  size_t received = 0;

  unsigned long started = millis();
  unsigned long lastByteAt = started;

  while (
    millis() - started < MODBUS_TIMEOUT_MS &&
    received < sizeof(response)
  ) {
    while (RS485.available() && received < sizeof(response)) {
      response[received++] = (uint8_t)RS485.read();
      lastByteAt = millis();
    }

    if (received >= expectedLength) {
      break;
    }

    if (received > 0 && millis() - lastByteAt >= 50) {
      break;
    }

    delay(1);
  }

  Serial.printf(
    "Received %u byte(s); expected normal response: %u bytes\n",
    (unsigned)received,
    (unsigned)expectedLength
  );

  if (received > 0) {
    Serial.print("Raw response bytes: ");

    for (size_t i = 0; i < received; i++) {
      if (response[i] < 0x10) Serial.print('0');

      Serial.print(response[i], HEX);
      Serial.print(' ');
    }

    Serial.println();
  }

  // Modbus exception response
  if (
    received == 5 &&
    response[0] == slave &&
    response[1] == 0x83
  ) {
    Serial.printf(
      "Modbus exception response. Exception code: 0x%02X\n",
      response[2]
    );

    uint16_t exceptionCRC =
      (uint16_t)response[3] |
      ((uint16_t)response[4] << 8);

    if (modbusCRC16(response, 3) != exceptionCRC) {
      Serial.println("Exception response CRC is invalid.");
    }

    return false;
  }

  if (received != expectedLength) {
    Serial.printf(
      "Modbus timeout/length error: received %u of %u bytes\n",
      (unsigned)received,
      (unsigned)expectedLength
    );

    return false;
  }

  if (
    response[0] != slave ||
    response[1] != 0x03 ||
    response[2] != quantity * 2
  ) {
    Serial.println("Modbus response header/byte-count mismatch.");
    return false;
  }

  uint16_t receivedCRC =
    (uint16_t)response[received - 2] |
    ((uint16_t)response[received - 1] << 8);

  uint16_t calculatedCRC =
    modbusCRC16(response, received - 2);

  if (receivedCRC != calculatedCRC) {
    Serial.println("Modbus CRC error. Check A/B wiring and signal quality.");
    return false;
  }

  Serial.print("Raw Modbus response: ");

  for (size_t i = 0; i < received; i++) {
    if (response[i] < 0x10) Serial.print('0');

    Serial.print(response[i], HEX);
    Serial.print(' ');
  }

  Serial.println();

  for (uint16_t i = 0; i < quantity; i++) {
    size_t index = 3 + (i * 2);

    values[i] =
      ((uint16_t)response[index] << 8) |
      response[index + 1];
  }

  return true;
}

// =====================================================
// SENSOR READING
// =====================================================

bool readSoilSensor() {
  uint16_t registers[SENSOR_REGISTER_COUNT];

  if (
    !readHoldingRegisters(
      MODBUS_SLAVE_ID,
      SENSOR_START_REGISTER,
      SENSOR_REGISTER_COUNT,
      registers
    )
  ) {
    soil.valid = false;

    Serial.println("NPK read failed. No new values will be uploaded.");

    return false;
  }

  // Provisional decoding based on the previously discussed
  // register layout. Verify actual NPK register behavior
  // against the sensor manual.

  soil.moisture = registers[0] / 10.0f;

  soil.temperatureC =
    (int16_t)registers[1] / 10.0f;

  soil.conductivity = registers[2];

  soil.pH = registers[3] / 10.0f;

  soil.nitrogenRegister = registers[4];
  soil.phosphorusRegister = registers[5];
  soil.potassiumRegister = registers[6];

  soil.valid = true;
  soil.lastReadMs = millis();

  Serial.println("\n--- RAW REGISTER VALUES ---");

  for (uint8_t i = 0; i < SENSOR_REGISTER_COUNT; i++) {
    Serial.printf(
      "Register %u (0x%04X): %u / 0x%04X\n",
      i,
      SENSOR_START_REGISTER + i,
      registers[i],
      registers[i]
    );
  }

  Serial.println("\n--- DECODED SENSOR VALUES ---");

  Serial.printf("Moisture: %.1f %%\n", soil.moisture);
  Serial.printf("Temperature: %.1f C\n", soil.temperatureC);
  Serial.printf("EC: %u\n", soil.conductivity);
  Serial.printf("pH: %.1f\n", soil.pH);

  Serial.printf("N register: %u\n", soil.nitrogenRegister);
  Serial.printf("P register: %u\n", soil.phosphorusRegister);
  Serial.printf("K register: %u\n", soil.potassiumRegister);

  return true;
}

// =====================================================
// MQ-137 AMMONIA SENSOR
// =====================================================

void loadAmmoniaCalibration() {
  prefs.begin("mq137", true);
  float r0 = prefs.getFloat("r0", 0.0f);
  prefs.end();

  if (r0 > 1.0f) {
    ammonia.r0KOhm = r0;
    ammonia.calibrated = true;

    Serial.printf("MQ-137 loaded saved R0: %.2f kOhm\n", r0);
  } else {
    ammonia.r0KOhm = MQ137_DEFAULT_R0_KOHM;
    ammonia.calibrated = false;

    Serial.printf(
      "MQ-137 using default R0: %.2f kOhm. Send 'c' in Serial Monitor "
      "in clean air to calibrate.\n",
      ammonia.r0KOhm
    );
  }
}

void saveAmmoniaCalibration(float r0KOhm) {
  prefs.begin("mq137", false);
  prefs.putFloat("r0", r0KOhm);
  prefs.end();

  ammonia.r0KOhm = r0KOhm;
  ammonia.calibrated = true;
}

bool sampleAmmoniaSensor() {
  float sumMilliVolts = 0.0f;

  for (uint8_t i = 0; i < MQ137_SAMPLE_COUNT; i++) {
    sumMilliVolts += analogReadMilliVolts(MQ137_ANALOG_PIN);
    delay(1);
  }

  float adcMilliVolts = sumMilliVolts / MQ137_SAMPLE_COUNT;

  ammonia.adcMilliVolts = adcMilliVolts;
  ammonia.vrl = (adcMilliVolts / 1000.0f) * MQ137_DIVIDER_RATIO;

  if (ammonia.vrl <= 0.01f || ammonia.vrl >= MQ137_VC) {
    ammonia.rsKOhm = NAN;
    ammonia.valid = false;

    return false;
  }

  float rs = ((MQ137_VC / ammonia.vrl) - 1.0f) * MQ137_RL_KOHM;

  if (!isfinite(rs) || rs <= 0.0f) {
    ammonia.rsKOhm = NAN;
    ammonia.valid = false;

    return false;
  }

  ammonia.rsKOhm = rs;

  return true;
}

void computeAmmoniaPpm() {
  if (
    !isfinite(ammonia.rsKOhm) ||
    !isfinite(ammonia.r0KOhm) ||
    ammonia.r0KOhm <= 0.0f
  ) {
    ammonia.valid = false;

    return;
  }

  float ratio = ammonia.rsKOhm / ammonia.r0KOhm;

  if (!isfinite(ratio) || ratio <= 0.0f) {
    ammonia.valid = false;

    return;
  }

  float exponent =
    (log10f(ratio) - MQ137_CURVE_B) / MQ137_CURVE_M;

  float ppm = powf(10.0f, exponent);

  if (!isfinite(ppm)) {
    ammonia.valid = false;

    return;
  }

  if (ppm < 0.0f) ppm = 0.0f;
  if (ppm > MQ137_MAX_PPM) ppm = MQ137_MAX_PPM;

  ammonia.ppm = ppm;
  ammonia.valid = true;
}

bool readAmmoniaSensor() {
  unsigned long now = millis();

  ammonia.lastReadMs = now;
  ammonia.warmingUp = now < MQ137_WARMUP_MS;

  if (!sampleAmmoniaSensor()) {
    Serial.printf(
      "MQ-137 read failed: ADC %.1f mV, VRL %.3f V (Rs %.2f kOhm)\n",
      ammonia.adcMilliVolts,
      ammonia.vrl,
      ammonia.rsKOhm
    );

    return false;
  }

  computeAmmoniaPpm();

  if (
    now - ammonia.lastLogMs >= MQ137_LOG_INTERVAL_MS ||
    ammonia.lastLogMs == 0
  ) {
    ammonia.lastLogMs = now;

    Serial.printf(
      "MQ-137: VRL=%.3f V, Rs=%.2f kOhm, R0=%.2f kOhm, ratio=%.2f, "
      "NH3=%.1f ppm%s\n",
      ammonia.vrl,
      ammonia.rsKOhm,
      ammonia.r0KOhm,
      ammonia.rsKOhm / ammonia.r0KOhm,
      ammonia.ppm,
      ammonia.warmingUp ? " (warming up)" : ""
    );
  }

  return ammonia.valid;
}

void updateAmmoniaSensor() {
  unsigned long now = millis();

  if (
    ammonia.lastReadMs != 0 &&
    now - ammonia.lastReadMs < MQ137_SAMPLE_INTERVAL_MS
  ) {
    return;
  }

  readAmmoniaSensor();
}

void calibrateAmmoniaR0() {
  if (!sampleAmmoniaSensor()) {
    Serial.println(
      "MQ-137 calibration failed: no valid sensor resistance reading."
    );

    return;
  }

  float r0 = ammonia.rsKOhm / MQ137_CLEAN_AIR_RATIO;

  saveAmmoniaCalibration(r0);
  computeAmmoniaPpm();

  Serial.printf(
    "MQ-137 calibrated in clean air: Rs=%.2f kOhm, R0=%.2f kOhm\n",
    ammonia.rsKOhm,
    ammonia.r0KOhm
  );

  if (millis() < MQ137_WARMUP_MS) {
    Serial.println(
      "NOTE: Sensor is still warming up; recalibrate after warm-up "
      "for best accuracy."
    );
  }
}

void handleSerialCommands() {
  while (Serial.available()) {
    char c = (char)Serial.read();

    if (c == 'c' || c == 'C') {
      calibrateAmmoniaR0();
    }
  }
}

// =====================================================
// SENSOR VALIDATION
// =====================================================

bool validateSoilReadings() {
  bool valid =
    isfinite(soil.temperatureC) &&
    isfinite(soil.moisture) &&
    isfinite((float)soil.conductivity) &&
    isfinite(soil.pH);

  if (!valid) {
    Serial.println("\nERROR: Invalid sensor reading detected.");

    Serial.printf("Temperature: %.2f\n", soil.temperatureC);
    Serial.printf("Moisture: %.2f\n", soil.moisture);
    Serial.printf("EC: %u\n", soil.conductivity);
    Serial.printf("pH: %.2f\n", soil.pH);

    Serial.println("Upload skipped because one or more values are not finite.");

    return false;
  }

  return true;
}

// =====================================================
// WI-FI SETUP PAGE
// =====================================================

String getWiFiForm(String message = "") {
  String html = pageHead("ESP32 Wi-Fi Setup");

  html += "<h2>Wi-Fi Setup</h2>";
  html += "<p class=\"sub\">Connect your ESP32 to your Wi-Fi network.</p>";

  if (message.length()) {
    html += "<div class=\"alert\">" + htmlEscape(message) + "</div>";
  }

  html += "<form action=\"/connect\" method=\"POST\">";
  html += "<label>Wi-Fi Network</label>";

  if (networkCount > 0) {
    html += "<select name=\"ssid_select\" id=\"ssid_select\" onchange=\"toggleManual()\">";

    for (int i = 0; i < networkCount; i++) {
      String quality;

      if (networks[i].rssi > -60) quality = "Strong";
      else if (networks[i].rssi > -75) quality = "Good";
      else quality = "Weak";

      String label = htmlEscape(networks[i].ssid) + " (" + quality;

      if (networks[i].open) label += ", open";

      label += ")";

      html += "<option value=\"" + htmlEscape(networks[i].ssid) + "\">" + label + "</option>";
    }

    html += "<option value=\"__other__\">Other / hidden network...</option>";
    html += "</select>";
    html += "<div id=\"manual\" style=\"display:none\">";
  } else {
    html += "<p class=\"muted\">No networks found. Type the name below, or tap Rescan.</p>";
    html += "<div id=\"manual\" style=\"display:block\">";
  }

  html += "<input type=\"text\" name=\"ssid_manual\" placeholder=\"Enter Wi-Fi name\" style=\"margin-top:8px\">";
  html += "</div>";

  html += "<label>Wi-Fi Password</label>";
  html += "<div class=\"pw-wrap\">"
          "<input type=\"password\" name=\"password\" id=\"password\" placeholder=\"Leave empty for open networks\">"
          "<button type=\"button\" class=\"pw-toggle\" id=\"pw_toggle\" onclick=\"togglePw()\">Show</button>"
          "</div>";

  html += "<button type=\"submit\">Connect</button>";
  html += "</form>";

  html += "<a class=\"link\" href=\"/rescan\">&#8635; Rescan networks</a>";

  html += "<script>"
          "function toggleManual(){"
          "var s=document.getElementById('ssid_select');"
          "var m=document.getElementById('manual');"
          "if(s&&m){m.style.display=(s.value==='__other__')?'block':'none';}"
          "}"
          "function togglePw(){"
          "var p=document.getElementById('password');"
          "var b=document.getElementById('pw_toggle');"
          "if(p.type==='password'){p.type='text';b.textContent='Hide';}"
          "else{p.type='password';b.textContent='Show';}"
          "}"
          "</script>";

  html += PAGE_FOOT;

  return html;
}

// =====================================================
// CAPTIVE PORTAL
// =====================================================

void handleCaptivePortal() {
  server.sendHeader(
    "Location",
    "http://" + WiFi.softAPIP().toString() + "/",
    true
  );

  server.send(302, "text/plain", "");
}

// =====================================================
// ROOT PAGE
// =====================================================

void handleRoot() {
  if (WiFi.status() == WL_CONNECTED) {
    server.sendHeader("Location", "/status");
    server.send(302, "text/plain", "");

    return;
  }

  // First visit: run an initial scan if none has happened yet.
  if (!hasScanned && !scanning && !connecting) {
    startScan();
  }

  if (scanning) {
    server.send(200, "text/html", scanningPageHTML());

    return;
  }

  server.send(
    200,
    "text/html",
    getWiFiForm(connectionMessage)
  );
}

// =====================================================
// RESCAN
// =====================================================

void handleRescan() {
  if (connecting) {
    server.sendHeader("Location", "/");
    server.send(302, "text/plain", "");

    return;
  }

  startScan();

  server.send(200, "text/html", scanningPageHTML());
}

// =====================================================
// CONNECT TO WI-FI
// =====================================================

void handleConnect() {
  // Block only if the user is already mid-attempt from this form.
  // A background auto-reconnect can be overridden by new input.
  if (connecting && !autoReconnect) {
    server.send(
      409,
      "text/html",
      getWiFiForm("A connection attempt is already in progress.")
    );

    return;
  }

  String ssid = server.arg("ssid_select");

  if (!ssid.length() || ssid == "__other__") {
    ssid = server.arg("ssid_manual");
  }

  String password = server.arg("password");

  ssid.trim();

  if (!ssid.length()) {
    server.send(
      400,
      "text/html",
      getWiFiForm("Please choose or enter a Wi-Fi network name.")
    );

    return;
  }

  connectionMessage = "";

  // Remember what was typed; it is saved only if the connection succeeds.
  pendingSSID = ssid;
  pendingPassword = password;

  startConnection(ssid, password, false);

  server.send(200, "text/html", connectingPageHTML());
}

// =====================================================
// CONNECTION RESULT
// =====================================================

void handleResult() {
  if (connecting) {
    server.send(200, "text/html", connectingPageHTML());

    return;
  }

  if (WiFi.status() == WL_CONNECTED) {
    server.sendHeader("Location", "/status");
    server.send(302, "text/plain", "");

    return;
  }

  server.send(
    200,
    "text/html",
    getWiFiForm(connectionMessage)
  );
}

// =====================================================
// INTERNET CONNECTION CHECK
// =====================================================

bool checkInternet() {
  if (WiFi.status() != WL_CONNECTED) {
    return false;
  }

  HTTPClient http;

  http.setConnectTimeout(1000);
  http.setTimeout(1000);

  http.begin(
    "http://connectivitycheck.gstatic.com/generate_204"
  );

  int code = http.GET();

  http.end();

  return code == 204;
}

// =====================================================
// SENSOR STATUS HTML
// =====================================================

String soilStatusHTML() {
  if (!soil.valid) {
    return "<p class=\"sub\">Waiting for a valid Modbus reading.</p>";
  }

  String s;

  s += "<div class=\"row\"><span>Soil moisture</span><span>" + String(soil.moisture, 1) + " %</span></div>";
  s += "<div class=\"row\"><span>Temperature</span><span>" + String(soil.temperatureC, 1) + " &deg;C</span></div>";
  s += "<div class=\"row\"><span>Conductivity</span><span>" + String(soil.conductivity) + " &micro;S/cm</span></div>";
  s += "<div class=\"row\"><span>pH</span><span>" + String(soil.pH, 1) + "</span></div>";
  s += "<div class=\"row\"><span>Nitrogen (N)</span><span>" + String(soil.nitrogenRegister) + "</span></div>";
  s += "<div class=\"row\"><span>Phosphorus (P)</span><span>" + String(soil.phosphorusRegister) + "</span></div>";
  s += "<div class=\"row\"><span>Potassium (K)</span><span>" + String(soil.potassiumRegister) + "</span></div>";
  s += "<p class=\"muted\">N/P/K are raw register values until their live measurement behavior is confirmed.</p>";

  return s;
}

String ammoniaStatusHTML() {
  if (!ammonia.valid) {
    String s = "<p class=\"sub\">Waiting for a valid MQ-137 reading.</p>";

    if (ammonia.warmingUp) {
      s += "<p class=\"muted\">Sensor is warming up.</p>";
    }

    return s;
  }

  String s;

  s += "<div class=\"row\"><span>Ammonia (NH3)</span><span>" + String(ammonia.ppm, 1) + " ppm</span></div>";
  s += "<div class=\"row\"><span>Sensor output (VRL)</span><span>" + String(ammonia.vrl, 2) + " V</span></div>";
  s += "<div class=\"row\"><span>Rs / R0</span><span>" + String(ammonia.rsKOhm / ammonia.r0KOhm, 2) + "</span></div>";

  s += "<div class=\"row\"><span>R0</span><span>" + String(ammonia.r0KOhm, 1) + " k&Omega; ";

  if (ammonia.calibrated) {
    s += "<span class=\"badge ok\">Calibrated</span>";
  } else {
    s += "<span class=\"badge\">Default</span>";
  }

  s += "</span></div>";

  if (ammonia.warmingUp) {
    s += "<p class=\"muted\">Sensor is still warming up; readings may drift.</p>";
  } else {
    s += "<p class=\"muted\">MQ-137 values are approximate. Send 'c' over Serial in clean air to calibrate R0.</p>";
  }

  return s;
}

// =====================================================
// STATUS PAGE
// =====================================================

void handleStatus() {
  if (WiFi.status() != WL_CONNECTED) {
    server.sendHeader("Location", "/");
    server.send(302, "text/plain", "");

    return;
  }

  bool internet = checkInternet();

  String html = pageHead("ESP32 Status", "<meta http-equiv=\"refresh\" content=\"15\">");

  html += "<h2>Device Status</h2>";
  html += "<p class=\"sub\">Hairc2Harvest NPK monitor</p>";

  html += "<div class=\"row\"><span>Wi-Fi</span><span class=\"badge ok\">Connected</span></div>";
  html += "<div class=\"row\"><span>Network</span><span>" + htmlEscape(WiFi.SSID()) + "</span></div>";
  html += "<div class=\"row\"><span>IP address</span><span>" + WiFi.localIP().toString() + "</span></div>";

  html += "<div class=\"row\"><span>Internet</span><span class=\"badge";
  html += internet ? " ok\">Connected" : "\">No Internet";
  html += "</span></div>";

  html += "<div class=\"row\"><span>Auto-connect</span><span class=\"badge";
  html += savedSSID.length() ? " ok\">Saved" : "\">Not saved";
  html += "</span></div>";

  html += "<h3>NPK Soil Sensor</h3>";
  html += soilStatusHTML();

  html += "<h3>MQ-137 Ammonia Sensor</h3>";
  html += ammoniaStatusHTML();

  html += "<form action=\"/disconnect\" method=\"POST\">"
          "<button type=\"submit\" class=\"destructive\">Disconnect &amp; Forget Wi-Fi</button>"
          "</form>";

  html += PAGE_FOOT;

  server.send(200, "text/html", html);
}

// =====================================================
// DISCONNECT WI-FI (ALSO FORGETS SAVED NETWORK)
// =====================================================

void handleDisconnect() {
  clearSavedWiFi();

  pendingSSID = "";
  pendingPassword = "";

  WiFi.disconnect(false, false);

  connecting = false;
  autoReconnect = false;
  wifiWasConnected = false;
  connectionMessage = "";

  WiFi.mode(WIFI_AP_STA);

  // Fresh scan so the dropdown is up to date for the next network.
  hasScanned = false;

  server.sendHeader("Location", "/");
  server.send(303, "text/plain", "Disconnected");
}

// =====================================================
// START WEB SERVER
// =====================================================

void startWebServer() {
  WiFi.mode(WIFI_AP_STA);

  WiFi.softAP(
    AP_SSID,
    AP_PASSWORD
  );

  IPAddress apIP = WiFi.softAPIP();

  dnsServer.start(
    DNS_PORT,
    "*",
    apIP
  );

  server.on("/", HTTP_GET, handleRoot);

  server.on("/rescan", HTTP_GET, handleRescan);

  server.on("/connect", HTTP_POST, handleConnect);

  server.on("/result", HTTP_GET, handleResult);

  server.on("/status", HTTP_GET, handleStatus);

  server.on("/disconnect", HTTP_POST, handleDisconnect);

  server.on("/generate_204", HTTP_GET, handleCaptivePortal);
  server.on("/gen_204", HTTP_GET, handleCaptivePortal);

  server.on("/hotspot-detect.html", HTTP_GET, handleCaptivePortal);

  server.on(
    "/library/test/success.html",
    HTTP_GET,
    handleCaptivePortal
  );

  server.on("/connecttest.txt", HTTP_GET, handleCaptivePortal);
  server.on("/ncsi.txt", HTTP_GET, handleCaptivePortal);
  server.on("/redirect", HTTP_GET, handleCaptivePortal);

  server.onNotFound(handleCaptivePortal);

  server.begin();

  Serial.println("\nESP32 Setup Hotspot Started!");

  Serial.printf("Hotspot: %s\n", AP_SSID);

  Serial.printf(
    "Hotspot IP: %s\n",
    apIP.toString().c_str()
  );
}

// =====================================================
// BACKEND UPLOAD (HTTPS)
// =====================================================

void printBackendDiagnostics() {
  Serial.println("Backend diagnostics:");
  Serial.printf("  ESP32 IP: %s\n", WiFi.localIP().toString().c_str());
  Serial.printf("  Gateway: %s\n", WiFi.gatewayIP().toString().c_str());
  Serial.printf("  RSSI: %d dBm\n", WiFi.RSSI());

  IPAddress backendIP;

  if (!WiFi.hostByName(API_HOST, backendIP)) {
    Serial.printf("  DNS %s -> lookup failed\n", API_HOST);
    return;
  }

  Serial.printf("  DNS %s -> %s\n", API_HOST, backendIP.toString().c_str());

  WiFiClient probe;
  probe.setTimeout(5000);

  if (probe.connect(backendIP, 443, 5000)) {
    Serial.printf("  TCP %s:443 -> connected\n", backendIP.toString().c_str());
  } else {
    Serial.printf("  TCP %s:443 -> connection refused/failed\n", backendIP.toString().c_str());
  }

  probe.stop();
}

void sendSoilReadings() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Upload skipped: Wi-Fi is not connected.");

    return;
  }

  if (!soil.valid) {
    Serial.println("Upload skipped: no valid sensor reading.");

    return;
  }

  // Validate all floating-point sensor readings.
  if (!validateSoilReadings()) {
    return;
  }

  if (ammonia.valid) {
    Serial.printf(
      "Ammonia (NH3): %.1f ppm (VRL %.2f V, Rs/R0 %.2f)\n",
      ammonia.ppm,
      ammonia.vrl,
      ammonia.rsKOhm / ammonia.r0KOhm
    );
  } else {
    Serial.println("Ammonia (NH3): no valid reading; field omitted from upload.");
  }

  // HTTPS connection (Vercel requires HTTPS).
  // setInsecure() skips certificate verification; fine for testing.
  // For production, use client.setCACert(rootCA) instead.
  WiFiClientSecure client;
  client.setInsecure();

  // EXACT BACKEND REQUIRED FIELD NAMES
  String payload = "{";

  payload += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
  payload += "\"temperature\":" + String(soil.temperatureC, 1) + ",";
  payload += "\"moisture\":" + String(soil.moisture, 1) + ",";
  payload += "\"ec\":" + String(soil.conductivity) + ",";
  payload += "\"ph\":" + String(soil.pH, 1) + ",";
  payload += "\"nitrogen\":" + String(soil.nitrogenRegister) + ",";
  payload += "\"phosphorus\":" + String(soil.phosphorusRegister) + ",";
  payload += "\"potassium\":" + String(soil.potassiumRegister);

  if (ammonia.valid) {
    payload += ",\"ammonia\":" + String(ammonia.ppm, 1);
  }

  payload += "}";

  Serial.println("\nUploading Hairc2Harvest readings...");
  Serial.println("JSON payload:");
  Serial.println(payload);

  printBackendDiagnostics();

  int httpCode = 0;
  String response;

  for (uint8_t attempt = 1; attempt <= 3; attempt++) {
    HTTPClient http;

    http.setConnectTimeout(5000);
    http.setTimeout(5000);

    http.begin(client, API_URL);

    http.addHeader("Content-Type", "application/json");
    http.addHeader("x-api-key", DEVICE_API_KEY);

    Serial.printf("Backend upload attempt %u/3...\n", attempt);

    httpCode = http.POST(payload);

    if (httpCode > 0) {
      response = http.getString();
      http.end();
      break;
    }

    Serial.print("Backend upload failed: ");
    Serial.println(http.errorToString(httpCode));

    http.end();

    if (attempt < 3) {
      delay(2000);
    }
  }

  if (httpCode > 0) {
    Serial.printf(
      "Backend HTTP response: %d\n",
      httpCode
    );

    Serial.println("Backend response:");
    Serial.println(response);
  } else {
    Serial.println("Backend upload failed after 3 attempts.");
  }
}

// =====================================================
// WI-FI CONNECTION STATE
// =====================================================

void updateWiFiConnection() {
  if (connecting) {
    if (WiFi.status() == WL_CONNECTED) {
      connecting = false;
      autoReconnect = false;
      wifiWasConnected = true;
      connectionMessage = "";

      Serial.println("\nWi-Fi Connected!");

      Serial.printf(
        "Router: %s\n",
        WiFi.SSID().c_str()
      );

      Serial.printf(
        "IP: %s\n",
        WiFi.localIP().toString().c_str()
      );

      // Save credentials typed in the portal, now that they are proven valid.
      if (pendingSSID.length()) {
        saveWiFi(pendingSSID, pendingPassword);

        pendingSSID = "";
        pendingPassword = "";
      }

    } else if (
      millis() - connectionStartTime >= WIFI_TIMEOUT_MS
    ) {
      connecting = false;

      WiFi.disconnect(false, false);

      if (autoReconnect) {
        // Saved network not reachable (router off / out of range).
        // Keep the saved login and retry later.
        autoReconnect = false;

        Serial.println("Saved Wi-Fi not reachable. Will retry automatically.");

      } else {
        // Wrong password typed in the portal: nothing was saved.
        pendingSSID = "";
        pendingPassword = "";

        connectionMessage =
          "Unable to connect. Check your Wi-Fi password, network name, and signal.";

        Serial.println("Wi-Fi connection timed out.");
      }
    }
  }

  if (
    wifiWasConnected &&
    WiFi.status() != WL_CONNECTED
  ) {
    wifiWasConnected = false;

    Serial.println("Router Wi-Fi disconnected.");
  }
}

// =====================================================
// AUTO-RECONNECT USING SAVED CREDENTIALS
// =====================================================

void maintainSavedWiFi() {
  if (!savedSSID.length()) return;
  if (connecting) return;
  if (scanning) return;
  if (WiFi.status() == WL_CONNECTED) return;

  if (millis() - lastReconnectAttempt >= RECONNECT_INTERVAL_MS) {
    startConnection(savedSSID, savedPassword, true);
  }
}

// =====================================================
// SETUP
// =====================================================

void setup() {
  Serial.begin(115200);

  delay(800);

  Serial.println("\nStarting Hairc2Harvest NPK IoT System...");

  // We store credentials ourselves in Preferences,
  // so the core's own Wi-Fi flash storage is not needed.
  WiFi.persistent(false);

  // Automatic-direction RS485 converter.
  RS485.begin(
    MODBUS_BAUD,
    SERIAL_8N1,
    RS485_RX_PIN,
    RS485_TX_PIN
  );

  // MQ-137 ammonia sensor analog input (ADC1 so Wi-Fi can stay active).
  analogReadResolution(12);
  analogSetPinAttenuation(MQ137_ANALOG_PIN, ADC_11db);
  loadAmmoniaCalibration();

  Serial.printf(
    "MQ-137 ammonia sensor: GPIO%d, RL=%.1f kOhm, divider ratio=%.2f, "
    "warm-up=%lu s\n",
    MQ137_ANALOG_PIN,
    MQ137_RL_KOHM,
    MQ137_DIVIDER_RATIO,
    MQ137_WARMUP_MS / 1000UL
  );

  Serial.println(
    "MQ-137 calibration: place sensor in clean air and send 'c' in Serial Monitor."
  );

  Serial.printf(
    "Modbus UART2 started: %lu baud, 8N1, slave ID %u\n",
    (unsigned long)MODBUS_BAUD,
    MODBUS_SLAVE_ID
  );

  Serial.printf(
    "Modbus function: 0x03, start register: 0x%04X, register count: %u\n",
    SENSOR_START_REGISTER,
    SENSOR_REGISTER_COUNT
  );

  Serial.printf(
    "Expected response length: %u bytes; response timeout: %lu ms\n",
    5 + (SENSOR_REGISTER_COUNT * 2),
    MODBUS_TIMEOUT_MS
  );

  Serial.println(
    "Test configuration: 4800 baud, slave 1, function 0x03, start 0x0000, 7 registers."
  );

  Serial.println(
    "Converter mode: automatic direction (no DE/RE GPIO)"
  );

  Serial.printf(
    "Monitoring/upload interval: %lu ms (24 hours)\n",
    SEND_INTERVAL_MS
  );

  // Hotspot + web portal always start (so you can change Wi-Fi later).
  startWebServer();

  // If a network was saved earlier, connect to it automatically.
  // Otherwise scan right away so the dropdown is ready.
  loadSavedWiFi();

  if (savedSSID.length()) {
    startConnection(savedSSID, savedPassword, true);
  } else {
    startScan();
  }

  Serial.println("System Ready!");
}

// =====================================================
// MAIN LOOP
// =====================================================

void loop() {
  dnsServer.processNextRequest();

  server.handleClient();

  updateScan();

  updateWiFiConnection();

  maintainSavedWiFi();

  handleSerialCommands();

  updateAmmoniaSensor();

  bool wifiReady = (WiFi.status() == WL_CONNECTED && !connecting);

  bool intervalElapsed = (millis() - lastSendTime >= SEND_INTERVAL_MS);

  bool firstRunDue =
    READ_IMMEDIATELY_AFTER_WIFI &&
    !firstUploadAttempted &&
    wifiReady;

  // Read sensor and upload once every 24 hours (SEND_INTERVAL_MS),
  // plus one immediate reading after the first Wi-Fi connection.
  if (intervalElapsed || firstRunDue) {
    lastSendTime = millis();

    readAmmoniaSensor();

    if (readSoilSensor()) {
      if (wifiReady) {
        sendSoilReadings();
        firstUploadAttempted = true;
      } else {
        Serial.println("Sensor reading obtained, but upload skipped: Wi-Fi unavailable.");
      }
    } else if (wifiReady) {
      // Avoid retrying every loop; next attempt in 24 hours.
      firstUploadAttempted = true;
    }
  }
}