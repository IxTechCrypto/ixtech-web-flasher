import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redactSerialInput, SerialMonitorSession } from "./serialMonitor";

interface MockPortControls {
  port: SerialPort;
  pushChunk: (text: string) => void;
  closeStream: () => void;
  writtenChunks: string[];
  signalsHistory: Array<{ dataTerminalReady?: boolean; requestToSend?: boolean }>;
  isOpen: () => boolean;
}

function createMockSerialPort(): MockPortControls {
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let open = false;
  const writtenChunks: string[] = [];
  const signalsHistory: Array<{ dataTerminalReady?: boolean; requestToSend?: boolean }> = [];
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const readable = new ReadableStream<Uint8Array>({
    start(ctrl) {
      controller = ctrl;
    },
    cancel() {
      controller = null;
    },
  });

  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      writtenChunks.push(decoder.decode(chunk));
    },
  });

  const port = {
    open: vi.fn(async () => {
      open = true;
    }),
    close: vi.fn(async () => {
      open = false;
    }),
    setSignals: vi.fn(async (signals: { dataTerminalReady?: boolean; requestToSend?: boolean }) => {
      signalsHistory.push(signals);
    }),
    readable,
    writable,
    getInfo: () => ({ usbVendorId: 0x303a, usbProductId: 0x1001 }),
  } as unknown as SerialPort;

  return {
    port,
    pushChunk: (text: string) => {
      controller?.enqueue(encoder.encode(text));
    },
    closeStream: () => {
      try {
        controller?.close();
      } catch {
        // ignore if already closed
      }
    },
    writtenChunks,
    signalsHistory,
    isOpen: () => open,
  };
}

describe("SerialMonitorSession", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("streams chunks, strips ANSI, splits lines, and flushes partial prompts after idle timeout", async () => {
    const mock = createMockSerialPort();
    const lines: string[] = [];
    const session = new SerialMonitorSession();

    await session.start(mock.port, {
      baudRate: 115200,
      onLine: (line) => lines.push(line),
    });

    expect(session.isRunning).toBe(true);
    expect(mock.isOpen()).toBe(true);

    mock.pushChunk("\u001b[32mI (120) mujina: booting\r\n");
    mock.pushChunk("I (125) net: ip=");
    await vi.advanceTimersByTimeAsync(10);
    expect(lines).toEqual(["I (120) mujina: booting"]);

    mock.pushChunk("192.168.1.42\nmujina> ");
    await vi.advanceTimersByTimeAsync(10);
    expect(lines).toEqual(["I (120) mujina: booting", "I (125) net: ip=192.168.1.42"]);

    // Partial prompt without trailing newline flushes after 120ms idle timer
    await vi.advanceTimersByTimeAsync(150);
    expect(lines).toEqual([
      "I (120) mujina: booting",
      "I (125) net: ip=192.168.1.42",
      "mujina> ",
    ]);

    await session.stop();
    expect(session.isRunning).toBe(false);
    expect(mock.isOpen()).toBe(false);
  });

  it("sends commands with CRLF and releases writer lock, and pulses DTR/RTS for reset", async () => {
    const mock = createMockSerialPort();
    const session = new SerialMonitorSession();

    await session.start(mock.port, {
      onLine: () => {},
    });

    await session.send("status");
    await session.send("raw", { appendCrLf: false });
    expect(mock.writtenChunks).toEqual(["status\r\n", "raw"]);

    const resetPromise = session.pulseReset();
    await vi.advanceTimersByTimeAsync(110);
    await resetPromise;

    expect(mock.signalsHistory).toEqual([
      { dataTerminalReady: false, requestToSend: true },
      { dataTerminalReady: false, requestToSend: false },
    ]);

    await session.stop();
    // Port must be cleanly closed and unlocked after stop()
    expect(mock.port.close).toHaveBeenCalledTimes(1);
    expect(mock.port.readable?.locked).toBe(false);
    expect(mock.port.writable?.locked).toBe(false);
  });

  it("redacts sensitive Wi-Fi and pool passwords in serial input logs", () => {
    expect(redactSerialInput("status")).toBe("status");
    expect(redactSerialInput("wifi_pass MySecret123")).toBe("wifi_pass ***");
    expect(redactSerialInput("set_wifi HomeNet SuperSecret")).toBe("set_wifi HomeNet ***");
    expect(redactSerialInput('{"wifi_pass":"Hidden!"}')).toBe('{"wifi_pass":"***"}');
    expect(redactSerialInput("pool_pass=SecretPool")).toBe("pool_pass=***");
  });
});
