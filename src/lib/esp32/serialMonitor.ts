import { stripAnsi } from "./asic";

const DEFAULT_BAUD_RATE = 115200;
const IDLE_FLUSH_MS = 120;
const MAX_LINE_LENGTH = 4096;

export interface SerialMonitorStartOptions {
  baudRate?: number;
  onLine: (line: string) => void;
  onError?: (err: Error) => void;
  onDisconnect?: () => void;
}

export interface SerialMonitorSendOptions {
  appendCrLf?: boolean;
  redactInLog?: boolean;
}

/**
 * Mask sensitive Wi-Fi / password fields before echoing serial commands to UI logs.
 */
export function redactSerialInput(cmd: string): string {
  let out = cmd;
  // JSON-style fields: "wifi_pass": "secret" or "password": "secret"
  out = out.replace(
    /("(?:wifi_?pass|pool_?pass|password|passphrase|secret|psk)"\s*:\s*")([^"]*)(")/gi,
    "$1***$3"
  );
  // key=value or key: value forms
  out = out.replace(
    /\b(wifi_?pass|pool_?pass|password|passphrase|psk)\s*([=:])\s*(\S+)/gi,
    "$1$2***"
  );
  // CLI two-arg Wi-Fi commands: e.g. `wifi <ssid> <password>` or `set_wifi <ssid> <password>`
  out = out.replace(
    /^(\s*(?:set[_-]?)?wifi\s+\S+\s+)(\S+)(\s*)$/i,
    "$1***$3"
  );
  // CLI single-arg password commands: e.g. `wifi_pass <secret>` or `password <secret>`
  out = out.replace(
    /^(\s*(?:wifi_?pass|password|passphrase)\s+)(\S+)(\s*)$/i,
    "$1***$3"
  );
  return out;
}

/**
 * Interactive Web Serial monitor session with line framing, idle prompt flushing,
 * DTR/RTS hardware reset pulse, and clean port release for subsequent flashing.
 */
export class SerialMonitorSession {
  private port: SerialPort | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private readLoopPromise: Promise<void> | null = null;
  private stopping = false;
  private stopPromise: Promise<void> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private lineBuffer = "";
  private onLineCallback: ((line: string) => void) | null = null;
  private readonly encoder = new TextEncoder();

  get isRunning(): boolean {
    return this.port !== null && !this.stopping;
  }

  async start(port: SerialPort, options: SerialMonitorStartOptions): Promise<void> {
    if (this.port !== null) {
      await this.stop();
    }

    this.stopping = false;
    this.stopPromise = null;
    this.lineBuffer = "";
    this.onLineCallback = options.onLine;
    this.port = port;

    await port.open({ baudRate: options.baudRate ?? DEFAULT_BAUD_RATE });

    if (!port.readable) {
      await this.cleanupPort();
      throw new Error("Serial port is not readable.");
    }

    this.reader = port.readable.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: false });

    this.readLoopPromise = (async () => {
      let disconnected = false;
      try {
        while (!this.stopping && this.reader) {
          const { value, done } = await this.reader.read();
          if (done) {
            disconnected = !this.stopping;
            break;
          }
          if (value && value.length > 0) {
            const text = decoder.decode(value, { stream: true });
            this.appendText(text);
          }
        }
        const tail = decoder.decode();
        if (tail) {
          this.appendText(tail);
        }
        this.flushLineBuffer();
      } catch (err) {
        if (!this.stopping) {
          disconnected = true;
          const error = err instanceof Error ? err : new Error(String(err));
          options.onError?.(error);
        }
      } finally {
        this.clearIdleTimer();
        if (disconnected) {
          await this.cleanupPort();
          options.onDisconnect?.();
        }
      }
    })();
  }

  async send(command: string, options: SerialMonitorSendOptions = {}): Promise<void> {
    const port = this.port;
    if (!port || this.stopping) {
      throw new Error("Serial monitor is not running.");
    }
    if (!port.writable) {
      throw new Error("Serial port is not writable.");
    }

    const payload = options.appendCrLf !== false ? `${command}\r\n` : command;
    const bytes = this.encoder.encode(payload);
    const writer = port.writable.getWriter();
    try {
      await writer.write(bytes);
    } finally {
      try {
        writer.releaseLock();
      } catch {
        // ignore lock release errors
      }
    }
  }

  async pulseReset(port?: SerialPort): Promise<void> {
    const targetPort = port ?? this.port;
    if (!targetPort) {
      throw new Error("No serial port available to reset.");
    }
    await targetPort.setSignals({ dataTerminalReady: false, requestToSend: true });
    await new Promise((resolve) => setTimeout(resolve, 100));
    await targetPort.setSignals({ dataTerminalReady: false, requestToSend: false });
  }

  async stop(): Promise<void> {
    if (this.stopPromise) {
      return this.stopPromise;
    }
    if (!this.port && !this.reader && !this.readLoopPromise) {
      return;
    }

    this.stopping = true;
    this.clearIdleTimer();

    this.stopPromise = (async () => {
      if (this.reader) {
        try {
          await this.reader.cancel();
        } catch {
          // ignore cancel errors
        }
      }
      if (this.readLoopPromise) {
        try {
          await this.readLoopPromise;
        } catch {
          // ignore read loop errors during shutdown
        }
      }
      await this.cleanupPort();
      this.onLineCallback = null;
      this.lineBuffer = "";
    })();

    try {
      await this.stopPromise;
    } finally {
      this.stopPromise = null;
    }
  }

  private appendText(rawText: string): void {
    const cleaned = stripAnsi(rawText);
    if (!cleaned) return;

    this.lineBuffer += cleaned;

    let newlineIdx = this.lineBuffer.indexOf("\n");
    while (newlineIdx !== -1) {
      let line = this.lineBuffer.slice(0, newlineIdx);
      if (line.endsWith("\r")) {
        line = line.slice(0, -1);
      }
      this.emitLine(line);
      this.lineBuffer = this.lineBuffer.slice(newlineIdx + 1);
      newlineIdx = this.lineBuffer.indexOf("\n");
    }

    while (this.lineBuffer.length >= MAX_LINE_LENGTH) {
      this.emitLine(this.lineBuffer.slice(0, MAX_LINE_LENGTH));
      this.lineBuffer = this.lineBuffer.slice(MAX_LINE_LENGTH);
    }

    this.resetIdleTimer();
  }

  private resetIdleTimer(): void {
    this.clearIdleTimer();
    if (this.lineBuffer.length === 0 || this.stopping) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.flushLineBuffer();
    }, IDLE_FLUSH_MS);
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private flushLineBuffer(): void {
    if (this.lineBuffer.length === 0) return;
    const line = this.lineBuffer.endsWith("\r")
      ? this.lineBuffer.slice(0, -1)
      : this.lineBuffer;
    this.lineBuffer = "";
    if (line.length > 0) {
      this.emitLine(line);
    }
  }

  private emitLine(line: string): void {
    this.onLineCallback?.(line);
  }

  private async cleanupPort(): Promise<void> {
    const reader = this.reader;
    this.reader = null;
    if (reader) {
      try {
        reader.releaseLock();
      } catch {
        // ignore lock release errors
      }
    }

    const port = this.port;
    this.port = null;
    this.readLoopPromise = null;
    if (port) {
      try {
        await port.close();
      } catch {
        // ignore close errors
      }
    }
  }
}
