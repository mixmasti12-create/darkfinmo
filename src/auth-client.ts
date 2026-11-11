import { createClient } from "@neondatabase/neon-js";

const authUrl = import.meta.env.VITE_NEON_AUTH_URL?.trim() ?? "";
const dataApiUrl = import.meta.env.VITE_NEON_DATA_API_URL?.trim() ?? "";

export const authConfigured = Boolean(authUrl && dataApiUrl);

export const neonClient = authConfigured
  ? createClient({
      auth: { url: authUrl },
      dataApi: { url: dataApiUrl },
    })
  : null;
