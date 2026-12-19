/**
 * Base URL of the backend (Express server on Cloud Run).
 *
 * - Local dev / Cloud Run serving the SPA itself: leave VITE_API_BASE unset,
 *   requests go to the same origin ("/api/...").
 * - GitHub Pages build: set VITE_API_BASE to the Cloud Run URL, e.g.
 *   https://ao-predicted-xxxx.europe-west2.run.app (no trailing slash).
 */
export const API_BASE: string = (import.meta.env.VITE_API_BASE ?? "").replace(/\/+$/, "");

export const apiUrl = (path: string) => `${API_BASE}${path}`;
