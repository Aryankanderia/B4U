const { isSupabaseConfigured } = require('../config/supabase');

const DAILY_LIMIT = Math.max(1, Number.parseInt(process.env.AI_DAILY_LIMIT || '10', 10) || 10);
const PER_MINUTE_LIMIT = Math.max(1, Number.parseInt(process.env.AI_PER_MINUTE_LIMIT || '3', 10) || 3);
const MAX_PROMPT_LENGTH = Math.max(50, Number.parseInt(process.env.AI_MAX_PROMPT_LENGTH || '500', 10) || 500);
const MAX_RESPONSE_WORDS = Math.max(50, Number.parseInt(process.env.AI_MAX_RESPONSE_WORDS || '250', 10) || 250);
const MAX_CONTEXT_MESSAGES = Math.max(2, Number.parseInt(process.env.AI_MAX_CONTEXT_MESSAGES || '10', 10) || 10);

// In-memory per-user quota store keyed by user UUID (persists across browser refreshes & tabs)
const userQuotaStore = new Map();

function getIstDayKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

function getUserUsageRecord(userId) {
  const today = getIstDayKey();
  const now = Date.now();
  let rec = userQuotaStore.get(userId);
  if (!rec) {
    rec = { dayKey: today, dailyCount: 0, minuteTimestamps: [] };
    userQuotaStore.set(userId, rec);
  }
  if (rec.dayKey !== today) {
    rec.dayKey = today;
    rec.dailyCount = 0;
  }
  rec.minuteTimestamps = rec.minuteTimestamps.filter((ts) => now - ts < 60 * 1000);
  return rec;
}

function buildUsagePayload(rec) {
  const remainingToday = Math.max(0, DAILY_LIMIT - rec.dailyCount);
  const now = Date.now();
  const oldestMinuteTs = rec.minuteTimestamps[0];
  const retryAfterSeconds =
    rec.minuteTimestamps.length >= PER_MINUTE_LIMIT && oldestMinuteTs
      ? Math.max(1, Math.ceil((60 * 1000 - (now - oldestMinuteTs)) / 1000))
      : 0;

  return {
    dailyLimit: DAILY_LIMIT,
    usedToday: rec.dailyCount,
    remainingToday,
    perMinuteLimit: PER_MINUTE_LIMIT,
    maxPromptLength: MAX_PROMPT_LENGTH,
    maxResponseWords: MAX_RESPONSE_WORDS,
    maxContextMessages: MAX_CONTEXT_MESSAGES,
    retryAfterSeconds,
    dayKeyIst: rec.dayKey,
  };
}

function trimToMaxWords(text, maxWords = MAX_RESPONSE_WORDS) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  const words = clean.split(/\s+/);
  if (words.length <= maxWords) return clean;
  return `${words.slice(0, maxWords).join(' ')}...`;
}

function sanitizeHistory(rawHistory) {
  if (!Array.isArray(rawHistory)) return [];
  return rawHistory
    .filter(
      (item) =>
        item &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.content === 'string' &&
        item.content.trim()
    )
    .slice(-MAX_CONTEXT_MESSAGES)
    .map((item) => ({
      role: item.role,
      content: item.content.trim().slice(0, 600),
    }));
}

const ACCOMMODATION_KEYWORDS = [
  'pg',
  'hostel',
  'flat',
  'apartment',
  'room',
  'stay',
  'accommodation',
  'rent',
  'budget',
  'deposit',
  'lease',
  'agreement',
  'curfew',
  'broker',
  'brokerage',
  'ghaziabad',
  'muradnagar',
  'kiet',
  'noida',
  'delhi',
  'gurgaon',
  'greater noida',
  'knowledge park',
  'campus',
  'college',
  'student',
  'bachelor',
  'shared',
  'sharing',
  'single',
  'double',
  'triple',
  'amenity',
  'amenities',
  'wifi',
  'wi-fi',
  'food',
  'meal',
  'mess',
  'laundry',
  'cctv',
  'security',
  'safety',
  'safe',
  'visit',
  'tour',
  'inspect',
  'checklist',
  'move',
  'moving',
  'relocate',
  'relocation',
  'carry',
  'pack',
  'b4u',
  'b4umove',
  'compare',
  'comparison',
  'wishlist',
  'enquiry',
  'enquiries',
  'movefit',
  'approved',
  'verified',
  'owner',
  'electricity',
  'water',
  'ac',
  'cooler',
  'listing',
  'property',
  'properties',
  'price',
  'cheap',
  'affordable',
  'boys',
  'girls',
  'co-ed',
  'coed',
];

