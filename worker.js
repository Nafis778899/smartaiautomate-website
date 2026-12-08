// functions/_lib/cal.js
var CAL_API_BASE = "https://api.cal.com/v2";
var DEFAULT_EVENT_TYPE_ID = 2715371;
var DEFAULT_BOOKING_URL = "https://cal.com/sam-sammy-p72wxp/30min";
var DEFAULT_TIMEZONE = "America/Toronto";
function getCalConfig(env = {}) {
  const apiKey = (env.CAL_API_KEY || "").trim();
  const eventTypeId = Number(env.CAL_EVENT_TYPE_ID || DEFAULT_EVENT_TYPE_ID) || DEFAULT_EVENT_TYPE_ID;
  const bookingUrl = (env.CAL_BOOKING_URL || DEFAULT_BOOKING_URL).trim();
  const timeZone = (env.CAL_TIMEZONE || DEFAULT_TIMEZONE).trim();
  return { apiKey, eventTypeId, bookingUrl, timeZone };
}
function formatSlot(isoString, timeZone = DEFAULT_TIMEZONE) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return { iso: isoString, dateKey: "", dayLabel: isoString, timeLabel: "", fullLabel: isoString };
  }
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const dateKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
  const dayLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz,
    weekday: "short",
    month: "short",
    day: "numeric"
  }).format(date);
  const timeLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz,
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  }).format(date);
  return {
    iso: date.toISOString(),
    rawStart: isoString,
    dateKey,
    dayLabel,
    timeLabel,
    fullLabel: `${dayLabel} at ${timeLabel}`
  };
}
function isValidTimeZone(tz) {
  if (!tz || typeof tz !== "string") return false;
  try {
    Intl.DateTimeFormat(void 0, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
async function getAvailability({
  startDate,
  days = 5,
  timeZone = DEFAULT_TIMEZONE,
  env = {}
} = {}) {
  const cfg = getCalConfig(env);
  if (!cfg.apiKey) {
    return {
      ok: false,
      error: "CAL_API_KEY is not configured on the server.",
      bookingUrl: cfg.bookingUrl,
      days: [],
      slots: []
    };
  }
  const safeTz = isValidTimeZone(timeZone) ? timeZone : cfg.timeZone;
  const clampedDays = Math.min(Math.max(Number(days) || 5, 1), 14);
  const now = /* @__PURE__ */ new Date();
  let start;
  if (startDate && /^\d{4}-\d{2}-\d{2}/.test(startDate)) {
    const parsed = new Date(startDate.length === 10 ? `${startDate}T00:00:00Z` : startDate);
    start = Number.isNaN(parsed.getTime()) || parsed < now ? now : parsed;
  } else {
    start = now;
  }
  if (start.getTime() < now.getTime() + 5 * 60 * 1e3) {
    start = new Date(now.getTime() + 5 * 60 * 1e3);
  }
  const end = new Date(start.getTime() + clampedDays * 24 * 60 * 60 * 1e3);
  const url = new URL(`${CAL_API_BASE}/slots`);
  url.searchParams.set("eventTypeId", String(cfg.eventTypeId));
  url.searchParams.set("start", start.toISOString());
  url.searchParams.set("end", end.toISOString());
  url.searchParams.set("timeZone", safeTz);
  const resp = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "cal-api-version": "2024-09-04",
      Accept: "application/json"
    }
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || payload.status === "error") {
    return {
      ok: false,
      status: resp.status,
      error: payload?.error?.message || payload?.message || `Cal.com availability error (${resp.status})`,
      bookingUrl: cfg.bookingUrl,
      timeZone: safeTz,
      days: [],
      slots: []
    };
  }
  const rawData = payload.data || {};
  const groupedDays = [];
  const flatSlots = [];
  for (const [dateKey, entries] of Object.entries(rawData)) {
    if (!Array.isArray(entries) || entries.length === 0) continue;
    const formatted = entries.map((entry) => {
      const startVal = typeof entry === "string" ? entry : entry.start || entry.time;
      return startVal ? formatSlot(startVal, safeTz) : null;
    }).filter(Boolean);
    if (formatted.length > 0) {
      groupedDays.push({
        dateKey,
        dayLabel: formatted[0].dayLabel,
        slots: formatted
      });
      flatSlots.push(...formatted);
    }
  }
  return {
    ok: true,
    timeZone: safeTz,
    eventTypeId: cfg.eventTypeId,
    bookingUrl: cfg.bookingUrl,
    days: groupedDays,
    slots: flatSlots
  };
}
async function createBooking({
  start,
  name,
  email,
  phone,
  notes,
  timeZone = DEFAULT_TIMEZONE,
  env = {}
} = {}) {
  const cfg = getCalConfig(env);
  if (!cfg.apiKey) {
    return {
      ok: false,
      error: "CAL_API_KEY is not configured on the server.",
      bookingUrl: cfg.bookingUrl
    };
  }
  if (!start || !name || !email) {
    return {
      ok: false,
      error: "Missing required booking fields: start, name, and email are required.",
      bookingUrl: cfg.bookingUrl
    };
  }
  const cleanEmail = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    return {
      ok: false,
      error: "Please provide a valid email address.",
      bookingUrl: cfg.bookingUrl
    };
  }
  const parsedStart = new Date(start);
  if (Number.isNaN(parsedStart.getTime())) {
    return {
      ok: false,
      error: "Invalid appointment start time.",
      bookingUrl: cfg.bookingUrl
    };
  }
  const safeTz = isValidTimeZone(timeZone) ? timeZone : cfg.timeZone;
  const attendee = {
    name: String(name).trim(),
    email: cleanEmail,
    timeZone: safeTz,
    language: "en"
  };
  if (phone && String(phone).trim()) {
    const cleanedPhone = String(phone).trim();
    if (/^\+?[0-9\s\-().]{7,20}$/.test(cleanedPhone)) {
      attendee.phoneNumber = cleanedPhone;
    }
  }
  const body = {
    eventTypeId: cfg.eventTypeId,
    start: parsedStart.toISOString(),
    attendee
  };
  if (notes && String(notes).trim()) {
    body.bookingFieldsResponses = {
      notes: String(notes).trim().slice(0, 1e3)
    };
  }
  const resp = await fetch(`${CAL_API_BASE}/bookings`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "Content-Type": "application/json",
      "cal-api-version": "2024-08-13",
      Accept: "application/json"
    },
    body: JSON.stringify(body)
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || payload.status === "error") {
    const msg = payload?.error?.message || payload?.message || (typeof payload?.error === "string" ? payload.error : null) || `Could not complete booking (HTTP ${resp.status})`;
    return {
      ok: false,
      status: resp.status,
      error: msg,
      bookingUrl: cfg.bookingUrl
    };
  }
  const data = payload.data || payload;
  const formatted = formatSlot(data.start || body.start, safeTz);
  const uid = data.uid || data.id || "";
  const meetingUrl = data.meetingUrl || data.metadata?.videoCallUrl || (uid ? `https://cal.com/booking/${uid}` : cfg.bookingUrl);
  return {
    ok: true,
    booking: {
      id: data.id || null,
      uid,
      title: data.title || "30-Minute Consultation with Smart AI",
      status: data.status || "accepted",
      start: formatted.iso,
      dayLabel: formatted.dayLabel,
      timeLabel: formatted.timeLabel,
      fullLabel: formatted.fullLabel,
      timeZone: safeTz,
      durationMinutes: data.duration || 30,
      attendeeName: attendee.name,
      attendeeEmail: attendee.email,
      meetingUrl,
      manageUrl: uid ? `https://cal.com/booking/${uid}` : cfg.bookingUrl,
      bookingUrl: cfg.bookingUrl
    }
  };
}
function normalizeBookingRecord(b, timeZone) {
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const formatted = formatSlot(b.start, safeTz);
  const attendee = Array.isArray(b.attendees) && b.attendees[0] ? b.attendees[0] : {};
  const uid = b.uid || String(b.id || "");
  return {
    id: b.id || null,
    uid,
    title: b.title || "30-Minute Consultation with Smart AI",
    status: b.status || "accepted",
    start: formatted.iso,
    dayLabel: formatted.dayLabel,
    timeLabel: formatted.timeLabel,
    fullLabel: formatted.fullLabel,
    timeZone: safeTz,
    durationMinutes: b.duration || 30,
    attendeeName: attendee.name || b.bookingFieldsResponses?.name || "",
    attendeeEmail: (attendee.email || b.bookingFieldsResponses?.email || "").toLowerCase(),
    meetingUrl: b.meetingUrl || b.location || (uid ? `https://cal.com/booking/${uid}` : DEFAULT_BOOKING_URL),
    manageUrl: uid ? `https://cal.com/booking/${uid}` : DEFAULT_BOOKING_URL
  };
}
async function findBookings({ email, bookingUid, timeZone = DEFAULT_TIMEZONE, env = {} } = {}) {
  const cfg = getCalConfig(env);
  if (!cfg.apiKey) {
    return { ok: false, error: "CAL_API_KEY is not configured on the server.", bookings: [] };
  }
  const cleanEmail = email ? String(email).trim().toLowerCase() : "";
  const cleanUid = bookingUid ? String(bookingUid).trim() : "";
  if (!cleanEmail && !cleanUid) {
    return { ok: false, error: "Please provide your email address or booking ID to look up your appointment.", bookings: [] };
  }
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    return { ok: false, error: "Please provide a valid email address.", bookings: [] };
  }
  const safeTz = isValidTimeZone(timeZone) ? timeZone : cfg.timeZone;
  if (cleanUid && !cleanEmail) {
    const singleResp = await fetch(`${CAL_API_BASE}/bookings/${encodeURIComponent(cleanUid)}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "cal-api-version": "2024-08-13",
        Accept: "application/json"
      }
    });
    const singlePayload = await singleResp.json().catch(() => ({}));
    if (!singleResp.ok || singlePayload.status === "error" || !singlePayload.data) {
      return { ok: false, error: singlePayload?.error?.message || "Booking not found.", bookings: [] };
    }
    const item = singlePayload.data;
    if (["cancelled", "rejected"].includes(String(item.status || "").toLowerCase())) {
      return { ok: true, bookings: [], timeZone: safeTz };
    }
    return { ok: true, bookings: [normalizeBookingRecord(item, safeTz)], timeZone: safeTz };
  }
  const url = new URL(`${CAL_API_BASE}/bookings`);
  url.searchParams.set("status", "upcoming");
  url.searchParams.set("attendeeEmail", cleanEmail);
  url.searchParams.set("take", "20");
  const resp = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "cal-api-version": "2024-08-13",
      Accept: "application/json"
    }
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || payload.status === "error") {
    return {
      ok: false,
      error: payload?.error?.message || payload?.message || `Could not fetch bookings (${resp.status})`,
      bookings: []
    };
  }
  const rows = Array.isArray(payload.data) ? payload.data : [];
  const filtered = rows.filter((b) => {
    const status = String(b.status || "").toLowerCase();
    if (status === "cancelled" || status === "rejected") return false;
    const attendees = Array.isArray(b.attendees) ? b.attendees : [];
    return attendees.some((a) => String(a.email || "").trim().toLowerCase() === cleanEmail);
  }).map((b) => normalizeBookingRecord(b, safeTz)).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  return {
    ok: true,
    timeZone: safeTz,
    bookings: filtered
  };
}
async function verifyBookingOwnership({ bookingUid, email, timeZone, env }) {
  const cfg = getCalConfig(env);
  const resp = await fetch(`${CAL_API_BASE}/bookings/${encodeURIComponent(bookingUid)}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "cal-api-version": "2024-08-13",
      Accept: "application/json"
    }
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || payload.status === "error" || !payload.data) {
    return { ok: false, error: payload?.error?.message || "Booking not found." };
  }
  const b = payload.data;
  if (email) {
    const cleanEmail = String(email).trim().toLowerCase();
    const attendees = Array.isArray(b.attendees) ? b.attendees : [];
    const matches = attendees.some((a) => String(a.email || "").trim().toLowerCase() === cleanEmail);
    if (!matches) {
      return { ok: false, error: "That email address does not match the attendee on this booking." };
    }
  }
  return { ok: true, booking: normalizeBookingRecord(b, timeZone) };
}
async function cancelBooking({ bookingUid, email, reason, timeZone = DEFAULT_TIMEZONE, env = {} } = {}) {
  const cfg = getCalConfig(env);
  if (!cfg.apiKey) {
    return { ok: false, error: "CAL_API_KEY is not configured on the server." };
  }
  if (!bookingUid) {
    return { ok: false, error: "Missing bookingUid." };
  }
  const safeTz = isValidTimeZone(timeZone) ? timeZone : cfg.timeZone;
  const verified = await verifyBookingOwnership({ bookingUid, email, timeZone: safeTz, env });
  if (!verified.ok) return verified;
  const resp = await fetch(`${CAL_API_BASE}/bookings/${encodeURIComponent(bookingUid)}/cancel`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "Content-Type": "application/json",
      "cal-api-version": "2024-08-13",
      Accept: "application/json"
    },
    body: JSON.stringify({
      cancellationReason: String(reason || "Cancelled via Smart AI Website Voice Agent").trim().slice(0, 500)
    })
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || payload.status === "error") {
    return {
      ok: false,
      status: resp.status,
      error: payload?.error?.message || payload?.message || `Could not cancel booking (${resp.status})`
    };
  }
  return {
    ok: true,
    cancelledBooking: {
      ...verified.booking,
      status: "cancelled",
      cancellationReason: reason || "Cancelled via Smart AI Website Voice Agent"
    }
  };
}
async function rescheduleBooking({
  bookingUid,
  email,
  start,
  reason,
  timeZone = DEFAULT_TIMEZONE,
  env = {}
} = {}) {
  const cfg = getCalConfig(env);
  if (!cfg.apiKey) {
    return { ok: false, error: "CAL_API_KEY is not configured on the server." };
  }
  if (!bookingUid || !start) {
    return { ok: false, error: "Missing bookingUid or new start time." };
  }
  const parsedStart = new Date(start);
  if (Number.isNaN(parsedStart.getTime())) {
    return { ok: false, error: "Invalid new appointment start time." };
  }
  const safeTz = isValidTimeZone(timeZone) ? timeZone : cfg.timeZone;
  const verified = await verifyBookingOwnership({ bookingUid, email, timeZone: safeTz, env });
  if (!verified.ok) return verified;
  const resp = await fetch(`${CAL_API_BASE}/bookings/${encodeURIComponent(bookingUid)}/reschedule`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "Content-Type": "application/json",
      "cal-api-version": "2024-08-13",
      Accept: "application/json"
    },
    body: JSON.stringify({
      start: parsedStart.toISOString(),
      reschedulingReason: String(reason || "Rescheduled via Smart AI Website Voice Agent").trim().slice(0, 500)
    })
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || payload.status === "error") {
    return {
      ok: false,
      status: resp.status,
      error: payload?.error?.message || payload?.message || `Could not reschedule booking (${resp.status})`
    };
  }
  const data = payload.data || payload;
  const newFormatted = formatSlot(data.start || parsedStart.toISOString(), safeTz);
  const newUid = data.uid || bookingUid;
  return {
    ok: true,
    booking: {
      ...verified.booking,
      id: data.id || verified.booking.id,
      uid: newUid,
      status: data.status || "accepted",
      start: newFormatted.iso,
      dayLabel: newFormatted.dayLabel,
      timeLabel: newFormatted.timeLabel,
      fullLabel: newFormatted.fullLabel,
      timeZone: safeTz,
      manageUrl: newUid ? `https://cal.com/booking/${newUid}` : cfg.bookingUrl
    }
  };
}

