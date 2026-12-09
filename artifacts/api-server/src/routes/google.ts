import { Router, type IRouter } from "express";

const router: IRouter = Router();

// In-memory token store (demo only — resets on server restart)
let tokenData: {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
} | null = null;

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI ?? "";
const SCOPES = "https://www.googleapis.com/auth/calendar.readonly";

router.get("/google/status", (_req, res): void => {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    res.json({ connected: false, reason: "credentials_missing" });
    return;
  }
  if (!tokenData || Date.now() > tokenData.expiresAt) {
    res.json({ connected: false, reason: "not_connected" });
    return;
  }
  res.json({ connected: true });
});

router.get("/google/auth", (_req, res): void => {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    res
      .status(400)
      .json({ error: "Google Calendar credentials are not configured." });
    return;
  }
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    prompt: "consent",
  });
  res.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
});

router.get("/google/callback", async (req, res): Promise<void> => {
  const { code, error } = req.query as { code?: string; error?: string };
  if (error || !code) {
    res.status(400).json({ error: error ?? "No authorization code received" });
    return;
  }
  if (!CLIENT_ID || !CLIENT_SECRET) {
    res
      .status(400)
      .json({ error: "Google Calendar credentials are not configured." });
    return;
  }
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        redirect_uri: REDIRECT_URI,
        grant_type: "authorization_code",
      }).toString(),
    });
    const data = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
    };
    if (!tokenRes.ok || !data.access_token) {
      throw new Error(data.error ?? "Failed to exchange token");
    }
    tokenData = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    res.redirect("/");
  } catch (err) {
    req.log.error({ err }, "Google OAuth callback error");
    res.status(500).json({ error: "OAuth exchange failed" });
  }
});

router.get("/google/calendars", async (req, res): Promise<void> => {
  if (!tokenData || Date.now() > tokenData.expiresAt) {
    res.status(401).json({ error: "Not connected to Google Calendar" });
    return;
  }
  try {
    const r = await fetch(
      "https://www.googleapis.com/calendar/v3/users/me/calendarList",
      { headers: { Authorization: `Bearer ${tokenData.accessToken}` } }
    );
    const data = await r.json();
    res.json(data);
  } catch (err) {
    req.log.error({ err }, "Google calendars fetch error");
    res.status(500).json({ error: "Failed to fetch calendars" });
  }
});

router.get("/google/events", async (req, res): Promise<void> => {
  if (!tokenData || Date.now() > tokenData.expiresAt) {
    res.status(401).json({ error: "Not connected to Google Calendar" });
    return;
  }
  const { timeMin, timeMax, calendarId = "primary" } = req.query as {
    timeMin?: string;
    timeMax?: string;
    calendarId?: string;
  };
  try {
    const params = new URLSearchParams({
      singleEvents: "true",
      orderBy: "startTime",
    });
    if (timeMin) params.set("timeMin", timeMin);
    if (timeMax) params.set("timeMax", timeMax);
    const r = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      { headers: { Authorization: `Bearer ${tokenData.accessToken}` } }
    );
    const data = await r.json();
    res.json(data);
  } catch (err) {
    req.log.error({ err }, "Google events fetch error");
    res.status(500).json({ error: "Failed to fetch events" });
  }
});

router.post("/google/disconnect", (_req, res): void => {
  tokenData = null;
  res.json({ disconnected: true });
});

export default router;