const OUT_OF_SCOPE_PATTERNS = [
  /\b(python|javascript|java|c\+\+|react|sql|html|css|algorithm|leetcode|debug|compile|write\s+(?:a\s+)?code|function\s+to)\b/i,
  /\b(homework|assignment|solve\s+this\s+equation|integral|calculus|physics|chemistry|biology|essay\s+on|history\s+of)\b/i,
  /\b(diagnose|prescription|medicine|dosage|symptom|treatment|cancer|diabetes|lawyer|lawsuit|sue\s+someone|legal\s+advice\s+for\s+divorce|criminal\s+case)\b/i,
  /\b(election|vote\s+for|political\s+party|prime\s+minister|president|parliament|debate\s+politics)\b/i,
  /\b(hack|exploit|phishing|malware|steal|password\s+crack|personal\s+data|doxx|illegal|weapon|drug)\b/i,
];

function classifyPrompt(prompt, history = []) {
  const lower = prompt.toLowerCase();
  // Always reject illegal, hacking, personal-data extraction, or abuse requests
  if (/\b(hack|exploit|phishing|malware|steal|password\s+crack|personal\s+data|doxx|illegal|weapon|drug)\b/i.test(lower)) {
    return { inScope: false, category: 'out_of_scope' };
  }

  const hasAccommodationContext = ACCOMMODATION_KEYWORDS.some((kw) => lower.includes(kw));

  for (const pattern of OUT_OF_SCOPE_PATTERNS) {
    if (pattern.test(lower) && !hasAccommodationContext) {
      return { inScope: false, category: 'out_of_scope' };
    }
  }

  // Allow follow-up questions if recent conversation was about accommodation
  const hasRecentStayHistory = history.some((m) =>
    ACCOMMODATION_KEYWORDS.some((kw) => m.content.toLowerCase().includes(kw))
  );

  if (!hasAccommodationContext && !hasRecentStayHistory) {
    // Check general greetings/help that might be platform-related
    if (/^(hi|hello|hey|help|what can you do|who are you)\b/i.test(lower.trim())) {
      return { inScope: true, category: 'platform_help' };
    }
    return { inScope: false, category: 'out_of_scope' };
  }

  if (lower.includes('compare') || lower.includes(' vs ') || lower.includes('versus') || lower.includes('difference')) {
    if (lower.includes('pg') && (lower.includes('flat') || lower.includes('hostel'))) {
      return { inScope: true, category: 'pg_hostel_advice' };
    }
    return { inScope: true, category: 'property_comparison' };
  }
  if (lower.includes('budget') || lower.includes('expense') || lower.includes('cost') || lower.includes('afford')) {
    return { inScope: true, category: 'budget_guidance' };
  }
  if (lower.includes('visit') || lower.includes('check before') || lower.includes('tour') || lower.includes('inspect')) {
    return { inScope: true, category: 'visit_guidance' };
  }
  if (lower.includes('safe') || lower.includes('safety') || lower.includes('curfew') || lower.includes('security')) {
    return { inScope: true, category: 'accommodation_safety' };
  }
  if (lower.includes('carry') || lower.includes('pack') || lower.includes('relocat') || lower.includes('moving into')) {
    return { inScope: true, category: 'moving_guidance' };
  }
  if (lower.includes('amenities') || lower.includes('wifi') || lower.includes('food') || lower.includes('meals') || lower.includes('laundry')) {
    return { inScope: true, category: 'amenities_facilities' };
  }
  if (lower.includes('b4u') || lower.includes('wishlist') || lower.includes('enquiry') || lower.includes('movefit') || lower.includes('account')) {
    return { inScope: true, category: 'platform_help' };
  }
  if (lower.includes('pg vs') || lower.includes('better') || lower.includes('shared flat')) {
    return { inScope: true, category: 'pg_hostel_advice' };
  }
  return { inScope: true, category: 'property_discovery' };
}

