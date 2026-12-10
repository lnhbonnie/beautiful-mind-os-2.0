// Vercel serverless entry: the same Express app, exported as a request handler.
// Routes stay under /api/*, matching the frontend's fetch("/api/...") calls.
import app from "./app";

export default app;
