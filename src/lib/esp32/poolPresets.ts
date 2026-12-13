export type StratumProtocol = "sv1" | "sv2";

export interface PoolPreset {
  id: string;
  name: string;
  host: string;
  port: number;
  protocol: StratumProtocol;
  sv2AuthorityPubkey?: string;
  sv1Fallback?: { host: string; port: number };
}

export const POOL_PRESETS: PoolPreset[] = [
  { id: "ixtech-sv1", name: "Ix Tech Pool (SV1)", host: "ixtech-pool.xyz", port: 3456, protocol: "sv1" },
  {
    id: "ixtech-sv2",
    name: "Ix Tech Pool (SV2)",
    host: "ixtech-pool.xyz",
    port: 3457,
    protocol: "sv2",
    sv2AuthorityPubkey: "9bf3NHhq1WKhc9PSrULQKuNAVFj2bu23uWGYxveSF3Pq3d8qoUk",
    sv1Fallback: { host: "ixtech-pool.xyz", port: 3456 },
  },
  { id: "ckpool-us", name: "Solo CKPool", host: "solo.ckpool.org", port: 3333, protocol: "sv1" },
  { id: "ckpool-eu", name: "Solo CKPool (EU)", host: "eusolo.ckpool.org", port: 3333, protocol: "sv1" },
  { id: "parasite", name: "Parasite Pool", host: "parasite.wtf", port: 42069, protocol: "sv1" },
  { id: "public-pool", name: "Public Pool", host: "public-pool.io", port: 21496, protocol: "sv1" },
  { id: "ocean", name: "Ocean", host: "mine.ocean.xyz", port: 3334, protocol: "sv1" },
];

export const DEFAULT_POOL_PRESET: PoolPreset = POOL_PRESETS[0];

export function matchPoolPresetId(host: string, port: number | string): string {
  const cleanHost = host.trim().toLowerCase();
  const numPort = typeof port === "number" ? port : Number(String(port).trim());
  const found = POOL_PRESETS.find((p) => p.host.toLowerCase() === cleanHost && p.port === numPort);
  return found ? found.id : "custom";
}
