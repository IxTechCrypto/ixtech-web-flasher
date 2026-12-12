export interface QrMatrix {
  size: number;
  modules: boolean[][];
}

export interface QrSvgPath {
  viewBoxSize: number;
  pathD: string;
}

interface QrVersionSpec {
  size: number;
  dataCodewords: number;
  ecCodewords: number;
  alignmentCenter: number;
  darkModuleRow: number;
  maxPayloadBytes: number;
}

const V3_L: QrVersionSpec = {
  size: 29,
  dataCodewords: 55,
  ecCodewords: 15,
  alignmentCenter: 22,
  darkModuleRow: 21, // 4*3 + 9
  maxPayloadBytes: 53,
};

const V5_L: QrVersionSpec = {
  size: 37,
  dataCodewords: 108,
  ecCodewords: 26,
  alignmentCenter: 30,
  darkModuleRow: 29, // 4*5 + 9
  maxPayloadBytes: 106,
};

// Format info for Error Correction Level L (01) + Mask 0 (000) masked with 0x5412.
const FORMAT_INFO_L_MASK0 = 0b111011111000100;

export const MAX_QR_PAYLOAD_BYTES = V5_L.maxPayloadBytes;

function gfMul(a: number, b: number): number {
  let x = a & 0xff;
  let y = b & 0xff;
  let res = 0;
  for (let i = 0; i < 8; i++) {
    if ((y & 1) !== 0) {
      res ^= x;
    }
    const hi = x & 0x80;
    x = (x << 1) & 0xff;
    if (hi !== 0) {
      x ^= 0x1d; // x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
    }
    y >>= 1;
  }
  return res;
}

function rsGeneratorPoly(ecCodewords: number): Uint8Array {
  const gen = new Uint8Array(ecCodewords);
  gen[ecCodewords - 1] = 1;
  let root = 1;
  for (let i = 0; i < ecCodewords; i++) {
    for (let j = 0; j < ecCodewords; j++) {
      gen[j] = gfMul(gen[j], root);
      if (j + 1 < ecCodewords) {
        gen[j] ^= gen[j + 1];
      }
    }
    root = gfMul(root, 0x02);
  }
  return gen;
}

function rsRemainder(data: Uint8Array, ecCodewords: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCodewords);
  const rem = new Uint8Array(ecCodewords);
  for (let idx = 0; idx < data.length; idx++) {
    const factor = data[idx] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCodewords - 1] = 0;
    for (let j = 0; j < ecCodewords; j++) {
      rem[j] ^= gfMul(gen[j], factor);
    }
  }
  return rem;
}

function buildCodewords(payload: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const bits = new Uint8Array(spec.dataCodewords);
  let bitIdx = 0;
  const maxBits = spec.dataCodewords * 8;

  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) {
      if (bitIdx < maxBits) {
        const bit = (val >> i) & 1;
        bits[bitIdx >> 3] |= bit << (7 - (bitIdx & 7));
        bitIdx++;
      }
    }
  };

  // Byte mode indicator (0100) + 8-bit length count (valid for versions 1..9)
  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (let i = 0; i < payload.length; i++) {
    pushBits(payload[i], 8);
  }

  // Terminator (up to 4 zero bits) then pad to byte boundary
  const remBits = Math.max(0, maxBits - bitIdx);
  pushBits(0, Math.min(remBits, 4));
  while (bitIdx % 8 !== 0) {
    pushBits(0, 1);
  }

  let byteIdx = bitIdx >> 3;
  const pads = [0xec, 0x11];
  let padI = 0;
  while (byteIdx < spec.dataCodewords) {
    bits[byteIdx] = pads[padI & 1];
    padI++;
    byteIdx++;
  }

  const ec = rsRemainder(bits, spec.ecCodewords);
  const out = new Uint8Array(spec.dataCodewords + spec.ecCodewords);
  out.set(bits, 0);
  out.set(ec, spec.dataCodewords);
  return out;
}

function makeGrid(size: number): boolean[][] {
  return Array.from({ length: size }, () => Array<boolean>(size).fill(false));
}

function setFunc(
  grid: boolean[][],
  isFunc: boolean[][],
  r: number,
  c: number,
  val: boolean,
): void {
  const size = grid.length;
  if (r >= 0 && c >= 0 && r < size && c < size) {
    grid[r][c] = val;
    isFunc[r][c] = true;
  }
}

