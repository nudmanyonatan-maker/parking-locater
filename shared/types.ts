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

export interface LatLng {
  lat: number;
  lng: number;
}

/** What is saved for one car (GET /api/car). `home` is null until its owner sets it. */
export interface CarState {
  home: LatLng | null;
  spot: CarSpot | null;
}

/** Where a car is parked (one spot per car; KV key "spot:<key>"). Times are epoch ms. */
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
