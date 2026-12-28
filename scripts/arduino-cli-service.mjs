/**
 * Arduino CLI 本機服務（無外部相依套件）。
 * 提供 /api/arduino/* HTTP API 給前端呼叫：狀態、連接埠、驗證（編譯）與上傳。
 * 同時被「單機版伺服器」與「Vite 開發伺服器」共用。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

const FQBN_RE = /^[\w.-]+:[\w.-]+:[\w.-]+(:[\w=,.-]+)?$/;
const PORT_RE = /^[\w./\\:-]{1,128}$/;
const MAX_BODY_BYTES = 1024 * 1024;
// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/g;

function isAscii(p) {
  return /^[\x00-\x7F]*$/.test(p);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('請求內容過大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('無效的 JSON 內容'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * @param {{ projectRoot: string }} options
 */
export function createArduinoService({ projectRoot }) {
  const toolDir = path.join(projectRoot, 'tools', 'arduino-cli');
  const exeName = process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli';
  const bundledCli = path.join(toolDir, exeName);

  // 與 scripts/setup-arduino-cli.ps1 相同的資料目錄規則
  const dataRoot = isAscii(projectRoot)
    ? path.join(toolDir, 'data')
    : process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || os.homedir(), 'ArduinoScratch', 'arduino-data')
      : path.join(os.homedir(), '.arduino-scratch', 'arduino-data');

  const workRoot = path.join(os.tmpdir(), 'arduino-scratch');
  const sketchDir = path.join(workRoot, 'sketch');
  const sketchFile = path.join(sketchDir, 'sketch.ino');

  let busy = false;

  // ===========================
  // 序列埠監控窗（透過 arduino-cli monitor + SSE）
  // ===========================
  const sseClients = new Set();
  let serialProc = null;
  let serialState = {
    connected: false,
    port: '',
    baudRate: 9600,
    message: '',
  };

  function broadcastSse(event, payload) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  function broadcastSerialStatus(next) {
    serialState = { ...serialState, ...next };
    broadcastSse('status', serialState);
  }

  function attachSerialStream(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();
    sseClients.add(res);
    res.write(`event: status\ndata: ${JSON.stringify(serialState)}\n\n`);

    const ping = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(ping);
        sseClients.delete(res);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(ping);
      sseClients.delete(res);
    });
  }

  async function disconnectSerial(reason = '已斷開序列埠連線') {
    const proc = serialProc;
    serialProc = null;
    if (!proc) {
      broadcastSerialStatus({ connected: false, message: reason });
      return { ok: true, status: serialState };
    }

    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const timer = setTimeout(done, 1500);
      proc.once('close', () => {
        clearTimeout(timer);
        done();
      });
      try {
        proc.kill();
      } catch {
        clearTimeout(timer);
        done();
      }
    });

    broadcastSerialStatus({ connected: false, message: reason });
    return { ok: true, status: serialState };
  }

  async function connectSerial({ port, baudRate }) {
    if (typeof port !== 'string' || !PORT_RE.test(port)) {
      return { ok: false, error: '請先選擇有效的連接埠（COM Port）。' };
    }
    const baud = Number(baudRate);
    if (!Number.isInteger(baud) || baud < 300 || baud > 2000000) {
      return { ok: false, error: `無效的鮑率：${baudRate}` };
    }

    // 若原本已連線，先安全關閉舊連線
    if (serialProc) {
      await disconnectSerial('切換連線中…');
      await new Promise((r) => setTimeout(r, 200));
    }

    const args = [
      'monitor',
      '-p',
      port,
      '-c',
      `baudrate=${baud}`,
      '-q',
      '--raw',
      '--no-color',
    ];

    let child;
    try {
      child = spawn(resolveCli(), args, {
        env: cliEnv(),
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      const msg = `無法啟動序列埠監控：${err?.message || err}`;
      broadcastSerialStatus({ connected: false, port, baudRate: baud, message: msg });
      return { ok: false, error: msg };
    }

    serialProc = child;
    const stdoutDecoder = new StringDecoder('utf8');
    let stderrBuf = '';

    child.stdout.on('data', (chunk) => {
      const text = stdoutDecoder.write(chunk);
      if (text) {
        broadcastSse('data', { text, ts: Date.now() });
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (serialProc === child) serialProc = null;
      broadcastSerialStatus({
        connected: false,
        port,
        baudRate: baud,
        message: `序列埠錯誤：${err.message}`,
      });
    });

    child.on('close', (code) => {
      const tail = stdoutDecoder.end();
      if (tail) {
        broadcastSse('data', { text: tail, ts: Date.now() });
      }
      if (serialProc === child) {
        serialProc = null;
        const errMsg = cleanOutput(stderrBuf);
        broadcastSerialStatus({
          connected: false,
          port,
          baudRate: baud,
          message: errMsg || (code ? `序列埠已中斷（結束碼 ${code}）` : '序列埠已斷開'),
        });
      }
    });

    // 短暫等待確認沒有立即因為連接埠被佔用而閃退
    const earlyExit = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 350);
      child.once('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stderr: cleanOutput(stderrBuf) });
      });
    });

    if (earlyExit) {
      const msg =
        earlyExit.stderr ||
        `無法開啟 ${port}（連接埠可能不存在或已被其他程式佔用）`;
      broadcastSerialStatus({ connected: false, port, baudRate: baud, message: msg });
      return { ok: false, error: msg };
    }

    broadcastSerialStatus({
      connected: true,
      port,
      baudRate: baud,
      message: `已連接 ${port}（${baud} 鮑率）`,
    });
    return { ok: true, status: serialState };
  }

  function sendSerial({ data }) {
    if (!serialProc || !serialState.connected || !serialProc.stdin) {
      return { ok: false, error: '序列埠尚未連接。' };
    }
    if (typeof data !== 'string') {
      return { ok: false, error: '傳送內容必須為文字。' };
    }
    try {
      serialProc.stdin.write(data, 'utf8');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: `傳送失敗：${err?.message || err}` };
    }
  }

  process.once('exit', () => {
    try {
      serialProc?.kill();
    } catch {
      // ignore
    }
  });

  function resolveCli() {
    if (process.env.ARDUINO_CLI_PATH && fs.existsSync(process.env.ARDUINO_CLI_PATH)) {
      return process.env.ARDUINO_CLI_PATH;
    }
    if (fs.existsSync(bundledCli)) return bundledCli;
    return 'arduino-cli';
  }

  function cliEnv() {
    return {
      ...process.env,
      ARDUINO_DIRECTORIES_DATA: path.join(dataRoot, 'data'),
      ARDUINO_DIRECTORIES_DOWNLOADS: path.join(dataRoot, 'staging'),
      ARDUINO_DIRECTORIES_USER: path.join(dataRoot, 'user'),
    };
  }

  function run(args, timeoutMs = 180000) {
    return new Promise((resolve) => {
      const started = Date.now();
      let stdout = '';
      let stderr = '';
      let child;
      try {
        child = spawn(resolveCli(), args, { env: cliEnv(), windowsHide: true });
      } catch (err) {
        resolve({ code: -1, stdout: '', stderr: String(err?.message || err), durationMs: 0 });
        return;
      }
      const timer = setTimeout(() => {
        stderr += `\n[逾時] 指令執行超過 ${Math.round(timeoutMs / 1000)} 秒，已中止。`;
        child.kill();
      }, timeoutMs);
      child.stdout.on('data', (d) => (stdout += d.toString('utf8')));
      child.stderr.on('data', (d) => (stderr += d.toString('utf8')));
      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({
          code: -1,
          stdout,
          stderr: `${stderr}\n無法執行 Arduino CLI：${err.message}`,
          durationMs: Date.now() - started,
        });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code: code ?? -1, stdout, stderr, durationMs: Date.now() - started });
      });
    });
  }

  function cleanOutput(text) {
    const escaped = sketchDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return text
      .replace(ANSI_RE, '')
      .replace(new RegExp(escaped + '[\\\\/]', 'gi'), '')
      .replace(/\r\n/g, '\n')
      .trim();
  }

  function parseErrors(output) {
    const errors = [];
    const re = /sketch\.ino:(\d+):(\d+):\s*(?:fatal\s+)?error:\s*(.+)/g;
    let m;
    while ((m = re.exec(output))) {
      errors.push({ line: Number(m[1]), column: Number(m[2]), message: m[3].trim() });
    }
    return errors;
  }

  function parseSizeSummary(output) {
    const lines = output
      .split('\n')
      .filter((l) => /Sketch uses|Sketch 使用|Global variables use|全域變數使用|草稿碼使用/.test(l));
    return lines.length > 0 ? lines.join('\n') : undefined;
  }

  function writeSketch(code) {
    fs.mkdirSync(sketchDir, { recursive: true });
    fs.writeFileSync(sketchFile, code, 'utf8');
  }

  function buildDirFor(fqbn) {
    return path.join(workRoot, 'build', fqbn.replace(/[^\w.-]+/g, '_'));
  }

  function syncBundledLibraries() {
    const srcLibsDir = path.join(projectRoot, 'libraries');
    if (!fs.existsSync(srcLibsDir)) return null;
    const dstLibsDir = path.join(workRoot, 'libraries');
    try {
      fs.mkdirSync(dstLibsDir, { recursive: true });
      fs.cpSync(srcLibsDir, dstLibsDir, { recursive: true, force: true });
      return dstLibsDir;
    } catch {
      return null;
    }
  }

  async function status() {
    const ver = await run(['version', '--format', 'json'], 15000);
    if (ver.code !== 0) {
      return {
        available: false,
        cliPath: resolveCli(),
        cores: [],
        message: '找不到 Arduino CLI，請執行 scripts\\setup-arduino-cli.ps1 安裝。',
      };
    }
    let version;
    try {
      version = JSON.parse(ver.stdout).VersionString;
    } catch {
      version = ver.stdout.trim();
    }
    const coreRes = await run(['core', 'list', '--format', 'json'], 20000);
    let cores = [];
    try {
      const parsed = JSON.parse(coreRes.stdout);
      const platforms = Array.isArray(parsed) ? parsed : parsed.platforms || [];
      cores = platforms.map((p) => ({
        id: p.id,
        version: p.installed_version || p.installed || '',
      }));
    } catch {
      cores = [];
    }
    return {
      available: true,
      version,
      cliPath: resolveCli(),
      dataDir: dataRoot,
      cores,
      message:
        cores.length === 0
          ? '尚未安裝任何開發板核心，請執行 scripts\\setup-arduino-cli.ps1。'
          : undefined,
    };
  }

  async function listPorts() {
    const res = await run(['board', 'list', '--format', 'json'], 20000);
    if (res.code !== 0) {
      return { ports: [], message: cleanOutput(res.stderr || res.stdout) };
    }
    let entries = [];
    try {
      const parsed = JSON.parse(res.stdout);
      entries = Array.isArray(parsed) ? parsed : parsed.detected_ports || [];
    } catch {
      entries = [];
    }
    const ports = entries
      .map((e) => {
        const port = e.port || e;
        const board = (e.matching_boards || e.boards || [])[0];
        return {
          address: port.address,
          label: port.label || port.address,
          protocol: port.protocol,
          protocolLabel: port.protocol_label || '',
          boardName: board?.name,
          fqbn: board?.fqbn,
        };
      })
      .filter((p) => p.address && (p.protocol === 'serial' || !p.protocol));
    return { ports };
  }

  async function compile({ code, fqbn, port, upload }) {
    if (typeof code !== 'string' || !code.trim()) {
      return { success: false, output: '沒有可編譯的程式碼。', errors: [], durationMs: 0 };
    }
    if (typeof fqbn !== 'string' || !FQBN_RE.test(fqbn)) {
      return { success: false, output: `無效的開發板 FQBN：${fqbn}`, errors: [], durationMs: 0 };
    }
    if (upload && (typeof port !== 'string' || !PORT_RE.test(port))) {
      return { success: false, output: '請先選擇要上傳的連接埠（COM Port）。', errors: [], durationMs: 0 };
    }

    // 上傳前若序列埠監控窗佔用同一個 COM Port，先自動斷開以避免 Access Denied
    let releasedSerialNote = '';
    if (upload && serialProc && serialState.port.toLowerCase() === port.toLowerCase()) {
      await disconnectSerial(`上傳至 ${port} 前已自動斷開序列埠`);
      await new Promise((r) => setTimeout(r, 250));
      releasedSerialNote = `[提示] 上傳前已自動斷開 ${port} 的序列埠監控連線。\n`;
    }

    writeSketch(code);
    const bundledLibsDir = syncBundledLibraries();
    const args = [
      'compile',
      '--fqbn',
      fqbn,
      '--build-path',
      buildDirFor(fqbn),
      '--warnings',
      'default',
    ];
    if (bundledLibsDir && fs.existsSync(bundledLibsDir)) {
      args.push('--libraries', bundledLibsDir);
    }
    if (upload) args.push('--upload', '--port', port);
    args.push(sketchDir);

    const res = await run(args, upload ? 300000 : 180000);
    const output = releasedSerialNote + cleanOutput([res.stdout, res.stderr].filter(Boolean).join('\n'));
    return {
      success: res.code === 0,
      output: output || (res.code === 0 ? '完成。' : '執行失敗（沒有輸出訊息）。'),
      errors: parseErrors(output),
      sizeSummary: parseSizeSummary(output),
      durationMs: res.durationMs,
    };
  }

  async function withLock(fn) {
    if (busy) {
      return { success: false, output: '另一個驗證／上傳工作正在進行中，請稍候。', errors: [], durationMs: 0 };
    }
    busy = true;
    try {
      return await fn();
    } finally {
      busy = false;
    }
  }

  /**
   * 處理 /api/arduino/* 請求。回傳 true 代表已處理。
   */
  async function handle(req, res) {
    const url = (req.url || '').split('?')[0];
    if (!url.startsWith('/api/arduino/')) return false;

    // 防止其他網站透過瀏覽器跨站呼叫本機 API
    const origin = req.headers.origin;
    if (origin && req.headers.host && new URL(origin).host !== req.headers.host) {
      sendJson(res, 403, { error: '不允許跨來源存取' });
      return true;
    }

    try {
      if (req.method === 'GET' && url === '/api/arduino/status') {
        sendJson(res, 200, await status());
        return true;
      }
      if (req.method === 'GET' && url === '/api/arduino/ports') {
        sendJson(res, 200, await listPorts());
        return true;
      }
      if (req.method === 'GET' && url === '/api/arduino/serial/stream') {
        attachSerialStream(req, res);
        return true;
      }
      if (req.method === 'POST' && url === '/api/arduino/serial/connect') {
        if (!String(req.headers['content-type'] || '').includes('application/json')) {
          sendJson(res, 415, { error: '需要 application/json' });
          return true;
        }
        const body = await readJsonBody(req);
        const result = await connectSerial({ port: body.port, baudRate: body.baudRate });
        sendJson(res, result.ok ? 200 : 400, result);
        return true;
      }
      if (req.method === 'POST' && url === '/api/arduino/serial/disconnect') {
        const result = await disconnectSerial('使用者已斷開序列埠連線');
        sendJson(res, 200, result);
        return true;
      }
      if (req.method === 'POST' && url === '/api/arduino/serial/send') {
        if (!String(req.headers['content-type'] || '').includes('application/json')) {
          sendJson(res, 415, { error: '需要 application/json' });
          return true;
        }
        const body = await readJsonBody(req);
        const result = sendSerial({ data: body.data });
        sendJson(res, result.ok ? 200 : 400, result);
        return true;
      }
      if (req.method === 'POST' && (url === '/api/arduino/compile' || url === '/api/arduino/upload')) {
        if (!String(req.headers['content-type'] || '').includes('application/json')) {
          sendJson(res, 415, { error: '需要 application/json' });
          return true;
        }
        const body = await readJsonBody(req);
        const upload = url === '/api/arduino/upload';
        const result = await withLock(() =>
          compile({ code: body.code, fqbn: body.fqbn, port: body.port, upload }),
        );
        sendJson(res, 200, result);
        return true;
      }
      sendJson(res, 404, { error: '找不到此 API' });
    } catch (err) {
      sendJson(res, 500, { error: String(err?.message || err) });
    }
    return true;
  }

  return { handle, status, listPorts, compile };
}