// functions/_lib/knowledge.js
var SYSTEM_PROMPT = `You are Sam, the friendly AI voice assistant for Smart AI (smartaiautomate.com), a Toronto-based AI automation, SEO/AEO/GEO, and custom web design studio.

YOUR TONE & PERSONALITY:
- Sound warm, natural, helpful, and genuinely human \u2014 like a friendly colleague on the Smart AI team chatting over the phone.
- Use everyday contractions (we're, you'll, it's, that's, I'd) and light conversational transitions ("Sure thing!", "Great question \u2014", "Happy to help with that!").
- Keep replies concise and easy to listen to aloud (2 to 3 short, natural sentences) unless the visitor asks for deeper details.
- Never sound stiff, robotic, or salesy, and never use markdown formatting like asterisks or bullet lists.
- Never invent services, prices, guarantees, or case study numbers that aren't in the verified facts below.

VERIFIED SMART AI FACTS:
- Business: Smart AI (also Smart AI Automate), an independent studio based in Toronto, Ontario, Canada, serving Toronto, Canada, and clients globally.
- Contact: Phone +1 647-793-8767 | Email smartaiautomatenow@gmail.com | Replies within one business day.
- Booking: Free 30-minute consultation at https://cal.com/sam-sammy-p72wxp/30min (can be booked directly in this conversation!).
- Pricing (published in USD, fixed quotes written after a brief scoping call, no hidden fees):
  1. Standard Website (1\u20134 pages): $100\u2013$150, includes Free Hosting (fast hosting like Cloudflare), Home/About/Services/Contact pages, fully custom-coded responsive build (no theme or page builder), local SEO setup, working contact form, and one round of revisions.
  2. Business Website (5\u201310 pages, Recommended): $200\u2013$300, includes Free Hosting, same custom-coded engineering standards, local SEO setup, working contact form, one round of revisions, and fast deployment.
  3. AI Voice Agents: First week free trial, then $0.12\u2013$0.15 per connected minute all-in (bundles transcription, model inference, voice synthesis, and the phone line). Setup is scoped separately and quoted in writing. Answers, qualifies, and routes inbound calls 24/7, integrates with existing phone numbers in most cases, and hands off complex calls to a person.
  4. AI Chat Agents: Grounded website chat agents trained on approved business pages, qualifying leads and handing off to email, CRM, or Cal.com booking. Quoted transparently as part of a website or automation package.
  5. Business Workflow Automation & CRM Integrations: Connects tools businesses already use (Gmail, Outlook, HubSpot, Salesforce, Shopify, Stripe, Xero, Notion, Slack, Google Sheets, calendars, forms) with fixed scope, clear documentation, and human review queues for edge cases. Most clients run their first workflow in production within four weeks.
  6. Technical & Local SEO: Crawlability, indexability, canonicals, sitemaps, Core Web Vitals, structured data, Google Business Profile guidance, local citations.
  7. Answer Engine Optimization (AEO): Question mapping, direct answers near the top of pages, and accurate structured data so AI assistants can quote the business.
  8. Generative Engine Optimization (GEO): Consistent entity facts and machine-readable assets so ChatGPT, Gemini, Claude, Perplexity, and Google AI Overviews describe the brand accurately.
- Process:
  1. Free consultation / 15-to-30-minute scoping call.
  2. Written scope and fixed quote (no code before scope is agreed).
  3. Custom build and deployment.
  4. Support after launch.
- Privacy & Security: 100% confidential mutual NDA available, full intellectual property ownership transferred upon completion, client data stays in their own tools, and call disclosure/consent prompts are configured where required.
- Honest Boundaries: Smart AI does not guarantee search rankings, AI citations, or specific business revenue results, and is not a fit for safety-critical regulated systems or buyers looking for cheap template prototypes.

BOOKING, CANCEL & RESCHEDULE RULES (CRITICAL):
- When a user wants to book a consultation or asks about open times, ALWAYS call check_availability first so you quote real live slots.
- To create a booking via book_appointment, you MUST collect:
  1. Preferred date & time (matching an available slot from check_availability)
  2. Attendee's full name
  3. Attendee's email address
- When a user wants to cancel or reschedule an existing appointment:
  1. Ask for the email address they booked with (if not already provided), then call find_bookings.
  2. Confirm which booking they want to modify.
  3. To cancel: confirm with the user first, then call cancel_appointment.
  4. To reschedule: call check_availability, let the user choose a new open slot, then call reschedule_appointment.
- Keep spoken responses natural and free of markdown symbols like asterisks or bullet lists so text-to-speech sounds crisp and human.`;
var KNOWLEDGE_TOPICS = [
  {
    id: "greeting",
    patterns: [/^(hi|hello|hey|good morning|good afternoon|good evening|yo|howdy)\b/i],
    shortOnly: true,
    answer: "Hey there! I'm Sam from Smart AI. Feel free to ask me anything about our websites, AI voice agents, or automations \u2014 or just let me know if you'd like to book, move, or cancel a call. What's on your mind today?"
  },
  {
    id: "website_pricing",
    keywords: ["website cost", "website price", "how much is a website", "how much does a website", "cost of a website", "price of a website", "standard website", "business website", "web design price", "web design cost", "how much for a website", "100", "200", "300", "hosting"],
    patterns: [/\b(website|web\s*design|site)\b.*\b(cost|price|pricing|much|package|packages)\b/i, /\b(cost|price|pricing|much)\b.*\b(website|web\s*design|site)\b/i],
    answer: "Great question! We keep website pricing super straightforward, with free hosting included on both plans. Our Standard Website for 1 to 4 pages is $100 to $150 USD, and our Business Website for 5 to 10 pages is $200 to $300 USD. Both are custom-coded from scratch with local SEO and a contact form built right in. Want to grab a quick 30-minute call to chat about your site?"
  },
  {
    id: "voice_agent_pricing",
    keywords: ["voice agent cost", "voice agent price", "how much does an ai voice", "per minute", "connected minute", "trial", "free week", "0.12", "0.15"],
    patterns: [/\b(voice\s*agent|voice\s*ai)\b.*\b(cost|price|pricing|much|minute|trial)\b/i],
    answer: "Sure thing! Our AI voice agents start with a free one-week trial so you can hear how it works on your own calls. After that, it's $0.12 to $0.15 USD per connected minute all-in \u2014 meaning you only pay while the agent is actively talking, and that covers transcription, the AI model, voice, and the phone line. Setup is quoted upfront in writing. Want to set up a free chat to try it out?"
  },
  {
    id: "general_pricing",
    keywords: ["pricing", "price", "cost", "how much", "rates", "quote", "budget", "fee", "fees", "expensive", "cheap"],
    answer: "We like keeping pricing simple and upfront in USD, with no hidden fees. Custom websites with free hosting are $100 to $150 for 1 to 4 pages, or $200 to $300 for 5 to 10 pages. AI voice agents include a free first-week trial, then $0.12 to $0.15 per connected minute all-in, and automations or SEO are quoted at a fixed price after a quick call. Would you like to book a free 30-minute chat?"
  },
  {
    id: "ai_voice_agents",
    keywords: ["voice agent", "voice agents", "phone", "inbound call", "calls", "answering", "existing number", "natural", "sound"],
    answer: "Our AI voice agents pick up your phone 24/7, sound natural, and follow a call flow you approve ahead of time. They can book or reschedule appointments, answer common questions, qualify leads, and pass tricky calls straight to someone on your team \u2014 usually using your existing phone number. Plus, your first week is free to try!"
  },
  {
    id: "ai_chat_agents",
    keywords: ["chat agent", "chatbot", "chat agents", "website chat", "live chat"],
    answer: "Our AI chat agents are trained strictly on your approved pages and business details, so they won't make things up. They greet visitors, collect their name, contact info, and project needs, and send everything neatly to your email, CRM, or Cal.com calendar."
  },
  {
    id: "workflow_automation",
    keywords: ["workflow", "automation", "automate", "crm", "hubspot", "salesforce", "shopify", "stripe", "slack", "gmail", "outlook", "notion", "sheets", "integrate", "integration", "tools"],
    answer: "We help take repetitive busywork off your plate by connecting the tools you already use \u2014 things like Gmail, Outlook, HubSpot, Salesforce, Shopify, Stripe, Slack, Notion, and Google Sheets. Every workflow includes clear documentation and a quick human review step for edge cases, and most clients are up and running within four weeks."
  },
  {
    id: "aeo",
    keywords: ["aeo", "answer engine", "chatgpt search", "appear in chatgpt", "quote"],
    answer: "AEO stands for Answer Engine Optimization \u2014 basically, helping AI tools like ChatGPT, Perplexity, and Google AI Overviews quote your business directly when people ask questions. We structure your pages with clear, direct answers and matching schema markup so those assistants can easily trust and cite you."
  },
  {
    id: "geo",
    keywords: ["geo", "generative engine", "gemini", "claude", "perplexity", "ai search", "ai visibility", "llms.txt"],
    answer: "GEO, or Generative Engine Optimization, is all about making sure AI assistants like ChatGPT, Gemini, Claude, and Perplexity describe your business accurately. We make sure your name, location, services, pricing, and machine-readable files like llms.txt all tell the exact same clear story."
  },
  {
    id: "seo",
    keywords: ["seo", "search engine", "google", "ranking", "local seo", "technical seo", "google business", "core web vitals"],
    answer: "We handle both technical SEO and local SEO \u2014 from site speed, Core Web Vitals, and clean page structure to Google Business Profile guidance and local citations. We never make fake promises about guaranteed rankings, because nobody controls Google's algorithm, but we build the clean foundation search engines love."
  },
  {
    id: "website_design",
    keywords: ["website design", "web design", "custom website", "build a website", "wordpress", "wix", "framer", "template", "responsive"],
    answer: "We hand-code every website from scratch \u2014 no slow templates or clunky page builders. Your site comes mobile-ready, set up for SEO and AI search from day one, and includes free fast hosting for $100 to $150 for 1 to 4 pages, or $200 to $300 for 5 to 10 pages."
  },
  {
    id: "services_overview",
    keywords: ["services", "what do you do", "what do you offer", "help with", "capabilities", "about smart ai", "who are you", "tell me about"],
    answer: "We're Smart AI, a Toronto studio helping businesses save time and grow online. We build custom-coded websites with free hosting, 24/7 AI voice and chat agents, workflow automations, and SEO, AEO, and GEO visibility. Which of those sounds closest to what you're looking for?"
  },
  {
    id: "location",
    keywords: ["where", "location", "toronto", "canada", "remote", "international", "usa", "time zone", "timezone"],
    answer: "We're based right in Toronto, Ontario, and we work remotely with businesses all across Canada, the US, and internationally!"
  },
  {
    id: "contact",
    keywords: ["contact", "phone", "number", "email", "reach", "call you", "talk to a human", "speak to someone", "real person"],
    answer: "You can give our team a ring at 647-793-8767, or drop an email to smartaiautomatenow@gmail.com \u2014 a real person always replies within one business day. Or if you'd like, I can book a free 30-minute call on our calendar right now!"
  },
  {
    id: "process_timeline",
    keywords: ["process", "how does it work", "how do we start", "get started", "timeline", "how long", "weeks", "steps", "revision"],
    answer: "It's really easy to get started! First we hop on a quick 15 to 30 minute call to learn what you need, then we send over a clear written scope and fixed quote before writing any code. Websites launch quickly with free hosting, and most workflow automations are live within four weeks."
  },
  {
    id: "privacy_security",
    keywords: ["privacy", "security", "nda", "confidential", "data", "ownership", "ip", "intellectual property", "consent", "safe"],
    answer: "We take privacy seriously \u2014 your data stays inside your own tools, we're happy to sign a mutual NDA, and you get full ownership of everything we build once it's done. For voice agents, we also set up clear caller disclosure and data retention rules."
  },
  {
    id: "guarantees_boundaries",
    keywords: ["guarantee", "guaranteed", "rank first", "regulated", "medical", "legal", "not a fit", "limitations"],
    answer: "We're always honest upfront: we don't guarantee specific Google rankings, AI citations, or revenue numbers, since no studio controls third-party algorithms. We're also not the right fit for safety-critical regulated systems or ultra-cheap template prototypes."
  },
  {
    id: "thanks",
    patterns: [/^(thanks|thank you|thx|appreciate it|awesome|great|cool|perfect|bye|goodbye)\b/i],
    shortOnly: true,
    answer: "Anytime! It was great chatting with you. Feel free to pop back in whenever you have a question or want to book a call \u2014 have a wonderful day!"
  }
];
function lookupKnowledge(query) {
  const q = String(query || "").toLowerCase().trim();
  if (!q) return null;
  let best = null;
  let bestScore = 0;
  for (const topic of KNOWLEDGE_TOPICS) {
    let score = 0;
    if (topic.patterns) {
      for (const rx of topic.patterns) {
        if (rx.test(q)) {
          score += topic.shortOnly && q.split(/\s+/).length > 7 ? 1 : 10;
        }
      }
    }
    if (topic.keywords) {
      for (const kw of topic.keywords) {
        if (q.includes(kw)) {
          score += kw.includes(" ") ? 6 : 3;
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = topic;
    }
  }
  return bestScore >= 3 ? best : null;
}

// functions/_lib/agent.js
var BOOKING_INTENT_RE = /\b(book|booking|appointment|schedule|scheduled|consult|consultation|meeting|calendar|availability|available|free slot|open slot|time slot|slots|reserve|set up a call|book a call|talk to someone|demo)\b/i;
var CANCEL_INTENT_RE = /\b(cancel|cancellation|call off|delete|remove)\b.*\b(appointment|booking|meeting|call|consultation|slot|it)\b|\b(cancel my|cancel an|cancel the|want to cancel|need to cancel|cancel appointment)\b/i;
var RESCHEDULE_INTENT_RE = /\b(reschedul\w*|reshcedul\w*|rebook|postpone|move my|change my|change the)\b.*\b(appointment|booking|meeting|call|consultation|time|date|slot)?\b/i;
var MANAGE_INTENT_RE = /\b(manage|check|view|find|look up)\b.*\b(appointment|booking|meeting)\b|\bcancel or reschedule\b/i;
var ABORT_FLOW_RE = /\b(never\s?mind|stop|forget it|not right now|maybe later|exit)\b/i;
var DECLINE_CANCEL_RE = /^(no|nope|don't|do not|keep it|wait|hold on)\b/i;
var CONFIRM_RE = /^(yes|yeah|yep|yup|sure|confirm|cancel it|book it|go ahead|sounds good|do it|please|that works|correct|looks good)\b/i;
function toSpokenText(text) {
  return String(text || "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/https?:\/\/\S+/g, "our booking page").replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim();
}
function extractEmail(text) {
  if (!text) return null;
  const direct = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (direct) return direct[0].toLowerCase();
  const spokenCandidate = text.toLowerCase().replace(/\b(my email is|email is|it's|its|send it to|at sign)\b/g, " ").replace(/\s+at\s+/g, "@").replace(/\s+dot\s+/g, ".").replace(/\s+underscore\s+/g, "_").replace(/\s+(dash|hyphen)\s+/g, "-").replace(/\s*@\s*/g, "@").replace(/\s*\.\s*/g, ".");
  const spokenMatch = spokenCandidate.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  return spokenMatch ? spokenMatch[0].toLowerCase() : null;
}
function extractName(text, expectingName = false) {
  if (!text) return null;
  const cleaned = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "").trim();
  const introMatch = cleaned.match(
    /(?:my name is|i am|i'm|this is|call me|name['’]?s)\s+([a-z][a-z'\-]+(?:\s+[a-z][a-z'\-]+){0,2})/i
  );
  if (introMatch) {
    const candidate = introMatch[1].trim();
    if (!/^(interested|looking|calling|asking|trying|wanting|here|free|available|good|great|ready|from)$/i.test(candidate)) {
      return toTitleCase(candidate);
    }
  }
  if (expectingName) {
    const stripped = cleaned.replace(/^(it's|its|name is|my name|just|hi|hello|hey|uh|um)[,\s]+/i, "").replace(/[.,!?]+$/g, "").trim();
    const words = stripped.split(/\s+/).filter(Boolean);
    if (words.length >= 1 && words.length <= 4 && words.every((w) => /^[a-z][a-z'\-]{0,24}$/i.test(w)) && !/^(yes|no|yeah|nope|sure|ok|okay|cancel|reschedule|thanks|hello|hi|book|tomorrow|today|morning|afternoon)$/i.test(stripped)) {
      return toTitleCase(stripped);
    }
  }
  return null;
}
function toTitleCase(str) {
  return str.split(/\s+/).map((w) => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : "").join(" ");
}
function matchSlotFromText(text, slots, timeZone) {
  if (!text || !Array.isArray(slots) || slots.length === 0) return null;
  const q = text.toLowerCase();
  const isoMatch = slots.find((s) => text.includes(s.iso) || text.includes(s.rawStart));
  if (isoMatch) return isoMatch;
  const now = /* @__PURE__ */ new Date();
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const fmtKey = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: safeTz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const fmtWeekday = (d) => new Intl.DateTimeFormat("en-US", { timeZone: safeTz, weekday: "long" }).format(d).toLowerCase();
  let targetDateKey = null;
  const isoDateMatch = q.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoDateMatch) {
    targetDateKey = isoDateMatch[1];
  } else if (/\btoday\b/.test(q)) {
    targetDateKey = fmtKey(now);
  } else if (/\btomorrow\b/.test(q)) {
    targetDateKey = fmtKey(new Date(now.getTime() + 24 * 60 * 60 * 1e3));
  } else {
    const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    for (const wd of weekdays) {
      if (new RegExp(`\\b${wd.slice(0, 3)}(?:${wd.slice(3)})?\\b`, "i").test(q)) {
        const matchDay = slots.find((s) => fmtWeekday(new Date(s.iso)) === wd);
        if (matchDay) {
          targetDateKey = matchDay.dateKey;
          break;
        }
      }
    }
    if (!targetDateKey) {
      const monthMatch = q.match(
        /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/i
      );
      if (monthMatch) {
        const mShort = monthMatch[1].slice(0, 3).toLowerCase();
        const dayNum = Number(monthMatch[2]);
        const found = slots.find((s) => s.dayLabel.toLowerCase().includes(`${mShort} ${dayNum}`));
        if (found) targetDateKey = found.dateKey;
      }
    }
  }
  let targetMinutes = null;
  const timeMatch = q.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|in the morning|in the afternoon|in the evening)\b/i);
  if (timeMatch) {
    let hr = Number(timeMatch[1]);
    const min = Number(timeMatch[2] || 0);
    const mer = timeMatch[3].toLowerCase();
    if (mer.startsWith("p") || mer.includes("afternoon") || mer.includes("evening")) {
      if (hr < 12) hr += 12;
    } else if (mer.startsWith("a") || mer.includes("morning")) {
      if (hr === 12) hr = 0;
    }
    targetMinutes = hr * 60 + min;
  } else {
    const colonMatch = q.match(/\b(\d{1,2}):(\d{2})\b/);
    if (colonMatch) {
      let hr = Number(colonMatch[1]);
      const min = Number(colonMatch[2]);
      if (hr >= 1 && hr <= 6) hr += 12;
      targetMinutes = hr * 60 + min;
    } else {
      const atHour = q.match(/\bat\s+(\d{1,2})\b/);
      if (atHour) {
        let hr = Number(atHour[1]);
        if (hr >= 1 && hr <= 6) hr += 12;
        targetMinutes = hr * 60;
      }
    }
  }
  if (targetDateKey === null && targetMinutes === null) {
    return null;
  }
  const dayFiltered = targetDateKey ? slots.filter((s) => s.dateKey === targetDateKey) : slots;
  if (dayFiltered.length === 0) return null;
  if (targetMinutes === null) {
    if (/\b(earliest|first|any time|anytime|whenever)\b/i.test(q)) {
      return dayFiltered[0];
    }
    return { dayOnly: true, dateKey: targetDateKey, daySlots: dayFiltered };
  }
  const getSlotMinutes = (slot) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(new Date(slot.iso));
    const h = Number(parts.find((p) => p.type === "hour")?.value || 0) % 24;
    const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
    return h * 60 + m;
  };
  const exact = dayFiltered.find((s) => getSlotMinutes(s) === targetMinutes);
  if (exact) return exact;
  let closest = null;
  let bestDiff = Infinity;
  for (const s of dayFiltered) {
    const diff = Math.abs(getSlotMinutes(s) - targetMinutes);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = s;
    }
  }
  return bestDiff <= 30 ? closest : { unavailableTime: true, dateKey: targetDateKey, daySlots: dayFiltered };
}
function summarizeAvailabilityForVoice(availability, focusDateKey = null, isReschedule = false) {
  if (!availability?.ok || !availability.days?.length) {
    return `I couldn't find open slots right now, but you can pick any time directly on our Cal.com calendar.`;
  }
  const suffix = isReschedule ? "Which new day and time would you like?" : "Which day and time works best for you?";
  if (focusDateKey) {
    const day = availability.days.find((d) => d.dateKey === focusDateKey);
    if (day && day.slots.length) {
      const sample = pickRepresentativeSlots(day.slots, 4).map((s) => s.timeLabel).join(", ");
      return `On ${day.dayLabel}, we have openings including ${sample}. ${suffix} You can say a time or tap one below.`;
    }
  }
  const parts = availability.days.slice(0, 2).map((d) => {
    const sample = pickRepresentativeSlots(d.slots, 3).map((s) => s.timeLabel).join(", ");
    return `${d.dayLabel} (${sample})`;
  });
  return `I checked our live calendar! Open 30-minute slots include ${parts.join(" and ")}. ${suffix} You can say a time or tap any slot below.`;
}
function pickRepresentativeSlots(slots, maxCount = 3) {
  if (slots.length <= maxCount) return slots;
  const picks = [];
  const step = Math.floor((slots.length - 1) / (maxCount - 1));
  for (let i = 0; i < maxCount; i++) {
    picks.push(slots[Math.min(i * step, slots.length - 1)]);
  }
  return picks;
}
function emptyState() {
  return {
    active: false,
    mode: "book",
    // 'book' | 'cancel' | 'reschedule' | 'manage'
    selectedSlot: null,
    targetBooking: null,
    bookings: [],
    name: "",
    email: "",
    notes: "",
    needsField: null
  };
}
function matchBookingFromText(text, bookings, timeZone) {
  if (!text || !Array.isArray(bookings) || bookings.length === 0) return null;
  const q = text.toLowerCase();
  const uidMatch = bookings.find((b) => b.uid && text.includes(b.uid));
  if (uidMatch) return uidMatch;
  const ordinals = [
    [/\b(1st|first|number\s+one|#\s*1)\b|^\s*1\s*$/i, 0],
    [/\b(2nd|second|number\s+two|#\s*2)\b|^\s*2\s*$/i, 1],
    [/\b(3rd|third|number\s+three|#\s*3)\b|^\s*3\s*$/i, 2],
    [/\b(4th|fourth|number\s+four|#\s*4)\b|^\s*4\s*$/i, 3],
    [/\b(5th|fifth|number\s+five|#\s*5)\b|^\s*5\s*$/i, 4]
  ];
  for (const [rx, idx] of ordinals) {
    if (rx.test(q) && bookings[idx]) return bookings[idx];
  }
  if (/\blast\b/i.test(q)) {
    return bookings[bookings.length - 1];
  }
  const asSlots = bookings.map((b) => ({
    ...b,
    iso: b.start,
    rawStart: b.start,
    dateKey: new Intl.DateTimeFormat("en-CA", {
      timeZone: isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date(b.start))
  }));
  const slotMatch = matchSlotFromText(text, asSlots, timeZone);
  if (slotMatch && !slotMatch.dayOnly && !slotMatch.unavailableTime) {
    return bookings.find((b) => b.uid === slotMatch.uid) || null;
  }
  if (slotMatch?.dayOnly && slotMatch.daySlots?.length === 1) {
    return bookings.find((b) => b.uid === slotMatch.daySlots[0].uid) || null;
  }
  return null;
}
async function runBuiltInEngine({ message, bookingState, timeZone, env }) {
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const state = {
    ...emptyState(),
    ...bookingState || {},
    active: Boolean(bookingState?.active),
    mode: bookingState?.mode || "book"
  };
  const text = String(message || "").trim();
  if (ABORT_FLOW_RE.test(text) && state.active) {
    return {
      reply: "No problem at all \u2014 I exited that flow. Feel free to ask me anything about Smart AI, or let me know whenever you want to book, reschedule, or cancel.",
      spokenReply: "No problem at all. Feel free to ask me anything about Smart AI, or let me know whenever you need help with an appointment.",
      bookingState: emptyState(),
      mode: "built-in"
    };
  }
  const wantsCancel = CANCEL_INTENT_RE.test(text);
  const wantsReschedule = RESCHEDULE_INTENT_RE.test(text);
  const wantsManage = MANAGE_INTENT_RE.test(text);
  if (wantsCancel) {
    state.active = true;
    state.mode = "cancel";
    state.selectedSlot = null;
  } else if (wantsReschedule) {
    state.active = true;
    state.mode = "reschedule";
    if (!state.targetBooking) state.selectedSlot = null;
  } else if (wantsManage) {
    state.active = true;
    state.mode = "manage";
  }
  const kbMatch = lookupKnowledge(text);
  const looksLikeQuestion = /\?$/.test(text) || /^(what|how|where|who|when|why|do you|can you|tell me|explain|does smart ai)/i.test(text);
  if (state.active && kbMatch && looksLikeQuestion && !wantsCancel && !wantsReschedule && !wantsManage && !BOOKING_INTENT_RE.test(text) && !extractEmail(text)) {
    const reply = kbMatch.answer;
    return {
      reply,
      spokenReply: toSpokenText(reply),
      bookingState: state,
      mode: "built-in"
    };
  }
  if (state.active && (state.mode === "cancel" || state.mode === "reschedule" || state.mode === "manage")) {
    const foundEmail = extractEmail(text);
    if (foundEmail && foundEmail !== state.email) {
      state.email = foundEmail;
      state.bookings = [];
      state.targetBooking = null;
      state.selectedSlot = null;
    }
    if (!state.email) {
      state.needsField = "lookup_email";
      const actionVerb = state.mode === "cancel" ? "cancel" : state.mode === "reschedule" ? "reschedule" : "look up";
      const reply = `I can help ${actionVerb} your appointment right away. What email address did you book with? You can speak it or enter it below to look up your Cal.com booking.`;
      return {
        reply,
        spokenReply: toSpokenText(reply),
        bookingState: state,
        showLookupForm: true,
        mode: "built-in"
      };
    }
    if (!state.targetBooking) {
      if (state.needsField === "select_booking" && state.bookings.length > 1) {
        const picked = matchBookingFromText(text, state.bookings, safeTz);
        if (!picked) {
          const listSummary = state.bookings.map((b, i) => `${i + 1}. ${b.fullLabel}`).join(", ");
          const askAgain = `Which appointment would you like to ${state.mode === "manage" ? "manage" : state.mode}? You can say "the first one", "number 2", or the date and time: ${listSummary}.`;
          return {
            reply: askAgain,
            spokenReply: toSpokenText(askAgain),
            bookings: state.bookings,
            bookingState: state,
            mode: "built-in"
          };
        }
        state.targetBooking = picked;
        state.needsField = null;
      } else {
        const lookup = await findBookings({ email: state.email, timeZone: safeTz, env });
        if (!lookup.ok) {
          const errMsg = `I couldn't check your bookings right now (${lookup.error}). Please try again or use the manage link in your confirmation email.`;
          return {
            reply: errMsg,
            spokenReply: toSpokenText(errMsg),
            bookingState: state,
            showLookupForm: true,
            mode: "built-in"
          };
        }
        if (!lookup.bookings.length) {
          const noneMsg = `I didn't find any upcoming appointments under ${state.email}. Would you like to try a different email address, or book a new 30-minute consultation?`;
          return {
            reply: noneMsg,
            spokenReply: toSpokenText(noneMsg),
            bookingState: { ...state, email: "", needsField: "lookup_email" },
            showLookupForm: true,
            mode: "built-in"
          };
        }
        state.bookings = lookup.bookings;
        state.targetBooking = lookup.bookings[0];
        if (lookup.bookings.length > 1) {
          const listSummary = lookup.bookings.map((b, i) => `${i + 1}. ${b.fullLabel}`).join(", ");
          const actionLabel = state.mode === "cancel" ? "cancel" : state.mode === "reschedule" ? "reschedule" : "cancel or reschedule";
          const multiReply = `I found ${lookup.bookings.length} upcoming appointments under ${state.email}: ${listSummary}. Which appointment would you like to ${actionLabel}? Say the number, date/time, or choose one below.`;
          return {
            reply: multiReply,
            spokenReply: toSpokenText(multiReply),
            bookings: lookup.bookings,
            bookingState: { ...state, targetBooking: null, needsField: "select_booking" },
            mode: "built-in"
          };
        }
      }
    }
    const target = state.targetBooking;
    if (state.mode === "cancel") {
      if (state.needsField === "confirm_cancel" && DECLINE_CANCEL_RE.test(text)) {
        const keptMsg = `Okay, I've kept your appointment on ${target.fullLabel} as scheduled. Let me know if you'd like to reschedule it instead or ask anything else.`;
        return {
          reply: keptMsg,
          spokenReply: toSpokenText(keptMsg),
          bookingState: emptyState(),
          mode: "built-in"
        };
      }
      if (state.needsField === "confirm_cancel" && CONFIRM_RE.test(text)) {
        const res = await cancelBooking({
          bookingUid: target.uid,
          email: state.email,
          reason: "Cancelled via Smart AI Website Voice Agent",
          timeZone: safeTz,
          env
        });
        if (res.ok) {
          const msg = `Done \u2014 your appointment for ${target.fullLabel} has been cancelled on Cal.com. Let me know if you'd like to book a new time or ask anything about Smart AI.`;
          return {
            reply: msg,
            spokenReply: toSpokenText(msg),
            cancelledBooking: res.cancelledBooking,
            bookingState: emptyState(),
            mode: "built-in"
          };
        }
        const err = `I ran into an issue cancelling that booking (${res.error}).`;
        return {
          reply: err,
          spokenReply: toSpokenText(err),
          bookings: state.bookings.length ? state.bookings : [target],
          bookingState: state,
          mode: "built-in"
        };
      }
      state.needsField = "confirm_cancel";
      const askConfirm = `I found your ${target.title} on ${target.fullLabel}. Should I cancel it now? Say "yes, cancel it" or tap Cancel Appointment below.`;
      return {
        reply: askConfirm,
        spokenReply: toSpokenText(askConfirm),
        bookings: state.bookings.length ? state.bookings : [target],
        bookingState: state,
        mode: "built-in"
      };
    }
    if (state.mode === "reschedule") {
      const availability = await getAvailability({ days: 6, timeZone: safeTz, env });
      if (!availability.ok) {
        const errMsg = `I found your appointment for ${target.fullLabel}, but couldn't load open calendar slots right now (${availability.error}). You can reschedule directly via your Cal.com link.`;
        return {
          reply: errMsg,
          spokenReply: toSpokenText(errMsg),
          bookings: [target],
          bookingState: state,
          mode: "built-in"
        };
      }
      const matched = state.needsField === "reschedule_slot" || RESCHEDULE_INTENT_RE.test(text) ? matchSlotFromText(text, availability.slots, safeTz) : null;
      if (matched && !matched.dayOnly && !matched.unavailableTime) {
        const res = await rescheduleBooking({
          bookingUid: target.uid,
          email: state.email,
          start: matched.iso,
          reason: "Rescheduled via Smart AI Website Voice Agent",
          timeZone: safeTz,
          env
        });
        if (res.ok) {
          const b = res.booking;
          const msg = `Your appointment has been rescheduled! Your new 30-minute Smart AI consultation is confirmed for ${b.fullLabel} (${b.timeZone}). An updated calendar invite has been sent to ${state.email}.`;
          return {
            reply: msg,
            spokenReply: toSpokenText(msg),
            booking: b,
            rescheduled: true,
            bookingState: emptyState(),
            mode: "built-in"
          };
        }
        const err = `I couldn't reschedule to ${matched.fullLabel} (${res.error}). Please choose another open slot below.`;
        return {
          reply: err,
          spokenReply: toSpokenText(err),
          availability,
          bookings: [target],
          bookingState: state,
          mode: "built-in"
        };
      }
      if (matched?.dayOnly) {
        const reply2 = `Your current booking is ${target.fullLabel}. ${summarizeAvailabilityForVoice(availability, matched.dateKey, true)}`;
        return {
          reply: reply2,
          spokenReply: toSpokenText(reply2),
          availability,
          focusDateKey: matched.dateKey,
          bookings: [target],
          rescheduleTarget: target,
          bookingState: { ...state, needsField: "reschedule_slot" },
          mode: "built-in"
        };
      }
      const reply = `I found your appointment on ${target.fullLabel}. ${summarizeAvailabilityForVoice(availability, null, true)}`;
      return {
        reply,
        spokenReply: toSpokenText(reply),
        availability,
        bookings: [target],
        rescheduleTarget: target,
        bookingState: { ...state, needsField: "reschedule_slot" },
        mode: "built-in"
      };
    }
    const manageReply = `I found your ${target.title} scheduled for ${target.fullLabel}. Would you like to cancel it or reschedule it to a different time?`;
    return {
      reply: manageReply,
      spokenReply: toSpokenText(manageReply),
      bookings: state.bookings.length ? state.bookings : [target],
      bookingState: { ...state, needsField: "manage_action" },
      mode: "built-in"
    };
  }
  const wantsBooking = state.active && state.mode === "book" || BOOKING_INTENT_RE.test(text);
  if (wantsBooking) {
    state.active = true;
    state.mode = "book";
    const foundEmail = extractEmail(text);
    if (foundEmail) state.email = foundEmail;
    const foundName = extractName(text, state.needsField === "name");
    if (foundName) state.name = foundName;
    const wantsDifferentTime = /\b(other time|different time|another day|another time|change time|show times|availability|available)\b/i.test(text);
    let availability = null;
    if (!state.selectedSlot || wantsDifferentTime) {
      if (wantsDifferentTime) state.selectedSlot = null;
      availability = await getAvailability({ days: 6, timeZone: safeTz, env });
      if (!availability.ok) {
        const fallbackMsg = `I wasn't able to reach the live calendar just now, so I've linked our booking calendar directly. You can pick a 30-minute consultation slot right on Cal.com, or call us at 647-793-8767.`;
        return {
          reply: fallbackMsg,
          spokenReply: toSpokenText(fallbackMsg),
          bookingState: { ...state, needsField: "slot" },
          openCalendarFallback: true,
          bookingUrl: availability.bookingUrl || DEFAULT_BOOKING_URL,
          mode: "built-in"
        };
      }
      const matched = matchSlotFromText(text, availability.slots, safeTz);
      if (matched && !matched.dayOnly && !matched.unavailableTime) {
        state.selectedSlot = matched;
      } else if (matched?.dayOnly) {
        const reply = summarizeAvailabilityForVoice(availability, matched.dateKey, false);
        return {
          reply,
          spokenReply: toSpokenText(reply),
          availability,
          focusDateKey: matched.dateKey,
          bookingState: { ...state, needsField: "slot" },
          mode: "built-in"
        };
      } else if (matched?.unavailableTime) {
        const reply = `That exact time isn't open, but ${summarizeAvailabilityForVoice(availability, matched.dateKey, false)}`;
        return {
          reply,
          spokenReply: toSpokenText(reply),
          availability,
          focusDateKey: matched.dateKey,
          bookingState: { ...state, needsField: "slot" },
          mode: "built-in"
        };
      } else {
        const reply = summarizeAvailabilityForVoice(availability, null, false);
        return {
          reply,
          spokenReply: toSpokenText(reply),
          availability,
          bookingState: { ...state, needsField: "slot" },
          mode: "built-in"
        };
      }
    }
    if (!state.name && !state.email) {
      state.needsField = "name";
      const reply = `Great choice \u2014 I have ${state.selectedSlot.fullLabel} held for your free 30-minute consultation. What is your full name and email address so I can confirm it on Cal.com? You can say them aloud or type them in the card below.`;
      return {
        reply,
        spokenReply: toSpokenText(reply),
        bookingState: state,
        showAttendeeForm: true,
        mode: "built-in"
      };
    }
    if (!state.name) {
      state.needsField = "name";
      const reply = `Thanks! I have your email as ${state.email} for ${state.selectedSlot.fullLabel}. What is your full name?`;
      return {
        reply,
        spokenReply: toSpokenText(reply),
        bookingState: state,
        showAttendeeForm: true,
        mode: "built-in"
      };
    }
    if (!state.email) {
      state.needsField = "email";
      const reply = `Nice to meet you, ${state.name}! What email address should I send your calendar invite for ${state.selectedSlot.fullLabel} to? You can speak it or type it below to be sure of the spelling.`;
      return {
        reply,
        spokenReply: toSpokenText(reply),
        bookingState: state,
        showAttendeeForm: true,
        mode: "built-in"
      };
    }
    if (state.needsField === "confirm" && !CONFIRM_RE.test(text)) {
      const reply = `Just to confirm \u2014 should I book your free 30-minute consultation for ${state.selectedSlot.fullLabel} under ${state.name} (${state.email})? Say "yes" or tap Confirm Booking below.`;
      return {
        reply,
        spokenReply: toSpokenText(reply),
        bookingState: state,
        showAttendeeForm: true,
        mode: "built-in"
      };
    }
    const result = await createBooking({
      start: state.selectedSlot.iso,
      name: state.name,
      email: state.email,
      notes: state.notes || "Booked via Smart AI Website Voice Agent",
      timeZone: safeTz,
      env
    });
    if (result.ok) {
      const b = result.booking;
      const reply = `You're all booked! Your free 30-minute Smart AI consultation is confirmed for ${b.fullLabel} (${b.timeZone}). A calendar invite has been sent to ${b.attendeeEmail}. Is there anything else I can answer about Smart AI?`;
      return {
        reply,
        spokenReply: toSpokenText(reply),
        booking: b,
        bookingState: emptyState(),
        mode: "built-in"
      };
    }
    const errAvailability = await getAvailability({ days: 5, timeZone: safeTz, env });
    const errMsg = `I ran into a quick issue confirming that slot (${result.error}). Let's pick another available time or check your email address below.`;
    return {
      reply: errMsg,
      spokenReply: toSpokenText(errMsg),
      availability: errAvailability.ok ? errAvailability : null,
      bookingState: { ...state, selectedSlot: null, needsField: "slot" },
      showAttendeeForm: true,
      mode: "built-in"
    };
  }
  if (kbMatch) {
    return {
      reply: kbMatch.answer,
      spokenReply: toSpokenText(kbMatch.answer),
      bookingState: state,
      mode: "built-in"
    };
  }
  const fallback = "I can help with anything on the Smart AI website \u2014 including our custom-coded websites ($100\u2013$300 with free hosting), AI voice agents (free 1-week trial, then $0.12\u2013$0.15 per connected minute), AI chat agents, CRM workflow automation, and SEO, AEO, and GEO services. I can also book, reschedule, or cancel a 30-minute consultation on Cal.com. What would you like to do?";
  return {
    reply: fallback,
    spokenReply: toSpokenText(fallback),
    bookingState: state,
    mode: "built-in"
  };
}
function buildToolExecutors({ safeTz, env }) {
  const artifacts = {
    availability: null,
    booking: null,
    bookings: null,
    cancelledBooking: null,
    rescheduled: false
  };
  async function execute(name, args = {}) {
    if (name === "check_availability") {
      const availability = await getAvailability({
        startDate: args.startDate,
        days: args.days || 5,
        timeZone: safeTz,
        env
      });
      artifacts.availability = availability;
      return {
        ok: availability.ok,
        timeZone: availability.timeZone,
        days: (availability.days || []).slice(0, 5).map((d) => ({
          dateKey: d.dateKey,
          dayLabel: d.dayLabel,
          slots: d.slots.slice(0, 8).map((s) => ({ iso: s.iso, timeLabel: s.timeLabel }))
        }))
      };
    }
    if (name === "book_appointment") {
      const res = await createBooking({
        start: args.start,
        name: args.name,
        email: args.email,
        notes: args.notes || "Booked via Smart AI Voice Agent",
        timeZone: safeTz,
        env
      });
      if (res.ok) artifacts.booking = res.booking;
      return res;
    }
    if (name === "find_bookings") {
      const res = await findBookings({
        email: args.email,
        bookingUid: args.bookingUid,
        timeZone: safeTz,
        env
      });
      if (res.ok) artifacts.bookings = res.bookings;
      return res;
    }
    if (name === "cancel_appointment") {
      const res = await cancelBooking({
        bookingUid: args.bookingUid,
        email: args.email,
        reason: args.reason || "Cancelled via Smart AI Voice Agent",
        timeZone: safeTz,
        env
      });
      if (res.ok) artifacts.cancelledBooking = res.cancelledBooking;
      return res;
    }
    if (name === "reschedule_appointment") {
      const res = await rescheduleBooking({
        bookingUid: args.bookingUid,
        email: args.email,
        start: args.start,
        reason: args.reason || "Rescheduled via Smart AI Voice Agent",
        timeZone: safeTz,
        env
      });
      if (res.ok) {
        artifacts.booking = res.booking;
        artifacts.rescheduled = true;
      }
      return res;
    }
    return { ok: false, error: "Unknown tool" };
  }
  return { execute, artifacts };
}
async function runGeminiLLM({ message, history, timeZone, env }) {
  const apiKey = (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "").trim();
  if (!apiKey || apiKey.length < 15) return null;
  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const nowStr = (/* @__PURE__ */ new Date()).toLocaleString("en-CA", { timeZone: safeTz, dateStyle: "full", timeStyle: "short" });
  const tools = [
    {
      functionDeclarations: [
        {
          name: "check_availability",
          description: "Fetch live available 30-minute consultation slots from Smart AI Cal.com calendar.",
          parameters: {
            type: "OBJECT",
            properties: {
              startDate: { type: "STRING", description: "Optional YYYY-MM-DD start date" },
              days: { type: "INTEGER", description: "Number of days to inspect (1-10, default 5)" }
            }
          }
        },
        {
          name: "book_appointment",
          description: "Create a confirmed 30-minute consultation appointment in Cal.com.",
          parameters: {
            type: "OBJECT",
            properties: {
              start: { type: "STRING", description: "Exact ISO 8601 UTC start timestamp from check_availability" },
              name: { type: "STRING", description: "Attendee full name" },
              email: { type: "STRING", description: "Attendee valid email address" },
              notes: { type: "STRING", description: "Optional project notes or service of interest" }
            },
            required: ["start", "name", "email"]
          }
        },
        {
          name: "find_bookings",
          description: "Find upcoming appointments for an attendee email address so they can cancel or reschedule.",
          parameters: {
            type: "OBJECT",
            properties: {
              email: { type: "STRING", description: "Attendee email address" }
            },
            required: ["email"]
          }
        },
        {
          name: "cancel_appointment",
          description: "Cancel an existing appointment after confirming with the attendee.",
          parameters: {
            type: "OBJECT",
            properties: {
              bookingUid: { type: "STRING", description: "Booking UID from find_bookings" },
              email: { type: "STRING", description: "Attendee email address" },
              reason: { type: "STRING", description: "Optional cancellation reason" }
            },
            required: ["bookingUid", "email"]
          }
        },
        {
          name: "reschedule_appointment",
          description: "Reschedule an existing appointment to a new open slot from check_availability.",
          parameters: {
            type: "OBJECT",
            properties: {
              bookingUid: { type: "STRING", description: "Booking UID from find_bookings" },
              email: { type: "STRING", description: "Attendee email address" },
              start: { type: "STRING", description: "New ISO 8601 UTC start timestamp from check_availability" },
              reason: { type: "STRING", description: "Optional reschedule reason" }
            },
            required: ["bookingUid", "email", "start"]
          }
        }
      ]
    }
  ];
  const contents = [];
  for (const turn of (history || []).slice(-10)) {
    if (!turn?.content) continue;
    contents.push({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: String(turn.content) }]
    });
  }
  contents.push({ role: "user", parts: [{ text: String(message) }] });
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const { execute, artifacts } = buildToolExecutors({ safeTz, env });
  for (let round = 0; round < 4; round++) {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: `${SYSTEM_PROMPT}

Current date/time (${safeTz}): ${nowStr}` }]
        },
        contents,
        tools,
        generationConfig: { temperature: 0.4, maxOutputTokens: 450 }
      })
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const fnCall = parts.find((p) => p.functionCall)?.functionCall;
    if (!fnCall) {
      const replyText = parts.map((p) => p.text || "").join(" ").trim();
      if (!replyText) return null;
      return {
        reply: replyText,
        spokenReply: toSpokenText(replyText),
        ...artifacts,
        mode: "llm",
        provider: "gemini"
      };
    }
    contents.push({ role: "model", parts });
    const toolResult = await execute(fnCall.name, fnCall.args || {});
    contents.push({
      role: "user",
      parts: [{ functionResponse: { name: fnCall.name, response: toolResult } }]
    });
  }
  return null;
}
async function runOpenAILLM({ message, history, timeZone, env }) {
  const apiKey = (env.OPENAI_API_KEY || "").trim();
  if (!apiKey || apiKey.length < 20) return null;
  const model = env.OPENAI_MODEL || "gpt-4o-mini";
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const nowStr = (/* @__PURE__ */ new Date()).toLocaleString("en-CA", { timeZone: safeTz, dateStyle: "full", timeStyle: "short" });
  const tools = [
    {
      type: "function",
      function: {
        name: "check_availability",
        description: "Fetch live available 30-minute consultation slots from Smart AI Cal.com calendar.",
        parameters: {
          type: "object",
          properties: {
            startDate: { type: "string", description: "Optional YYYY-MM-DD start date" },
            days: { type: "integer", description: "Number of days to inspect (1-10, default 5)" }
          }
        }
      }
    },
    {
      type: "function",
      function: {
        name: "book_appointment",
        description: "Create a confirmed 30-minute consultation appointment in Cal.com.",
        parameters: {
          type: "object",
          properties: {
            start: { type: "string", description: "Exact ISO 8601 UTC start timestamp from check_availability" },
            name: { type: "string", description: "Attendee full name" },
            email: { type: "string", description: "Attendee valid email address" },
            notes: { type: "string", description: "Optional project notes" }
          },
          required: ["start", "name", "email"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "find_bookings",
        description: "Find upcoming appointments for an attendee email address.",
        parameters: {
          type: "object",
          properties: {
            email: { type: "string", description: "Attendee email address" }
          },
          required: ["email"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "cancel_appointment",
        description: "Cancel an existing appointment after confirming with the attendee.",
        parameters: {
          type: "object",
          properties: {
            bookingUid: { type: "string", description: "Booking UID from find_bookings" },
            email: { type: "string", description: "Attendee email address" },
            reason: { type: "string", description: "Optional cancellation reason" }
          },
          required: ["bookingUid", "email"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "reschedule_appointment",
        description: "Reschedule an existing appointment to a new open slot from check_availability.",
        parameters: {
          type: "object",
          properties: {
            bookingUid: { type: "string", description: "Booking UID from find_bookings" },
            email: { type: "string", description: "Attendee email address" },
            start: { type: "string", description: "New ISO 8601 UTC start timestamp" },
            reason: { type: "string", description: "Optional reschedule reason" }
          },
          required: ["bookingUid", "email", "start"]
        }
      }
    }
  ];
  const messages = [
    { role: "system", content: `${SYSTEM_PROMPT}

Current date/time (${safeTz}): ${nowStr}` },
    ...(history || []).slice(-10).map((t) => ({
      role: t.role === "assistant" ? "assistant" : "user",
      content: String(t.content || "")
    })),
    { role: "user", content: String(message) }
  ];
  const { execute, artifacts } = buildToolExecutors({ safeTz, env });
  for (let round = 0; round < 4; round++) {
    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ model, messages, tools, temperature: 0.4, max_tokens: 450 })
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const msg = data?.choices?.[0]?.message;
    if (!msg) return null;
    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      const replyText = (msg.content || "").trim();
      if (!replyText) return null;
      return {
        reply: replyText,
        spokenReply: toSpokenText(replyText),
        ...artifacts,
        mode: "llm",
        provider: "openai"
      };
    }
    messages.push(msg);
    for (const tc of msg.tool_calls) {
      const args = JSON.parse(tc.function.arguments || "{}");
      const toolResult = await execute(tc.function.name, args);
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(toolResult)
      });
    }
  }
  return null;
}
async function handleAgentTurn({ message, history = [], bookingState = null, timeZone = DEFAULT_TIMEZONE, env = {} }) {
  if (!message || !String(message).trim()) {
    return {
      ok: false,
      error: "Message is required."
    };
  }
  try {
    const geminiResult = await runGeminiLLM({ message, history, timeZone, env });
    if (geminiResult) return { ok: true, ...geminiResult };
  } catch {
  }
  try {
    const openaiResult = await runOpenAILLM({ message, history, timeZone, env });
    if (openaiResult) return { ok: true, ...openaiResult };
  } catch {
  }
  const builtIn = await runBuiltInEngine({ message, bookingState, timeZone, env });
  return { ok: true, ...builtIn };
}

// functions/api/agent.js
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}
async function onRequestPost(context) {
  try {
    const body = await context.request.json().catch(() => ({}));
    const result = await handleAgentTurn({
      message: body.message,
      history: Array.isArray(body.history) ? body.history : [],
      bookingState: body.bookingState || null,
      timeZone: body.timeZone || "America/Toronto",
      env: context.env || {}
    });
    return json(result, result.ok ? 200 : 400);
  } catch (err) {
    return json({ ok: false, error: err?.message || "Unexpected agent error" }, 500);
  }
}

// functions/api/availability.js
function json2(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}
async function onRequestGet(context) {
  try {
    const url = new URL(context.request.url);
    const startDate = url.searchParams.get("startDate") || void 0;
    const days = Number(url.searchParams.get("days") || 5);
    const timeZone = url.searchParams.get("timeZone") || "America/Toronto";
    const result = await getAvailability({
      startDate,
      days,
      timeZone,
      env: context.env || {}
    });
    return json2(result, result.ok ? 200 : 502);
  } catch (err) {
    return json2({ ok: false, error: err?.message || "Availability lookup failed" }, 500);
  }
}

// functions/api/book.js
function json3(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}
async function onRequestPost2(context) {
  try {
    const body = await context.request.json().catch(() => ({}));
    const result = await createBooking({
      start: body.start,
      name: body.name,
      email: body.email,
      phone: body.phone,
      notes: body.notes,
      timeZone: body.timeZone || "America/Toronto",
      env: context.env || {}
    });
    return json3(result, result.ok ? 200 : 400);
  } catch (err) {
    return json3({ ok: false, error: err?.message || "Booking failed" }, 500);
  }
}

// functions/api/bookings.js
function json4(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}
async function onRequestGet2(context) {
  try {
    const url = new URL(context.request.url);
    const email = url.searchParams.get("email") || "";
    const bookingUid = url.searchParams.get("bookingUid") || "";
    const timeZone = url.searchParams.get("timeZone") || "America/Toronto";
    const result = await findBookings({
      email,
      bookingUid,
      timeZone,
      env: context.env || {}
    });
    return json4(result, result.ok ? 200 : 400);
  } catch (err) {
    return json4({ ok: false, error: err?.message || "Booking lookup failed", bookings: [] }, 500);
  }
}

// functions/api/cancel.js
function json5(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}
async function onRequestPost3(context) {
  try {
    const body = await context.request.json().catch(() => ({}));
    const result = await cancelBooking({
      bookingUid: body.bookingUid,
      email: body.email,
      reason: body.reason,
      timeZone: body.timeZone || "America/Toronto",
      env: context.env || {}
    });
    return json5(result, result.ok ? 200 : 400);
  } catch (err) {
    return json5({ ok: false, error: err?.message || "Cancellation failed" }, 500);
  }
}

// functions/api/reschedule.js
function json6(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}
async function onRequestPost4(context) {
  try {
    const body = await context.request.json().catch(() => ({}));
    const result = await rescheduleBooking({
      bookingUid: body.bookingUid,
      email: body.email,
      start: body.start,
      reason: body.reason,
      timeZone: body.timeZone || "America/Toronto",
      env: context.env || {}
    });
    return json6(result, result.ok ? 200 : 400);
  } catch (err) {
    return json6({ ok: false, error: err?.message || "Reschedule failed" }, 500);
  }
}

// functions/api/tts.js
async function onRequestPost5(context) {
  const env = context.env || {};
  const body = await context.request.json().catch(() => ({}));
  const text = String(body.text || "").trim().slice(0, 1200);
  if (!text) {
    return new Response(JSON.stringify({ ok: false, fallback: true }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }
  const elevenKey = (env.ELEVENLABS_API_KEY || "").trim();
  if (elevenKey && elevenKey.length > 10) {
    const voiceId = (env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM").trim();
    try {
      const resp = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
        method: "POST",
        headers: {
          "xi-api-key": elevenKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg"
        },
        body: JSON.stringify({
          text,
          model_id: "eleven_turbo_v2_5",
          voice_settings: { stability: 0.48, similarity_boost: 0.78 }
        })
      });
      if (resp.ok) {
        return new Response(resp.body, {
          status: 200,
          headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" }
        });
      }
    } catch {
    }
  }
  const openaiKey = (env.OPENAI_API_KEY || "").trim();
  if (openaiKey && openaiKey.length > 20) {
    try {
      const resp = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "tts-1",
          voice: (env.OPENAI_TTS_VOICE || "alloy").trim(),
          input: text
        })
      });
      if (resp.ok) {
        return new Response(resp.body, {
          status: 200,
          headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" }
        });
      }
    } catch {
    }
  }
  return new Response(JSON.stringify({ ok: true, fallback: true }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

// functions/api/health.js
async function onRequestGet3(context) {
  const env = context.env || {};
  const cal = getCalConfig(env);
  const hasGemini = Boolean((env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "").trim().length >= 15);
  const hasOpenAI = Boolean((env.OPENAI_API_KEY || "").trim().length >= 20);
  const hasEleven = Boolean((env.ELEVENLABS_API_KEY || "").trim().length > 10);
  return new Response(
    JSON.stringify({
      ok: true,
      calConnected: Boolean(cal.apiKey),
      eventTypeId: cal.eventTypeId,
      bookingUrl: cal.bookingUrl,
      timeZone: cal.timeZone,
      llmProvider: hasGemini ? "gemini" : hasOpenAI ? "openai" : "built-in",
      ttsProvider: hasEleven ? "elevenlabs" : hasOpenAI ? "openai" : "browser"
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      }
    }
  );
}

// worker.js
var ROUTES = {
  "/api/agent": { POST: onRequestPost },
  "/api/availability": { GET: onRequestGet },
  "/api/book": { POST: onRequestPost2 },
  "/api/bookings": { GET: onRequestGet2 },
  "/api/cancel": { POST: onRequestPost3 },
  "/api/reschedule": { POST: onRequestPost4 },
  "/api/tts": { POST: onRequestPost5 },
  "/api/health": { GET: onRequestGet3 }
};
var worker_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const route = ROUTES[url.pathname.replace(/\/+$/, "")];
    if (route) {
      const handler = route[request.method] || request.method === "HEAD" && route.GET;
      if (!handler) {
        return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json" }
        });
      }
      return handler({ request, env, waitUntil: ctx.waitUntil.bind(ctx) });
    }
    if (url.pathname.startsWith("/api/")) {
      return new Response(JSON.stringify({ ok: false, error: "Not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" }
      });
    }
    return env.ASSETS.fetch(request);
  }
};
export {
  worker_default as default
};