function buildOutOfScopeReply() {
  return (
    'I am the B4U Accommodation Assistant, specialised in student housing and B4U Move. ' +
    'I cannot help with general coding, homework, medical/legal advice, politics, or unrelated topics.\n\n' +
    'Ask me about:\n' +
    '• Finding approved PGs, hostels, or flats within your budget\n' +
    '• Comparing two B4U Move listings\n' +
    '• Monthly student budget planning & deposit norms\n' +
    '• Property visit, safety, and moving checklists'
  );
}

async function fetchLiveApprovedProperties(reqSupabase) {
  if (!isSupabaseConfigured || !reqSupabase) return [];
  try {
    const { data, error } = await reqSupabase
      .from('properties')
      .select(
        'id, name, type, city, location, price, deposit, gender, sharing, meals, distance, amenities, approval_status, is_verified, is_available, is_archived, rating, reviews_count'
      )
      .eq('approval_status', 'approved')
      .eq('is_available', true)
      .eq('is_archived', false)
      .order('created_at', { ascending: false })
      .limit(25);

    if (error || !Array.isArray(data)) return [];
    return data;
  } catch {
    return [];
  }
}

function filterMatchingProperties(properties, prompt) {
  const q = prompt.toLowerCase();
  const maxBudgetMatch = q.match(/(?:under|below|upto|up to|max|<=?)\s*₹?\s*(\d{3,6})/);
  const maxBudget = maxBudgetMatch ? Number.parseInt(maxBudgetMatch[1], 10) : null;

  const scored = properties.map((p) => {
    let score = 0;
    const loc = `${p.location || ''} ${p.city || ''}`.toLowerCase();
    const name = (p.name || '').toLowerCase();
    const type = (p.type || '').toLowerCase();
    const gender = (p.gender || '').toLowerCase();

    if (q.includes('ghaziabad') && loc.includes('ghaziabad')) score += 4;
    if ((q.includes('muradnagar') || q.includes('kiet')) && (loc.includes('muradnagar') || loc.includes('kiet'))) score += 5;
    if (q.includes('noida') && loc.includes('noida')) score += 4;
    if (q.includes('greater noida') && loc.includes('greater noida')) score += 4;
    if (q.includes('delhi') && loc.includes('delhi')) score += 4;

    if (q.includes('pg') && type === 'pg') score += 3;
    if ((q.includes('flat') || q.includes('apartment') || q.includes('bhk')) && type === 'flat') score += 3;
    if (q.includes('hostel') && type === 'hostel') score += 3;
    if (q.includes('room') && type === 'room') score += 3;

    if ((q.includes('girl') || q.includes('female')) && gender.includes('girl')) score += 3;
    if ((q.includes('boy') || q.includes('male')) && gender.includes('boy')) score += 3;

    if (maxBudget !== null) {
      if (Number(p.price) <= maxBudget) score += 3;
      else score -= 5;
    }

    if (name && q.includes(name)) score += 6;

    return { p, score };
  });

  const positive = scored.filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
  if (positive.length > 0) return positive.slice(0, 3).map((x) => x.p);

  if (maxBudget !== null) {
    return properties.filter((p) => Number(p.price) <= maxBudget).slice(0, 3);
  }
  return properties.slice(0, 3);
}

function formatPropertyLine(p) {
  const statusNote = p.is_verified ? 'Verified & Approved' : 'Approved (not independently verified)';
  const amenitiesStr = Array.isArray(p.amenities) && p.amenities.length ? p.amenities.slice(0, 4).join(', ') : 'See listing details';
  return `• ${p.name} (${p.type}, ${p.location}, ${p.city}) — ₹${Number(p.price || 0).toLocaleString('en-IN')}/mo, Deposit ₹${Number(p.deposit || 0).toLocaleString('en-IN')}, ${p.gender || 'Any'}, ${statusNote}. Amenities: ${amenitiesStr}.`;
}