function placeFinderAndSeparators(
  grid: boolean[][],
  isFunc: boolean[][],
  top: number,
  left: number,
): void {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr;
      const c = left + dc;
      if (dr < 0 || dr > 6 || dc < 0 || dc > 6) {
        setFunc(grid, isFunc, r, c, false);
      } else {
        const dEdge = Math.min(dr, 6 - dr, dc, 6 - dc);
        const dark = dEdge === 0 || dEdge >= 2;
        setFunc(grid, isFunc, r, c, dark);
      }
    }
  }
}

function placeAlignment(
  grid: boolean[][],
  isFunc: boolean[][],
  cr: number,
  cc: number,
): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setFunc(grid, isFunc, cr + dr, cc + dc, dist !== 1);
    }
  }
}

function placeTimingAndDark(
  grid: boolean[][],
  isFunc: boolean[][],
  darkModuleRow: number,
): void {
  const size = grid.length;
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    if (!isFunc[6][i]) {
      setFunc(grid, isFunc, 6, i, dark);
    }
    if (!isFunc[i][6]) {
      setFunc(grid, isFunc, i, 6, dark);
    }
  }
  setFunc(grid, isFunc, darkModuleRow, 8, true);
}

function reserveFormatAreas(isFunc: boolean[][]): void {
  const size = isFunc.length;
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      isFunc[8][i] = true;
      isFunc[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunc[8][size - 1 - i] = true;
  }
  for (let i = 0; i < 7; i++) {
    isFunc[size - 1 - i][8] = true;
  }
}

function placeDataBits(
  grid: boolean[][],
  isFunc: boolean[][],
  codewords: Uint8Array,
): void {
  const size = grid.length;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let col = size - 1;
  let upward = true;

  while (col >= 0) {
    if (col === 6) {
      col -= 1; // skip vertical timing strip
    }
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (!isFunc[row][c]) {
          const bit =
            bitIdx < totalBits
              ? ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) !== 0
              : false;
          grid[row][c] = bit;
          bitIdx++;
        }
      }
    }
    upward = !upward;
    col -= 2;
  }
}

function applyMask0(grid: boolean[][], isFunc: boolean[][]): void {
  const size = grid.length;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isFunc[r][c] && (r + c) % 2 === 0) {
        grid[r][c] = !grid[r][c];
      }
    }
  }
}

function writeFormatInfo(grid: boolean[][]): void {
  const size = grid.length;
  const bits = FORMAT_INFO_L_MASK0;
  for (let i = 0; i < 15; i++) {
    const dark = ((bits >> i) & 1) !== 0;
    if (i < 6) {
      grid[i][8] = dark;
    } else if (i < 8) {
      grid[i + 1][8] = dark;
    } else {
      grid[size - 15 + i][8] = dark;
    }

    if (i < 8) {
      grid[8][size - 1 - i] = dark;
    } else if (i < 9) {
      grid[8][7] = dark;
    } else {
      grid[8][14 - i] = dark;
    }
  }
}

export function encodeQrMatrix(text: string): QrMatrix {
  const rawBytes = new TextEncoder().encode(text);
  const spec = rawBytes.length <= V3_L.maxPayloadBytes ? V3_L : V5_L;
  const payload =
    rawBytes.length > spec.maxPayloadBytes
      ? rawBytes.subarray(0, spec.maxPayloadBytes)
      : rawBytes;

  const codewords = buildCodewords(payload, spec);
  const grid = makeGrid(spec.size);
  const isFunc = makeGrid(spec.size);

  placeFinderAndSeparators(grid, isFunc, 0, 0);
  placeFinderAndSeparators(grid, isFunc, 0, spec.size - 7);
  placeFinderAndSeparators(grid, isFunc, spec.size - 7, 0);
  placeAlignment(grid, isFunc, spec.alignmentCenter, spec.alignmentCenter);
  placeTimingAndDark(grid, isFunc, spec.darkModuleRow);
  reserveFormatAreas(isFunc);

  placeDataBits(grid, isFunc, codewords);
  applyMask0(grid, isFunc);
  writeFormatInfo(grid);

  return { size: spec.size, modules: grid };
}

export function renderQrSvgPath(
  matrix: QrMatrix,
  quietZone = 2,
): QrSvgPath {
  const parts: string[] = [];
  for (let r = 0; r < matrix.size; r++) {
    const row = matrix.modules[r];
    for (let c = 0; c < matrix.size; c++) {
      if (row[c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  return {
    viewBoxSize: matrix.size + quietZone * 2,
    pathD: parts.join(""),
  };
}
