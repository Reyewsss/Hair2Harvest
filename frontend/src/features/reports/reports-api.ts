import { api } from "@/lib/api";

export interface SensorReportReading {
  deviceId: string;
  timestamp: string;
  temperature: number;
  moisture: number;
  ec: number;
  ph: number;
  nitrogen: number;
  phosphorus: number;
  potassium: number;
  ammonia: number | null;
}

export interface SensorReportResponse {
  success: boolean;
  total: number;
  truncated: boolean;
  readings: SensorReportReading[];
  summary: {
    count: number;
    averages: {
      temperature: number | null;
      moisture: number | null;
      ec: number | null;
      ph: number | null;
      nitrogen: number | null;
      phosphorus: number | null;
      potassium: number | null;
      ammonia: number | null;
    };
  };
}

export const reportsApi = {
  /** ESP32 compost readings for a date range (YYYY-MM-DD, inclusive; "" = no limit). */
  sensors: ({ from, to }: { from: string; to: string }) => {
    const params = new URLSearchParams();
    if (from) params.set("startDate", from);
    if (to) params.set("endDate", to);
    const query = params.toString();
    return api<SensorReportResponse>(`/reports/sensors${query ? `?${query}` : ""}`);
  },
};