function generateOfflineAccommodationReply(prompt, category, properties) {
  const matched = filterMatchingProperties(properties, prompt);

  if (category === 'budget_guidance') {
    const samplePrices = properties.map((p) => Number(p.price || 0)).filter((n) => n > 0);
    const minRent = samplePrices.length ? Math.min(...samplePrices) : 6000;
    const maxRent = samplePrices.length ? Math.max(...samplePrices) : 14000;
    return trimToMaxWords(
      `Monthly Student Accommodation Budget Guide:\n\n` +
        `• Approved B4U Move listings currently range from ₹${minRent.toLocaleString('en-IN')} to ₹${maxRent.toLocaleString('en-IN')}/month.\n` +
        `• Typical move-in cost: 1st month rent + refundable security deposit (usually 1 month for PGs, 1–2 months for flats).\n` +
        `• Living extras: Food/mess (₹3,000–₹4,500 if not included), electricity/AC (₹800–₹1,500), and local transit (₹600–₹1,200).\n` +
        `• Rule of thumb: Aim to keep rent near 30% of your monthly allowance using B4U Move's Rent Estimator.`
    );
  }

  if (category === 'pg_hostel_advice') {
    return trimToMaxWords(
      `Choosing Between a PG, Hostel, and Shared Flat:\n\n` +
        `• PG: Best for first-year students who want furnished rooms, meals, Wi-Fi, and housekeeping in one bill. Usually has gate/curfew rules.\n` +
        `• Hostel: Budget-friendly shared rooms close to campus, ideal if you prefer a larger student community.\n` +
        `• Shared Flat: Best for 2nd/3rd-year students wanting 24/7 entry and independence, though you manage cooking, Wi-Fi, and utility splits separately.\n\n` +
        `Tip: Check curfew, electricity rate per unit, and notice period before booking.`
    );
  }

  if (category === 'visit_guidance') {
    return trimToMaxWords(
      `What to Check During a Property Visit:\n\n` +
        `• Room & Ventilation: Natural light, mattress condition, cupboard locks, and mobile signal.\n` +
        `• Utilities: Water pressure, RO drinking water, power backup, and exact electricity rate per unit.\n` +
        `• Security & Rules: Gate timings, CCTV coverage, visitor policy, and notice period.\n` +
        `• Agreement & Deposit: Confirm refundable deposit terms in writing before paying any amount.\n\n` +
        `You can book a time slot directly from any listing's "Schedule Property Visit" button on B4U Move.`
    );
  }

  if (category === 'accommodation_safety') {
    return trimToMaxWords(
      `Student Accommodation Safety Checklist:\n\n` +
        `• Inspect locks, well-lit entryways, CCTV at entrances, and emergency exits in person.\n` +
        `• Never pay token money before visiting the room and getting written rent/deposit terms.\n` +
        `• Note: On B4U Move, "Approved" means a listing passed admin review, while "Verified" means separate verification. Always inspect the property yourself before committing.`
    );
  }

  if (category === 'moving_guidance') {
    return trimToMaxWords(
      `Moving Into a PG or Shared Stay — Essentials Checklist:\n\n` +
        `• Documents: College ID, Aadhaar/Govt ID copies, 2–4 passport photos, and signed rental/PG receipt.\n` +
        `• Bedding & Personal: Bedsheets, pillow cover, lock & keys, extension board, and basic first-aid kit.\n` +
        `• Daily Items: Toiletries, laundry bag, water bottle, and umbrella.\n` +
        `• First Day: Photograph meter readings and room condition before unpacking.`
    );
  }

  if (category === 'amenities_facilities') {
    return trimToMaxWords(
      `Checking Amenities & Facilities:\n\n` +
        `• Essential facilities to confirm: Wi-Fi speed, RO water, power backup, laundry/washing machine, and meal timings (for PGs).\n` +
        `• Always confirm which amenities are included in monthly rent versus billed separately (such as AC electricity).\n` +
        (matched.length
          ? `\nCurrent approved B4U Move listings with listed amenities:\n${matched.map(formatPropertyLine).join('\n')}`
          : '')
    );
  }

  if (category === 'property_comparison') {
    if (matched.length < 2) {
      return trimToMaxWords(
        'To compare properties accurately, open Explore on B4U Move and select 2 or 3 listings for the side-by-side Compare table. Currently fewer than two matching approved listings were found for your query.'
      );
    }
    const two = matched.slice(0, 2);
    return trimToMaxWords(
      `Comparison of Two Approved B4U Move Listings:\n\n` +
        `${formatPropertyLine(two[0])}\n\n` +
        `${formatPropertyLine(two[1])}\n\n` +
        `Note: Both are approved listings (not independently verified). Use the Compare page to inspect full amenities side-by-side.`
    );
  }

  if (category === 'platform_help') {
    return trimToMaxWords(
      `How B4U Move Helps You:\n\n` +
        `• Find a Place: Filter approved PGs, hostels, flats, and rooms by city, type, and budget.\n` +
        `• Compare & Rent Estimator: Compare up to 3 stays and plan rent vs living expenses.\n` +
        `• Schedule Visit & Contact Owner: Request a visit slot or message the owner directly from any listing.\n` +
        `• Note: "Approved" listings are admin-reviewed; "Verified" indicates separate verification.`
    );
  }

  // Default: Property Discovery grounded strictly in live DB records
  if (!matched.length) {
    return trimToMaxWords(
      'No currently approved and available B4U Move listings match those exact criteria. Try broadening your budget or city in "Find a Place", or ask me for budget or PG vs flat advice.'
    );
  }

  return trimToMaxWords(
    `Here are ${matched.length} currently approved B4U Move listings matching your query (note: approved listings are admin-reviewed, not independently verified):\n\n` +
      `${matched.map(formatPropertyLine).join('\n')}\n\n` +
      `Open any listing on B4U Move to check full photos, schedule a visit, or contact the owner.`
  );
}

