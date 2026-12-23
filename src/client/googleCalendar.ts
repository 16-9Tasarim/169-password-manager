export type GoogleCalendarEvent = { id: string; title: string; date: string };

const TOKEN_KEY = "pm169-gcal-token";

export function googleClientId() {
  return (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "").trim();
}

export function readGoogleToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function clearGoogleToken() {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

function saveGoogleToken(token: string) {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export async function connectGoogleCalendar() {
  const clientId = googleClientId();
  if (!clientId) throw new Error("google_client_missing");
  await loadGis();
  const token = await new Promise<string>((resolve, reject) => {
    const google = (window as unknown as { google?: { accounts?: { oauth2?: { initTokenClient: (opts: Record<string, unknown>) => { requestAccessToken: () => void } } } } }).google;
    const client = google?.accounts?.oauth2?.initTokenClient({
      client_id: clientId,
      scope: "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly",
      callback: (response: { access_token?: string; error?: string }) => {
        if (response.access_token) resolve(response.access_token);
        else reject(new Error(response.error || "google_auth"));
      },
    });
    if (!client) reject(new Error("google_auth"));
    else client.requestAccessToken();
  });
  saveGoogleToken(token);
  return token;
}

async function loadGis() {
  if ((window as unknown as { google?: { accounts?: unknown } }).google?.accounts) return;
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("google_auth"));
    document.head.appendChild(script);
  });
}

export async function listGoogleEvents(token: string): Promise<GoogleCalendarEvent[]> {
  const timeMin = new Date().toISOString();
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=40&timeMin=${encodeURIComponent(timeMin)}`;
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error("google_calendar");
  const data = (await response.json()) as { items?: { id?: string; summary?: string; start?: { date?: string; dateTime?: string } }[] };
  return (data.items || []).map((item) => ({
    id: String(item.id || crypto.randomUUID()),
    title: String(item.summary || "Google etkinliği").slice(0, 80),
    date: String(item.start?.date || item.start?.dateTime || "").slice(0, 10),
  })).filter((item) => item.date);
}

export async function pushGoogleEvent(token: string, title: string, date: string) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const response = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      summary: title.slice(0, 80),
      description: "169 Password Manager reminder. No secrets are included.",
      start: { date },
      end: { date: next.toISOString().slice(0, 10) },
    }),
  });
  if (!response.ok) throw new Error("google_calendar");
}
