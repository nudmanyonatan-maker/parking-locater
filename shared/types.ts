// API contract shared by the Worker (worker/) and the React app (src/).
// Keep this file dependency-free so both sides can import it.

export interface HealthResponse {
  ok: boolean;
  time: string;
  version: string;
  checks: Record<string, { ok: boolean; detail?: string }>;
}

export interface ApiError {
  error: string;
  message: string;
  details?: unknown;
}

export interface PushConfigResponse {
  enabled: boolean;
  publicKey: string | null;
}

/** Where the car is parked (one at a time; KV key "spot"). Times are epoch ms. */
export interface CarSpot {
  lat: number;
  lng: number;
  note: string;
  /** Move the car by this time (street cleaning); the phone gets a reminder an hour before. */
  moveBy: number | null;
  createdAt: number;
  reminderSent: boolean;
  /** Street-cleaning block face the car is on (shared/cleaning.ts), if known. */
  faceId?: string | null;
}