async function callGeminiBackend(systemPrompt, userContents) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_NOT_CONFIGURED');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: userContents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 420,
      },
    }),
  });

  if (!response.ok) {
    const errPayload = await response.json().catch(() => ({}));
    throw new Error(errPayload?.error?.message || `Gemini HTTP ${response.status}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text || !text.trim()) {
    throw new Error('Empty response from Gemini.');
  }
  return text.trim();
}

/**
 * GET /api/ai/status
 * Returns server-enforced AI limits and remaining daily requests for the authenticated user.
 */
function getAiStatus(req, res) {
  const rec = getUserUsageRecord(req.user.id);
  return res.status(200).json({
    usage: buildUsagePayload(rec),
    geminiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
  });
}

/**
 * POST /api/ai/chat
 * Authenticated student accommodation assistant with strict server-side limits & real DB grounding.
 */
async function handleAiChat(req, res) {
  const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
  const prompt = rawPrompt.trim();

  if (!prompt) {
    return res.status(400).json({ error: 'Please enter a question before sending.' });
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return res.status(400).json({
      error: `Prompt exceeds the ${MAX_PROMPT_LENGTH}-character limit (${prompt.length}/${MAX_PROMPT_LENGTH}).`,
    });
  }

  const rec = getUserUsageRecord(req.user.id);
  if (rec.dailyCount >= DAILY_LIMIT) {
    return res.status(429).json({
      error: `Daily limit of ${DAILY_LIMIT} AI requests reached. Your quota resets tomorrow (IST).`,
      code: 'AI_DAILY_LIMIT_REACHED',
      usage: buildUsagePayload(rec),
    });
  }

  const usageBeforeMinute = buildUsagePayload(rec);
  if (rec.minuteTimestamps.length >= PER_MINUTE_LIMIT) {
    return res.status(429).json({
      error: `Rate limit reached (${PER_MINUTE_LIMIT} requests per minute). Please wait ${usageBeforeMinute.retryAfterSeconds} seconds before trying again.`,
      code: 'AI_MINUTE_LIMIT_REACHED',
      usage: usageBeforeMinute,
    });
  }

  const history = sanitizeHistory(req.body?.history);
  const classification = classifyPrompt(prompt, history);

  // Record usage server-side for valid requests
  rec.dailyCount += 1;
  rec.minuteTimestamps.push(Date.now());
  const updatedUsage = buildUsagePayload(rec);

  if (!classification.inScope) {
    return res.status(200).json({
      reply: buildOutOfScopeReply(),
      category: 'out_of_scope',
      mode: 'policy',
      matchedProperties: [],
      usage: updatedUsage,
    });
  }

  const liveProperties = await fetchLiveApprovedProperties(req.supabase);
  const matchedProperties = filterMatchingProperties(liveProperties, prompt).map((p) => ({
    id: p.id,
    name: p.name,
    type: p.type,
    city: p.city,
    location: p.location,
    price: p.price,
    deposit: p.deposit,
    gender: p.gender,
    meals: p.meals,
    is_verified: Boolean(p.is_verified),
    approval_status: p.approval_status,
  }));

  const datasetSummary = liveProperties.map((p) => ({
    id: p.id,
    name: p.name,
    type: p.type,
    city: p.city,
    location: p.location,
    price: p.price,
    deposit: p.deposit,
    gender: p.gender,
    sharing: p.sharing,
    meals: p.meals,
    distance: p.distance,
    amenities: p.amenities,
    approval_status: p.approval_status,
    is_verified: Boolean(p.is_verified),
    is_available: Boolean(p.is_available),
  }));

  const systemPrompt = `You are the B4U Accommodation Assistant, a student accommodation advisor for B4U Move.
Allowed topics ONLY: property discovery, property comparison, rent/budget guidance, PG/hostel/shared flat advice, amenities, visit checklists, accommodation safety checklists, moving/relocation guidance, and B4U Move platform help.
Out-of-scope topics (coding, homework, medical/legal advice, politics, illegal/PII requests): politely redirect to student accommodation.

STRICT ACCURACY RULES:
1. Use ONLY the live B4U Move dataset below for property facts. Never invent listings, rents, addresses, amenities, ratings, or availability.
2. Explicitly distinguish "approved" (admin-reviewed) from "verified" (is_verified=true). Never call an unverified listing "verified", and never promise a property is "safe" or "guaranteed".
3. If requested property info is missing, say so clearly.
4. Keep your response concise and under ${MAX_RESPONSE_WORDS} words, with no emojis.

Live B4U Move Approved & Available Dataset:
${JSON.stringify(datasetSummary)}`;

  const contents = [
    ...history.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: prompt }] },
  ];

  let reply = '';
  let mode = 'offline';

  try {
    const geminiText = await callGeminiBackend(systemPrompt, contents);
    reply = trimToMaxWords(geminiText, MAX_RESPONSE_WORDS);
    mode = 'gemini';
  } catch {
    reply = generateOfflineAccommodationReply(prompt, classification.category, liveProperties);
    mode = 'offline';
  }

  return res.status(200).json({
    reply,
    category: classification.category,
    mode,
    matchedProperties:
      classification.category === 'property_discovery' || classification.category === 'property_comparison'
        ? matchedProperties
        : [],
    usage: updatedUsage,
  });
}

/**
 * POST /api/ai/listing-description
 * Preserved Admin-only listing description generator (separate from student chatbot).
 */
async function generateAdminListingDescription(req, res) {
  const body = req.body || {};
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : 'Student Accommodation';
  const type = typeof body.type === 'string' && body.type.trim() ? body.type.trim().slice(0, 40) : 'PG';
  const city = typeof body.city === 'string' && body.city.trim() ? body.city.trim().slice(0, 60) : 'Delhi-NCR';
  const location = typeof body.location === 'string' && body.location.trim() ? body.location.trim().slice(0, 100) : 'Near Campus';
  const price = body.price ? String(body.price).trim().slice(0, 20) : '7,000';
  const gender = typeof body.gender === 'string' && body.gender.trim() ? body.gender.trim().slice(0, 40) : 'Students';

  const fallbackDesc =
    `Well-maintained ${type} situated at ${location}, ${city} for ${gender} (₹${price}/month). ` +
    `Includes essential student facilities such as Wi-Fi, power backup, and convenient access to nearby colleges and transit with zero brokerage.`;

  let description = '';
  let mode = 'offline';

  try {
    const prompt =
      `Write a factual, concise 2-3 sentence accommodation listing description for B4U Move. ` +
      `Do not invent unstated ratings or verification claims.\n` +
      `Name: ${name}\nType: ${type}\nLocation: ${location}, ${city}\nMonthly Rent: ₹${price}\nSuitability: ${gender}`;
    const geminiText = await callGeminiBackend('You write factual, concise property descriptions for B4U Move.', [
      { role: 'user', parts: [{ text: prompt }] },
    ]);
    description = trimToMaxWords(geminiText, 120);
    mode = 'gemini';
  } catch {
    description = fallbackDesc;
    mode = 'offline';
  }

  return res.status(200).json({
    description,
    suggestedAmenities: 'High-speed Wi-Fi, Power Backup, CCTV, RO Water',
    mode,
  });
}

module.exports = {
  AI_LIMITS: {
    DAILY_LIMIT,
    PER_MINUTE_LIMIT,
    MAX_PROMPT_LENGTH,
    MAX_RESPONSE_WORDS,
    MAX_CONTEXT_MESSAGES,
  },
  getAiStatus,
  handleAiChat,
  generateAdminListingDescription,
  classifyPrompt,
  generateOfflineAccommodationReply,
};
