/* ==========================================================================
   B4Umove — Modern Interactive Application Logic & Expanded Data Store
   ========================================================================== */

// --- B4U Accommodation Assistant Configuration ---
// Gemini API calls run exclusively on the backend (/api/ai/*); never store keys in frontend JS.

// --- Live Backend Properties Cache (Phase 1 Public Discovery) ---
let properties = [];
let pendingAuthAction = null;
let exploreRequestSeq = 0;
let homeRequestSeq = 0;
let detailRequestSeq = 0;
let currentDetailProperty = null;
let hasDeveloperAccess = false;
let pendingProfileEmail = null;
let profileNoticeError = null;
let pendingDeviceChallenge = null;
let deviceResendTimerId = null;
let deviceExpiryTimerId = null;
let deviceResendCooldownUntil = 0;

const PENDING_DEVICE_CHALLENGE_KEY = 'b4u_pending_device_challenge';

function savePendingDeviceChallenge(challenge) {
  pendingDeviceChallenge = challenge;
  if (!challenge) {
    try { sessionStorage.removeItem(PENDING_DEVICE_CHALLENGE_KEY); } catch {}
    return;
  }
  const safeMeta = {
    email: challenge.email || '',
    expectedRole: challenge.expectedRole || 'student',
    maskedEmail: challenge.maskedEmail || '',
    deviceLabel: challenge.deviceLabel || 'This Browser',
    otpExpiresAt: challenge.otpExpiresAt || '',
    resendCooldownUntil: Number(challenge.resendCooldownUntil || 0),
  };
  try {
    sessionStorage.setItem(PENDING_DEVICE_CHALLENGE_KEY, JSON.stringify(safeMeta));
  } catch {
    // Ignore storage quota errors
  }
}

function loadPendingDeviceChallenge() {
  if (pendingDeviceChallenge) return pendingDeviceChallenge;
  try {
    const raw = sessionStorage.getItem(PENDING_DEVICE_CHALLENGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.email || !parsed.otpExpiresAt) {
      return null;
    }
    pendingDeviceChallenge = parsed;
    return pendingDeviceChallenge;
  } catch {
    return null;
  }
}

function clearPendingDeviceChallenge() {
  if (deviceResendTimerId) {
    clearInterval(deviceResendTimerId);
    deviceResendTimerId = null;
  }
  if (deviceExpiryTimerId) {
    clearInterval(deviceExpiryTimerId);
    deviceExpiryTimerId = null;
  }
  deviceResendCooldownUntil = 0;
  pendingDeviceChallenge = null;
  try {
    sessionStorage.removeItem(PENDING_DEVICE_CHALLENGE_KEY);
  } catch {
    // Ignore
  }
}
let seekerEnquiriesCache = [];
let ownerEnquiriesCache = [];
let supportTicketsCache = [];

const FALLBACK_PROPERTY_IMAGE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#eef2ff"/><stop offset="100%" stop-color="#e0e7ff"/></linearGradient></defs><rect width="800" height="500" fill="url(#g)"/><g fill="none" stroke="#6366f1" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" transform="translate(320,150)"><path d="M16 70L80 16l64 54v76a12 12 0 0 1-12 12H28a12 12 0 0 1-12-12z"/><polyline points="58 158 58 96 102 96 102 158"/></g><text x="400" y="365" text-anchor="middle" font-family="Arial,sans-serif" font-size="26" font-weight="700" fill="#4f46e5">B4Umove Verified Stay</text></svg>'
  );

function escapeAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/'/g, '&#39;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('/api/')) {
    return `${API_BASE_URL.replace(/\/api$/, '')}${url}`;
  }
  return url;
}

function b4uIcon(name) {
  const paths = {
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>',
    home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline>',
    chart: '<line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line>',
    heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>',
    target: '<circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="5"></circle><circle cx="12" cy="12" r="1"></circle>',
    bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path>',
    support: '<circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="4"></circle><line x1="4.93" y1="4.93" x2="9.17" y2="9.17"></line><line x1="14.83" y1="14.83" x2="19.07" y2="19.07"></line><line x1="14.83" y1="9.17" x2="19.07" y2="4.93"></line><line x1="4.93" y1="19.07" x2="9.17" y2="14.83"></line>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>',
    history: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line>',
    share: '<circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>',
  };
  return `<svg class="b4u-icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`;
}

function normalizeProperty(row) {
  if (!row || typeof row !== 'object') return null;
  const rawImages = Array.isArray(row.images) ? row.images : [];
  const imageUrls = rawImages
    .map((img) => {
      const raw = typeof img === 'string' ? img : (img?.url || img?.signed_url || img?.image_url || null);
      return resolveMediaUrl(raw);
    })
    .filter(Boolean);

  const primaryImg = resolveMediaUrl(row.primary_image) || imageUrls[0] || FALLBACK_PROPERTY_IMAGE;
  const gallery = imageUrls.length > 0 ? imageUrls : [primaryImg];

  return {
    ...row,
    id: String(row.id),
    name: row.name || 'Untitled Property',
    type: row.type || 'PG',
    location: row.location || row.city || 'Location available on request',
    city: row.city || '',
    price: Number(row.price || 0),
    deposit:
      row.deposit !== null && row.deposit !== undefined
        ? Number(row.deposit)
        : Number(row.price || 0),
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
    reviewsCount: Number(row.reviews_count ?? row.reviewsCount ?? 0),
    gender: row.gender || 'Co-ed',
    sharing: row.sharing || 'Single / Double',
    meals: row.meals || 'Self Cooking',
    curfew: row.curfew || 'No Curfew',
    distance: row.distance || 'Convenient location',
    img: primaryImg,
    images: gallery,
    amenities: Array.isArray(row.amenities) ? row.amenities : [],
    desc: row.description || row.desc || 'Verified accommodation listed on B4Umove.',
    featured: Boolean(row.featured),
    is_verified: Boolean(row.is_verified),
  };
}

function upsertPropertyCache(prop) {
  const normalized = normalizeProperty(prop);
  if (!normalized) return null;
  const idx = properties.findIndex((p) => String(p.id) === String(normalized.id));
  if (idx > -1) properties[idx] = normalized;
  else properties.push(normalized);
  return normalized;
}

function setPublicPropertiesCache(list) {
  const normalized = (Array.isArray(list) ? list : []).map(normalizeProperty).filter(Boolean);
  properties = normalized;
  updateLiveCountBadges(normalized);
  return normalized;
}

function updateLiveCountBadges(listOrCount) {
  const list = Array.isArray(listOrCount) ? listOrCount : properties;
  const totalCount = Array.isArray(listOrCount) ? listOrCount.length : Number(listOrCount || 0);
  const verifiedCount = list.filter(
    (p) =>
      p.approval_status === 'approved' &&
      p.is_verified === true &&
      p.is_available === true &&
      !p.is_archived
  ).length;

  const pill = document.getElementById('liveStaysPill');
  if (pill) {
    pill.innerHTML = `<span class="live-dot"></span> ${totalCount} Approved ${totalCount === 1 ? 'Stay' : 'Stays'}`;
  }
  const homeCount = document.getElementById('homeTotalPropsCount');
  if (homeCount) homeCount.textContent = String(totalCount);
  const viewAllBtn = document.getElementById('homeViewAllBtn');
  if (viewAllBtn) {
    viewAllBtn.textContent = totalCount > 0 ? `View All ${totalCount} Stays →` : 'Explore Stays →';
  }
}

async function fetchPublicProperties(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '' && v !== 'All') {
      qs.set(k, String(v).trim());
    }
  });
  const queryString = qs.toString();
  const url = `${API_BASE_URL}/properties${queryString ? `?${queryString}` : ''}`;

  try {
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, properties: [], error: data.error || 'Failed to load properties.' };
    }
    const normalized = (data.properties || []).map(normalizeProperty).filter(Boolean);
    normalized.forEach(upsertPropertyCache);
    return { ok: true, properties: normalized, error: null };
  } catch {
    return { ok: false, properties: [], error: 'Unable to connect to the property server.' };
  }
}

async function fetchPublicPropertyById(id) {
  try {
    const res = await fetch(`${API_BASE_URL}/properties/${encodeURIComponent(id)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.property) {
      return {
        ok: false,
        status: res.status,
        property: null,
        error:
          data.error ||
          (res.status === 404
            ? 'This property is unavailable or does not exist.'
            : 'Failed to load property details.'),
      };
    }
    const normalized = upsertPropertyCache(data.property);
    return { ok: true, status: res.status, property: normalized, error: null };
  } catch {
    return {
      ok: false,
      status: 0,
      property: null,
      error: 'Unable to connect to the property server.',
    };
  }
}

function requireAuthForAction(actionConfig) {
  pendingAuthAction = actionConfig || null;
  const msg = actionConfig?.message || 'Please log in to continue.';
  showToast(msg, '🔒');
  showPage('login');
}

function executePendingAuthAction() {
  const action = pendingAuthAction;
  pendingAuthAction = null;
  if (!action) {
    if (isAdminUser()) showPage('dashboard');
    else if (isOwnerUser()) showPage('ownerDashboard');
    else if (isStudentUser()) showPage('seekerDashboard');
    else showPage('home');
    return;
  }

  if (action.type === 'favorite' && action.propertyId) {
    const pid = String(action.propertyId);
    if (isStudentUser() && authToken) {
      fetch(`${API_BASE_URL}/seeker/favorites/${encodeURIComponent(pid)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      })
        .then(() => syncSeekerFavorites())
        .catch(() => {});
      showToast('Property saved to your account!', '❤️');
    }
    if (action.returnTo === 'details') {
      details(pid);
    } else {
      showPage('explore');
    }
    return;
  }

  if (action.type === 'schedule' && action.propertyId) {
    const pid = String(action.propertyId);
    details(pid).then(() => {
      if (currentDetailProperty && String(currentDetailProperty.id) === pid) {
        openScheduleModal(pid);
      }
    });
    return;
  }

  if (action.type === 'contactOwner' && action.propertyId) {
    const pid = String(action.propertyId);
    details(pid).then(() => {
      if (currentDetailProperty && String(currentDetailProperty.id) === pid) {
        openContactModal(pid);
      }
    });
    return;
  }

  if (action.type === 'page' && action.page) {
    if (action.page === 'add' && !canManageListings()) {
      showToast('Only Property Owners or Admins can add listings.', '🔒');
      showPage('home');
      return;
    }
    if (action.page === 'dashboard' && !isAdminUser()) {
      showToast('Admin access required for Platform Dashboard.', '🔒');
      showPage('home');
      return;
    }
    if (action.page === 'seekerDashboard' && !isStudentUser()) {
      showToast('Property Seeker Dashboard is only for Property Seeker accounts.', '🔒');
      showPage(isAdminUser() ? 'dashboard' : 'home');
      return;
    }
    if (action.page === 'ownerDashboard' && !isOwnerUser()) {
      showToast('Property Owner Dashboard is only for Property Owner accounts.', '🔒');
      showPage(isAdminUser() ? 'dashboard' : 'home');
      return;
    }
    if (action.page === 'contact' && isAdminUser()) {
      showPage('dashboard');
      return;
    }
    showPage(action.page);
    return;
  }

  if (isAdminUser()) showPage('dashboard');
  else showPage('home');
}

// --- Neighborhood Guide Data (per city) ---
const neighborhoodData = {
  "Ghaziabad": {
    transit:    ["🚉 Ghaziabad Railway Station (8 km)", "🚌 UP Roadways Bus Stop (0.5 km)", "🛺 E-rickshaw to KIET (5 min)"],
    education:  ["🎓 KIET Group of Institutions (0.6 km)", "📚 AKGEC, Greater Noida (12 km)", "🏫 Delhi Public School (2 km)"],
    essentials: ["🛒 Big Bazaar (3 km)", "💊 MedPlus Pharmacy (200 m)", "🍽️ Food joints on NH-58 (1 km)"],
    health:     ["🏥 Yashoda Super Speciality Hospital (5 km)", "⚕️ Synergy Hospital (3.5 km)"]
  },
  "Noida": {
    transit:    ["🚇 Sector 62 Metro (Blue Line, 400 m)", "🚌 DTC Bus Stop (300 m)", "🚕 Ola/Uber pickup zone (0 m)"],
    education:  ["🎓 Amity University (5 km)", "📚 Jaypee Institute of IT (8 km)", "🏫 Lotus Valley School (2 km)"],
    essentials: ["🛒 Spencers/D-Mart (1.5 km)", "💊 Apollo Pharmacy (500 m)", "🍽️ Sector 18 food hub (4 km)"],
    health:     ["🏥 Fortis Hospital, Sector 62 (3 km)", "⚕️ Max Hospital (6 km)"]
  },
  "Delhi": {
    transit:    ["🚇 Nearest Metro (Yellow/Blue Line, 0.3 km)", "🚌 DTC Bus Stop at doorstep", "🚕 Auto-rickshaw stand (100 m)"],
    education:  ["🎓 Delhi University North Campus (2 km)", "📚 Jamia Millia Islamia (10 km)", "🏫 Delhi Public School (3 km)"],
    essentials: ["🛒 Lajpat Nagar / Laxmi Nagar Market (1 km)", "💊 24hr pharmacy (300 m)", "🍽️ Street food row (500 m)"],
    health:     ["🏥 Safdarjung Hospital (8 km)", "⚕️ Fortis Escorts (5 km)"]
  },
  "Gurgaon": {
    transit:    ["🚇 Cyber City HUDA Metro (0.4 km)", "🚌 Rapid Metro (200 m)", "🚕 Uber Black hot zone"],
    education:  ["🎓 MDU University (20 km)", "📚 IMT Gurgaon (12 km)", "🏫 DPS Sector 45 (5 km)"],
    essentials: ["🛒 Ambiance Mall (2 km)", "💊 MedPlus (300 m)", "🍽️ Cyber Hub dining district (1 km)"],
    health:     ["🏥 Medanta The Medicity (8 km)", "⚕️ Columbia Asia (5 km)"]
  },
  "Bangalore": {
    transit:    ["🚇 Koramangala BMTC Bus (0.3 km)", "🚕 Namma Metro Phase II (1.5 km)", "🛵 Rapido/Yulu bikes available"],
    education:  ["🎓 Christ University (4 km)", "📚 IIM Bangalore (8 km)", "🏫 National Public School (2 km)"],
    essentials: ["🛒 Forum Mall (1 km)", "💊 Wellness Forever (400 m)", "🍽️ HSR club road food row (1 km)"],
    health:     ["🏥 Manipal Hospital (5 km)", "⚕️ Apollo Spectra (3 km)"]
  },
  "Mumbai": {
    transit:    ["🚉 Bandra Railway Station (1.5 km)", "🚇 Linking Road Bus Stop (200 m)", "🚕 Auto zone at station"],
    education:  ["🎓 St. Xavier's College (12 km)", "📚 IIT Bombay, Powai (20 km)", "🏫 Ryan International (5 km)"],
    essentials: ["🛒 Linking Road Market (500 m)", "💊 Wellness Pharmacy (300 m)", "🍽️ Bandra food lane (800 m)"],
    health:     ["🏥 Lilavati Hospital (2 km)", "⚕️ Holy Family Hospital (4 km)"]
  },
  "Pune": {
    transit:    ["🚌 Pune Mahanagar Parivahan Bus (400 m)", "🚕 Viman Nagar auto stand (200 m)", "✈️ Pune International Airport (3 km)"],
    education:  ["🎓 Symbiosis International University (5 km)", "📚 MIT College of Engineering (8 km)", "🏫 Delhi Public School (3 km)"],
    essentials: ["🛒 Phoenix Marketcity (2 km)", "💊 MedPlus (300 m)", "🍽️ Kalyani Nagar food zone (3 km)"],
    health:     ["🏥 Ruby Hall Clinic (7 km)", "⚕️ Jehangir Hospital (10 km)"]
  },
  "Hyderabad": {
    transit:    ["🚇 HITEC City Metro (0.5 km)", "🚌 TSRTC Bus (300 m)", "🚕 Ola Electric cabs"],
    education:  ["🎓 IIIT Hyderabad (3 km)", "📚 ISB (5 km)", "🏫 Oakridge International (6 km)"],
    essentials: ["🛒 Inorbit Mall (1.5 km)", "💊 Apollo Pharmacy (400 m)", "🍽️ HITEC City food court (1 km)"],
    health:     ["🏥 AIG Hospitals (4 km)", "⚕️ KIMS Hospital (6 km)"]
  },
  "Greater Noida": {
    transit:    ["🚇 Knowledge Park Metro (1 km)", "🚌 Shuttle to GNIDA offices (0.5 km)", "🚕 Rapido auto available"],
    education:  ["🎓 Sharda University (3 km)", "📚 Galgotias University (5 km)", "🏫 Ryan International (4 km)"],
    essentials: ["🛒 Omaxe Connaught Place Mall (2 km)", "💊 24hr Pharmacy (500 m)", "🍽️ Alpha Mall food court (3 km)"],
    health:     ["🏥 Yatharth Hospital (4 km)", "⚕️ GNIDA Health Centre (1 km)"]
  }
};

// Default neighborhood for unknown cities
const defaultNeighborhood = {
  transit:    ["🚌 Local bus stop (nearby)", "🚕 Auto-rickshaw stand (5 min walk)", "🛺 Shared cab routes available"],
  education:  ["🎓 Nearest college (within 5 km)", "📚 Public library (2 km)", "🏫 Local school (3 km)"],
  essentials: ["🛒 Supermarket (1 km)", "💊 Pharmacy (500 m)", "🍽️ Local food stalls (200 m)"],
  health:     ["🏥 District hospital (5 km)", "⚕️ Clinic / medical centre (1 km)"]
};

// --- Demo Reviews Data (per property id) ---
const reviewsData = {
  1: [
    { name: "Arjun M.", avatar: "AM", stars: 5, date: "Oct 2026", text: "Best PG near KIET! Owner is very cooperative, food is amazing and Wi-Fi is super fast. Highly recommend for KIET students." },
    { name: "Sahil K.", avatar: "SK", stars: 5, date: "Sep 2026", text: "Clean rooms, hygienic kitchen, and the study atmosphere is perfect. AC works great in summers. Worth every rupee." },
    { name: "Ritvik P.", avatar: "RP", stars: 4, date: "Aug 2026", text: "Good place overall. Food is homemade and tasty. Minor issue with power backup once but got resolved quickly." }
  ],
  2: [
    { name: "Neha G.", avatar: "NG", stars: 5, date: "Oct 2026", text: "Spacious 2BHK with beautiful balcony view. Gated society feels safe, and the Metro proximity is a huge plus for office commute." },
    { name: "Vikas T.", avatar: "VT", stars: 5, date: "Sep 2026", text: "Modern modular kitchen, clean building, 24/7 security. Exactly as advertised on B4Umove. No surprises!" },
    { name: "Pranav D.", avatar: "PD", stars: 4, date: "Jul 2026", text: "Great location, easy parking. Would give 5 stars if maintenance was slightly more prompt, but no major complaints." }
  ],
  3: [
    { name: "Divya R.", avatar: "DR", stars: 5, date: "Oct 2026", text: "As a girl student, safety was my top priority. Biometric, CCTV, female warden — this PG has everything. Food is excellent!" },
    { name: "Meghna S.", avatar: "MS", stars: 5, date: "Sep 2026", text: "Very safe and clean. Meals are healthy and on time. Staff is very helpful. Closest PG to KIET main gate for girls." },
    { name: "Isha V.", avatar: "IV", stars: 4, date: "Aug 2026", text: "Good ambiance. The quiet study hours rule is strictly maintained which is great for board exam prep." }
  ],
  4: [
    { name: "Rahul B.", avatar: "RB", stars: 4, date: "Oct 2026", text: "Budget-friendly and very close to Laxmi Nagar metro. Good for students who need to commute daily to college." },
    { name: "Abhay C.", avatar: "AC", stars: 4, date: "Sep 2026", text: "Three-sharing is a bit tight but price is unbeatable in Delhi. Food is decent, Wi-Fi works fine." },
    { name: "Sumit L.", avatar: "SL", stars: 3, date: "Jul 2026", text: "Okay place for the price. Hot water timing is fixed (morning only) which can be inconvenient, but nothing dealbreaking." }
  ]
};

// Generic reviews for properties without specific reviews
function generateGenericReviews(p) {
  return [
    { name: "Kunal S.", avatar: "KS", stars: Math.round(p.rating), date: "Oct 2026", text: `Great stay at ${p.name}. The amenities match what's listed and the location is very convenient. Recommended for students.` },
    { name: "Priya M.", avatar: "PM", stars: Math.min(5, Math.round(p.rating) + (Math.random() > 0.5 ? 0 : 0)), date: "Sep 2026", text: `${p.type === 'PG' ? 'Very homely atmosphere.' : 'Well maintained property.'} ${p.meals && p.meals !== 'Self Cooking' ? 'The food is good and timely.' : 'Self cooking facility is clean.'} Would stay again!` },
    { name: "Aditya R.", avatar: "AR", stars: Math.max(3, Math.round(p.rating) - 1), date: "Aug 2026", text: `Decent accommodation for the price point. ${p.amenities.slice(0, 2).join(' and ')} work perfectly. Recommended for people new to this city.` }
  ];
}

// --- Backend API & Authentication State Management ---
const META_API_BASE = (document.querySelector('meta[name="b4u-api-base"]')?.content || '').trim().replace(/\/+$/, '');
const IS_LOCAL_HOST =
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1' ||
  /^10\.\d+\.\d+\.\d+$/.test(window.location.hostname) ||
  /^192\.168\.\d+\.\d+$/.test(window.location.hostname) ||
  /^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(window.location.hostname);
const API_BASE_URL =
  (typeof window.B4U_API_BASE_URL === 'string' && window.B4U_API_BASE_URL.trim().replace(/\/+$/, '')) ||
  META_API_BASE ||
  (IS_LOCAL_HOST && window.location.port === '5500'
    ? `http://${window.location.hostname}:5000/api`
    : '/api');

// Remove legacy insecure role string and localStorage favorites source of truth
localStorage.removeItem('b4u_logged_in_user');
localStorage.removeItem('b4u_favorites');

let currentResults = properties;
let authToken = localStorage.getItem('b4u_access_token') || null;
let currentUser = null; // Verified profile from /api/auth/me: { id, full_name, email, phone, role }
let favorites = []; // Synchronized from Supabase favorites table via GET /api/seeker/favorites
let seekerFavoritesDetailed = [];
let seekerActiveTab = 'overview';
let ownerActiveTab = 'overview';
let ownerEditPropertyId = null;
let ownerSelectedFiles = [];
let ownerPropertiesCache = [];
let compareList = JSON.parse(localStorage.getItem('b4u_compare') || '[]');

function isLoggedIn() {
  return Boolean(authToken && currentUser);
}

function getUserRole() {
  return currentUser?.role || null;
}

function isStudentUser() {
  return getUserRole() === 'student';
}

function formatRoleLabel(role) {
  if (role === 'student') return 'Property Seeker';
  if (role === 'owner') return 'Property Owner';
  if (role === 'admin') return hasDeveloperAccess ? 'Developer (Owner)' : 'Property Admin';
  return role || 'Guest';
}

function isAdminUser() {
  return getUserRole() === 'admin';
}

function isOwnerUser() {
  return getUserRole() === 'owner';
}

function canManageListings() {
  return isOwnerUser();
}

/**
 * Clears all local authentication state and refreshes navigation UI.
 */
function clearAuthSession() {
  authToken = null;
  currentUser = null;
  hasDeveloperAccess = false;
  favorites = [];
  seekerFavoritesDetailed = [];
  localStorage.removeItem('b4u_access_token');
  localStorage.removeItem('b4u_logged_in_user');
  localStorage.removeItem('b4u_favorites');
  updateBadges();
  updateNav();
}

async function syncSeekerFavorites() {
  if (!isStudentUser() || !authToken) {
    favorites = [];
    seekerFavoritesDetailed = [];
    updateBadges();
    return [];
  }
  try {
    const res = await fetch(`${API_BASE_URL}/seeker/favorites`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return seekerFavoritesDetailed;
    seekerFavoritesDetailed = Array.isArray(data.favorites) ? data.favorites : [];
    favorites = seekerFavoritesDetailed.map((f) => String(f.property_id));
    updateBadges();
    return seekerFavoritesDetailed;
  } catch {
    return seekerFavoritesDetailed;
  }
}

/**
 * Verifies the active Supabase access token with GET /api/auth/me and checks
 * that the database role is in allowedRoles.
 */
async function verifyServerRole(allowedRoles) {
  if (!authToken) {
    clearAuthSession();
    return null;
  }

  try {
    const res = await fetch(`${API_BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.user) {
      clearAuthSession();
      return null;
    }

    currentUser = data.user;
    updateNav();
    return {
      authorized: allowedRoles.includes(data.user.role),
      user: data.user,
    };
  } catch {
    clearAuthSession();
    return null;
  }
}
let customerQueries = [
  { name: "Rahul Sharma", email: "rahul@kiet.edu", message: "Is the Green Nest PG walkable from KIET back gate?", date: "Just now", status: "New" },
  { name: "Pooja Verma", email: "pooja@gmail.com", message: "Are meals customizable for Jains at Krishna Girls PG?", date: "2 hrs ago", status: "Replied" }
];

// Active Filters State
let filterState = {
  query: "",
  type: "All",
  maxPrice: 50000,
  gender: "All",
  sharing: "All",
  selectedAmenities: []
};

// --- Initialization & Splash Screen ---
window.addEventListener('load', () => {
  const splash = document.getElementById('splash-screen');
  if (splash) {
    setTimeout(() => {
      splash.style.opacity = '0';
      splash.style.visibility = 'hidden';
      setTimeout(() => splash.remove(), 700);
    }, 1200);
  }
  updateBadges();
  initTheme();
  initLiveAnimations();
});

// Update Badges across Navbar & Drawer
function updateBadges() {
  const favEl = document.getElementById('favCount');
  const mobFavEl = document.getElementById('mobFavCount');
  if (favEl) favEl.textContent = favorites.length;
  if (mobFavEl) mobFavEl.textContent = favorites.length;

  const compEl = document.getElementById('compareCount');
  const mobCompEl = document.getElementById('mobCompareCount');
  const fabCompEl = document.getElementById('fabCompareBadge');
  const floatingCompBtn = document.getElementById('floatingCompareBtn');

  if (compEl) compEl.textContent = compareList.length;
  if (mobCompEl) mobCompEl.textContent = compareList.length;
  if (fabCompEl) fabCompEl.textContent = compareList.length;

  if (floatingCompBtn) {
    floatingCompBtn.style.display = compareList.length > 0 ? 'flex' : 'none';
  }
}

// --- Navigation Handler ---
// --- Navigation Handler & Authentication Gate ---
async function syncDeveloperAccess() {
  hasDeveloperAccess = false;
  if (!isAdminUser() || !authToken) return false;
  try {
    const res = await fetch(`${API_BASE_URL}/developer/access`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    hasDeveloperAccess = Boolean(res.ok && data.allowed === true);
  } catch {
    hasDeveloperAccess = false;
  }
  return hasDeveloperAccess;
}

function showPage(page) {
  const isAuthView = page === 'login';
  document.body.classList.toggle('auth-view-active', isAuthView);
  if (isAuthView) {
    const drawer = document.getElementById('mobileDrawer');
    if (drawer) drawer.classList.remove('open');
  }

  const protectedPages = new Set(['wishlist', 'contact', 'add', 'dashboard', 'seekerDashboard', 'ownerDashboard', 'developer']);
  if (!isLoggedIn() && protectedPages.has(page)) {
    const reasons = {
      wishlist: 'Please log in to view and save properties to your personal account.',
      contact: 'Please log in to submit enquiries to our team.',
      add: 'Please log in as a Property Owner or Admin to add listings.',
      dashboard: 'Please log in as an administrator to access the Platform Dashboard.',
      seekerDashboard: 'Please log in as a Property Seeker to access your dashboard.',
      ownerDashboard: 'Please log in as a Property Owner to access your Owner Dashboard.',
      developer: 'Please log in with the authorized application owner account to access the Developer Control Center.',
    };
    requireAuthForAction({
      type: 'page',
      page,
      message: reasons[page] || 'Please log in to continue.',
    });
    return;
  }

  // Update Navbar active states
  const navIds = ['navHome', 'navExplore', 'navWishlist', 'navCompare', 'navCalc', 'navAbout', 'navContact', 'navAdd', 'navSeekerDashboard', 'navOwnerDashboard', 'navDashboard', 'navDeveloper'];
  navIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove('active');
  });

  if (page === "home") {
    const el = document.getElementById('navHome');
    if (el) el.classList.add('active');
    homePage();
  } else if (page === "explore") {
    const el = document.getElementById('navExplore');
    if (el) el.classList.add('active');
    explorePage();
  } else if (page === "wishlist") {
    const el = document.getElementById('navWishlist');
    if (el) el.classList.add('active');
    wishlistPage();
  } else if (page === "compare") {
    const el = document.getElementById('navCompare');
    if (el) el.classList.add('active');
    comparePage();
  } else if (page === "calculator") {
    const el = document.getElementById('navCalc');
    if (el) el.classList.add('active');
    calculatorPage();
  } else if (page === "about") {
    const el = document.getElementById('navAbout');
    if (el) el.classList.add('active');
    aboutPage();
  } else if (page === "contact") {
    const el = document.getElementById('navContact');
    if (el) el.classList.add('active');
    contactPage();
  } else if (page === "add") {
    if (canManageListings()) {
      const el = document.getElementById('navAdd');
      if (el) el.classList.add('active');
      addPage();
    } else {
      showToast("Only Property Owners or Admins can add listings.", "🔒");
      showPage('home');
      return;
    }
  } else if (page === "login") {
    loginPage();
  } else if (page === "seekerDashboard") {
    if (isStudentUser()) {
      const el = document.getElementById('navSeekerDashboard');
      if (el) el.classList.add('active');
      seekerDashboardPage();
    } else {
      showToast("Property Seeker Dashboard is available only for Property Seeker accounts.", "🔒");
      showPage('home');
      return;
    }
  } else if (page === "ownerDashboard") {
    if (isOwnerUser()) {
      const el = document.getElementById('navOwnerDashboard');
      if (el) el.classList.add('active');
      ownerDashboardPage();
    } else {
      showToast("Property Owner Dashboard is available only for Property Owner accounts.", "🔒");
      showPage('home');
      return;
    }
  } else if (page === "dashboard") {
    if (isAdminUser()) {
      const el = document.getElementById('navDashboard');
      if (el) el.classList.add('active');
      dashboardPage();
    } else {
      showToast("Admin access required for Platform Dashboard.", "🔒");
      showPage('home');
      return;
    }
  } else if (page === "developer") {
    if (isAdminUser()) {
      const el = document.getElementById('navDeveloper');
      if (el) el.classList.add('active');
      developerControlCenterPage();
    } else {
      showToast("Developer Control Center access denied.", "🔒");
      showPage('home');
      return;
    }
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function mobileNavTo(page) {
  toggleMobileNav();
  showPage(page);
}

function toggleMobileNav() {
  const drawer = document.getElementById('mobileDrawer');
  if (drawer) drawer.classList.toggle('open');
}

function updateNav() {
  const isAdm = isAdminUser();
  const canAdd = canManageListings();
  const hasUser = isLoggedIn();

  // Keep public navigation visible for unauthenticated visitors
  const desktopNav = document.getElementById('desktopNav');
  if (desktopNav) desktopNav.style.display = 'flex';

  const ctaBtn = document.querySelector('.cta-pill-btn');
  if (ctaBtn) ctaBtn.style.display = 'inline-flex';

  const aiFab = document.getElementById('aiFabBtn');
  if (aiFab) aiFab.style.display = canUseAiAssistant() ? 'flex' : 'none';
  if (!canUseAiAssistant()) {
    const aiDrawer = document.getElementById('aiDrawer');
    if (aiDrawer) {
      aiDrawer.classList.remove('open');
      aiDrawer.setAttribute('aria-hidden', 'true');
    }
    isAiDrawerOpen = false;
  }

  // Desktop auth & role-based links
  if (document.getElementById('navWishlist')) document.getElementById('navWishlist').style.display = 'inline';
  if (document.getElementById('navContact')) document.getElementById('navContact').style.display = !isAdm ? 'inline' : 'none';
  if (document.getElementById('navAdd')) document.getElementById('navAdd').style.display = canAdd ? 'inline' : 'none';
  if (document.getElementById('navSeekerDashboard')) document.getElementById('navSeekerDashboard').style.display = isStudentUser() ? 'inline' : 'none';
  if (document.getElementById('navOwnerDashboard')) document.getElementById('navOwnerDashboard').style.display = isOwnerUser() ? 'inline' : 'none';
  if (document.getElementById('navDashboard')) document.getElementById('navDashboard').style.display = isAdm ? 'inline' : 'none';
  if (document.getElementById('navDeveloper')) document.getElementById('navDeveloper').style.display = (isAdm && hasDeveloperAccess) ? 'inline' : 'none';
  if (document.getElementById('navLogin')) document.getElementById('navLogin').style.display = hasUser ? 'none' : 'inline';
  if (document.getElementById('navLogout')) document.getElementById('navLogout').style.display = hasUser ? 'inline' : 'none';

  // Mobile links visibility
  if (document.getElementById('mobNavContact')) document.getElementById('mobNavContact').style.display = !isAdm ? 'block' : 'none';
  if (document.getElementById('mobNavAdd')) document.getElementById('mobNavAdd').style.display = canAdd ? 'block' : 'none';
  if (document.getElementById('mobNavSeekerDashboard')) document.getElementById('mobNavSeekerDashboard').style.display = isStudentUser() ? 'block' : 'none';
  if (document.getElementById('mobNavOwnerDashboard')) document.getElementById('mobNavOwnerDashboard').style.display = isOwnerUser() ? 'block' : 'none';
  if (document.getElementById('mobNavDashboard')) document.getElementById('mobNavDashboard').style.display = isAdm ? 'block' : 'none';
  if (document.getElementById('mobNavDeveloper')) document.getElementById('mobNavDeveloper').style.display = (isAdm && hasDeveloperAccess) ? 'block' : 'none';
  if (document.getElementById('mobNavLogin')) document.getElementById('mobNavLogin').style.display = hasUser ? 'none' : 'block';
  if (document.getElementById('mobNavLogout')) document.getElementById('mobNavLogout').style.display = hasUser ? 'block' : 'none';

  const mobContainer = document.querySelector('.mobile-drawer-links');
  if (mobContainer) {
    const regularLinks = mobContainer.querySelectorAll('a:not(#mobNavLogin):not(#mobNavLogout)');
    regularLinks.forEach(a => {
      if (a.id === 'mobNavAdd') {
        a.style.display = canAdd ? 'block' : 'none';
      } else if (a.id === 'mobNavSeekerDashboard') {
        a.style.display = isStudentUser() ? 'block' : 'none';
      } else if (a.id === 'mobNavOwnerDashboard') {
        a.style.display = isOwnerUser() ? 'block' : 'none';
      } else if (a.id === 'mobNavDashboard') {
        a.style.display = isAdm ? 'block' : 'none';
      } else if (a.id === 'mobNavDeveloper') {
        a.style.display = (isAdm && hasDeveloperAccess) ? 'block' : 'none';
      } else if (a.id === 'mobNavContact') {
        a.style.display = !isAdm ? 'block' : 'none';
      } else {
        a.style.display = 'block';
      }
    });
  }
}

function logout() {
  pendingAuthAction = null;
  pendingProfileEmail = null;
  profileNoticeError = null;
  resetAiChat();
  clearAuthSession();
  showToast("Logged out successfully.", "👋");
  showPage('home');
}

// --- Card Rendering Component ---
function card(p) {
  const pid = String(p.id);
  const pidAttr = escapeAttr(pid);
  const isFav = favorites.includes(pid);
  const isCompared = compareList.includes(pid);
  const ratingText =
    p.rating !== null && p.rating !== undefined && p.reviewsCount > 0
      ? `${Number(p.rating).toFixed(1)} <span>(${p.reviewsCount})</span>`
      : p.rating !== null && p.rating !== undefined
        ? `${Number(p.rating).toFixed(1)}`
        : 'Unrated';

  return `
  <article class="property-card-modern" id="card-${pidAttr}">
    <div class="p-card-media">
      <img src="${escapeAttr(p.img || FALLBACK_PROPERTY_IMAGE)}" alt="${escapeAttr(p.name)}" loading="lazy" onerror="this.onerror=null;this.src=FALLBACK_PROPERTY_IMAGE;">
      
      <div class="p-media-badges">
        <span class="badge-type">${escapeHtml(p.type)}</span>
        ${p.is_verified ? '<span class="badge-verified">✓ Verified</span>' : ''}
      </div>

      <div class="p-media-actions">
        <button class="card-icon-btn ${isCompared ? 'compared' : ''}" onclick="toggleCompare('${pidAttr}', event)" title="${isCompared ? 'Remove from Compare' : 'Add to Compare'}">
          ⚖️
        </button>
        <button class="card-icon-btn ${isFav ? 'active' : ''}" onclick="toggleFavorite('${pidAttr}', event)" title="${isFav ? 'Saved' : 'Save to Favorites'}">
          ${isFav ? '❤️' : '🤍'}
        </button>
      </div>

      <div class="p-media-bottom">
        <div class="rating-pill">⭐ ${ratingText}</div>
        <div class="gender-pill">${escapeHtml(p.gender)}</div>
      </div>
    </div>

    <div class="p-card-body">
      <div class="p-card-location">📍 ${escapeHtml(p.location)}</div>
      <h3 class="p-card-title">${escapeHtml(p.name)}</h3>

      <div class="p-amenities-tags">
        ${(p.amenities || []).slice(0, 3).map(a => `<span class="p-amenity-tag">${escapeHtml(a)}</span>`).join('')}
        ${(p.amenities || []).length > 3 ? `<span class="p-amenity-tag">+${p.amenities.length - 3}</span>` : ''}
      </div>

      <div class="p-card-footer">
        <div class="p-price-block">
          <strong>₹${Number(p.price || 0).toLocaleString()}</strong>
          <small>/ month · ${p.meals ? escapeHtml(p.meals) : 'Zero Brokerage'}</small>
        </div>
        <button class="p-detail-btn" onclick="details('${pidAttr}')">View details</button>
      </div>
    </div>
  </article>`;
}

// --- Favorites (Wishlist) Management ---
async function toggleFavorite(id, e) {
  if (e) e.stopPropagation();
  const pid = String(id);
  if (!isLoggedIn()) {
    const returnTo = document.querySelector('.detail-container') ? 'details' : 'explore';
    requireAuthForAction({
      type: 'favorite',
      propertyId: pid,
      returnTo,
      message: 'Please log in to save properties to your personal account.',
    });
    return;
  }

  if (!isStudentUser()) {
    showToast("Only Property Seeker accounts can save stays.", "🔒");
    return;
  }

  const alreadySaved = favorites.includes(pid);
  try {
    const res = await fetch(`${API_BASE_URL}/seeker/favorites/${encodeURIComponent(pid)}`, {
      method: alreadySaved ? 'DELETE' : 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || "Unable to update saved stays.", "❌");
      return;
    }

    await syncSeekerFavorites();
    showToast(alreadySaved ? "Removed from Saved Stays" : "Saved to your account!", alreadySaved ? "💔" : "❤️");

    if (e && e.currentTarget) {
      const btn = e.currentTarget;
      btn.classList.remove('popping');
      void btn.offsetWidth;
      btn.classList.add('popping');
      setTimeout(() => btn.classList.remove('popping'), 500);
    }

    const app = document.getElementById('app');
    if (app.querySelector('.wishlist-page-marker')) {
      wishlistPage();
    } else if (app.querySelector('.seeker-dashboard-shell') && seekerActiveTab === 'saved') {
      renderSeekerTab('saved');
    } else {
      const cardEl = document.getElementById(`card-${pid}`);
      if (cardEl) {
        const btn = cardEl.querySelector('.card-icon-btn.active') || cardEl.querySelectorAll('.card-icon-btn')[1];
        if (btn) {
          btn.classList.toggle('active', favorites.includes(pid));
          btn.innerHTML = favorites.includes(pid) ? '❤️' : '🤍';
          btn.classList.remove('popping');
          void btn.offsetWidth;
          btn.classList.add('popping');
          setTimeout(() => btn.classList.remove('popping'), 500);
        }
      }
    }
  } catch {
    showToast("Could not connect to server to update saved stays.", "⚠️");
  }
}

// --- Comparison Management ---
function toggleCompare(id, e) {
  if (e) e.stopPropagation();
  const pid = String(id);
  const idx = compareList.indexOf(pid);
  if (idx > -1) {
    compareList.splice(idx, 1);
    showToast("Removed from comparison", "⚖️");
  } else {
    if (compareList.length >= 3) {
      showToast("You can compare up to 3 stays at a time", "⚠️");
      return;
    }
    compareList.push(pid);
    showToast("Added to comparison", "⚖️");
  }
  localStorage.setItem('b4u_compare', JSON.stringify(compareList));
  updateBadges();

  const cardEl = document.getElementById(`card-${pid}`);
  if (cardEl) {
    const btn = cardEl.querySelectorAll('.card-icon-btn')[0];
    if (btn) btn.classList.toggle('compared', compareList.includes(pid));
  }
}

// --- Home Page ---
function homePage() {
  document.getElementById("app").innerHTML = `
  <!-- Modern Hero Section -->
  <section class="hero-modern">
    <div class="hero-left">
      <div class="hero-badge-pill">
        Student &amp; Bachelor Stay Finder
      </div>
      <h1 class="hero-title">
        Find your place <br><span class="accent-text">before you move</span>
      </h1>
      <p class="hero-lead">
        Browse curated, broker-free PGs, student hostels, and private flats near top universities, IT hubs, and metro stations. Real prices. Real photos.
      </p>

      <!-- Advanced Search Card -->
      <div class="search-card-wrapper">
        <div class="search-type-tabs">
          <button class="search-tab active" onclick="setSearchTypeTab('All', this)">All Stays</button>
          <button class="search-tab" onclick="setSearchTypeTab('PG', this)">PG & Co-living</button>
          <button class="search-tab" onclick="setSearchTypeTab('Flat', this)">Private Flats</button>
          <button class="search-tab" onclick="setSearchTypeTab('Hostel', this)">Hostels</button>
          <button class="search-tab" onclick="setSearchTypeTab('Room', this)">Single Rooms</button>
        </div>

        <div class="search-inputs-grid">
          <div class="search-input-field">
            <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
            <input id="homeSearchInput" placeholder="Enter college (e.g. KIET), locality or city..." onkeypress="if(event.key==='Enter') executeHomeSearch()">
          </div>

          <div class="search-input-field">
            <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path></svg>
            <select id="homePriceSelect">
              <option value="50000">Any Budget</option>
              <option value="7000">Up to ₹7,000</option>
              <option value="10000">Up to ₹10,000</option>
              <option value="15000">Up to ₹15,000</option>
              <option value="25000">Up to ₹25,000</option>
            </select>
          </div>

          <button class="search-action-btn" onclick="executeHomeSearch()">
            <span>Search</span>
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2.5" fill="none"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
          </button>
        </div>

        <!-- Quick Hubs Chips -->
        <div class="quick-hubs-bar">
          <span class="quick-hub-label">Trending:</span>
          <button class="quick-hub-chip" onclick="quickFilterByHub('Muradnagar, Ghaziabad')">Near KIET</button>
          <button class="quick-hub-chip" onclick="quickFilterByHub('Noida')">Sector 62 Noida</button>
          <button class="quick-hub-chip" onclick="quickFilterByHub('Delhi')">North Campus DU</button>
          <button class="quick-hub-chip" onclick="quickFilterByHub('Koramangala')">Koramangala</button>
        </div>
      </div>
    </div>

    <!-- Hero Right Graphic Showcase -->
    <div class="hero-right">
      <div class="hero-visual-card">
        <div class="hero-main-img-box">
          <img src="https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1000&q=80" alt="Modern Room">
          <div class="hero-img-gradient"></div>
          <div class="hero-bottom-caption">
            <h3>Verified Campus Accommodations</h3>
            <p>100% verified owners, zero brokerage & instant move-in ready.</p>
          </div>
        </div>

        <div class="floating-glass-badge fgb-1">
          <div class="fgb-icon">${b4uIcon('star')}</div>
          <div class="fgb-text">
            <strong id="homeHeroRatingTitle">No Reviews Yet</strong>
            <small id="homeHeroRatingSub">Be the first to review a stay</small>
          </div>
        </div>

        <div class="floating-glass-badge fgb-2">
          <div class="fgb-icon">${b4uIcon('shield')}</div>
          <div class="fgb-text">
            <strong>Zero Brokerage</strong>
            <small>Direct contact with verified owners</small>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- Live Metrics Banner -->
  <section class="hero-metrics-strip">
    <div class="metric-box">
      <div class="metric-icon-wrap">${b4uIcon('home')}</div>
      <div class="metric-info">
        <strong id="homeTotalPropsCount">${properties.length}</strong>
        <span>Approved Properties</span>
      </div>
    </div>
    <div class="metric-box">
      <div class="metric-icon-wrap">${b4uIcon('target')}</div>
      <div class="metric-info">
        <strong>15+</strong>
        <span>Campus Hubs Covered</span>
      </div>
    </div>
    <div class="metric-box">
      <div class="metric-icon-wrap">${b4uIcon('shield')}</div>
      <div class="metric-info">
        <strong>0%</strong>
        <span>Brokerage Guarantee</span>
      </div>
    </div>
    <div class="metric-box">
      <div class="metric-icon-wrap">${b4uIcon('message')}</div>
      <div class="metric-info">
        <strong>24/7</strong>
        <span>Direct Owner Chat</span>
      </div>
    </div>
  </section>

  <!-- Category Grid Section -->
  <section class="section">
    <div class="section-header-modern">
      <div>
        <div class="section-tag">Explore By Category</div>
        <h2 class="section-title">What kind of stay are you looking for?</h2>
        <p class="section-subtitle">Tailored options for every budget and lifestyle.</p>
      </div>
    </div>

    <div class="category-cards-grid">
      <div class="cat-card-modern" onclick="quickFilterByType('PG')">
        <div class="cat-icon-bubble">${b4uIcon('home')}</div>
        <h3>Paying Guests (PG)</h3>
        <p>Furnished rooms with food, Wi-Fi &amp; housekeeping included.</p>
        <span class="cat-card-arrow">→</span>
      </div>

      <div class="cat-card-modern" onclick="quickFilterByType('Flat')">
        <div class="cat-icon-bubble">${b4uIcon('shield')}</div>
        <h3>Flats &amp; Apartments</h3>
        <p>1 BHK, 2 BHK and shared society flats for complete independence.</p>
        <span class="cat-card-arrow">→</span>
      </div>

      <div class="cat-card-modern" onclick="quickFilterByType('Hostel')">
        <div class="cat-icon-bubble">${b4uIcon('target')}</div>
        <h3>Student Hostels</h3>
        <p>Budget-friendly accommodations close to universities and libraries.</p>
        <span class="cat-card-arrow">→</span>
      </div>

      <div class="cat-card-modern" onclick="quickFilterByType('Room')">
        <div class="cat-icon-bubble">${b4uIcon('star')}</div>
        <h3>Single Private Rooms</h3>
        <p>Quiet, independent rooms in villas &amp; apartments for peace of mind.</p>
        <span class="cat-card-arrow">→</span>
      </div>
    </div>
  </section>

  <!-- Featured / Popular Properties Section -->
  <section class="section">
    <div class="section-header-modern">
      <div>
        <div class="section-tag">Handpicked Stays</div>
        <h2 class="section-title">Top Rated Stays to Start With</h2>
        <p class="section-subtitle">Highly rated by movers, vetted for hygiene, security & location.</p>
      </div>
      <button class="cta-pill-btn" id="homeViewAllBtn" onclick="showPage('explore')">${properties.length > 0 ? `View All ${properties.length} Stays →` : 'Explore Stays →'}</button>
    </div>

    <div class="cards-grid" id="homeFeaturedGrid">
      <div class="empty" style="grid-column: 1/-1; padding: 48px 20px;">
        <p style="color: var(--text-muted); font-weight: 600;">Loading featured stays...</p>
      </div>
    </div>
  </section>

  <!-- Trust / Why B4Umove -->
  <section class="section">
    <div class="trust-banner">
      <div style="text-align: center; max-width: 700px; margin: 0 auto 30px;">
        <div class="section-tag" style="color: var(--accent);">Why Movers Trust Us</div>
        <h2 style="color: #fff; font-size: 32px; margin-bottom: 10px;">Move Into Your New City With Zero Stress</h2>
        <p style="opacity: 0.85;">We eliminate brokers, unverified listings, and surprise fees before you pack your bags.</p>
      </div>

      <div class="trust-grid">
        <div style="padding: 20px; background: rgba(255,255,255,0.05); border-radius: 12px; border: 1px solid rgba(255,255,255,0.08);">
          <div style="margin-bottom: 12px; color: #a5b4fc;">${b4uIcon('target')}</div>
          <h3 style="color: #fff; font-size: 18px; margin-bottom: 6px;">1. Smart Live Discovery</h3>
          <p style="font-size: 13.5px; opacity: 0.8;">Filter by college distance, monthly rent, meals, and curfew rules.</p>
        </div>
        <div style="padding: 20px; background: rgba(255,255,255,0.05); border-radius: 12px; border: 1px solid rgba(255,255,255,0.08);">
          <div style="margin-bottom: 12px; color: #a5b4fc;">${b4uIcon('chart')}</div>
          <h3 style="color: #fff; font-size: 18px; margin-bottom: 6px;">2. Compare &amp; Estimate</h3>
          <p style="font-size: 13.5px; opacity: 0.8;">Compare up to 3 stays side-by-side and calculate move-in security deposit.</p>
        </div>
        <div style="padding: 20px; background: rgba(255,255,255,0.05); border-radius: 12px; border: 1px solid rgba(255,255,255,0.08);">
          <div style="margin-bottom: 12px; color: #a5b4fc;">${b4uIcon('message')}</div>
          <h3 style="color: #fff; font-size: 18px; margin-bottom: 6px;">3. Direct Owner Contact</h3>
          <p style="font-size: 13.5px; opacity: 0.8;">Direct enquiry &amp; visit booking with zero intermediary broker cuts.</p>
        </div>
      </div>
    </div>
  </section>
  `;

  loadHomeFeaturedProperties();
  loadHomeRatingBadge();
}

async function loadHomeRatingBadge() {
  const titleEl = document.getElementById('homeHeroRatingTitle');
  const subEl = document.getElementById('homeHeroRatingSub');
  if (!titleEl || !subEl) return;

  try {
    const res = await fetch(`${API_BASE_URL}/public-stats`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;

    const totalReviews = Number(data.totalReviews ?? 0);
    const avgRating =
      data.avgRating !== null && data.avgRating !== undefined ? Number(data.avgRating) : null;

    if (totalReviews > 0 && avgRating !== null) {
      titleEl.textContent = `${avgRating.toFixed(1)} Star Rating`;
      subEl.textContent = `Based on ${totalReviews} user ${totalReviews === 1 ? 'review' : 'reviews'}`;
    } else {
      titleEl.textContent = 'No Reviews Yet';
      subEl.textContent = 'Be the first to review a stay';
    }
  } catch {
    // Keep honest zero-state on network failure
  }
}

async function loadHomeFeaturedProperties() {
  const seq = ++homeRequestSeq;
  const grid = document.getElementById('homeFeaturedGrid');
  if (!grid) return;

  const result = await fetchPublicProperties();
  if (seq !== homeRequestSeq) return;

  const liveGrid = document.getElementById('homeFeaturedGrid');
  if (!liveGrid) return;

  if (!result.ok) {
    liveGrid.innerHTML = `
      <div class="empty" style="grid-column: 1/-1; padding: 48px 20px;">
        <div style="font-size: 40px; margin-bottom: 12px;">⚠️</div>
        <h3>Unable to load properties</h3>
        <p class="muted" style="margin-top: 6px;">${escapeHtml(result.error || 'Please ensure the backend server is running.')}</p>
        <button class="cta-pill-btn" style="margin-top: 16px;" onclick="loadHomeFeaturedProperties()">Retry</button>
      </div>
    `;
    return;
  }

  setPublicPropertiesCache(result.properties);
  const featuredList = result.properties.filter(p => p.featured);
  const displayList = (featuredList.length > 0 ? featuredList : result.properties).slice(0, 6);

  if (displayList.length === 0) {
    liveGrid.innerHTML = `
      <div class="empty" style="grid-column: 1/-1; padding: 48px 20px;">
        <div style="font-size: 44px; margin-bottom: 12px;">🏠</div>
        <h3>No verified stays available yet</h3>
        <p class="muted" style="margin-top: 6px;">Approved property listings from verified owners will appear here once published.</p>
      </div>
    `;
    return;
  }

  liveGrid.innerHTML = displayList.map(card).join('');
}

// Hero Search Tab Switcher
let activeHeroTab = "All";
function setSearchTypeTab(type, btn) {
  activeHeroTab = type;
  document.querySelectorAll('.search-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

function executeHomeSearch() {
  const q = document.getElementById("homeSearchInput").value.trim().toLowerCase();
  const maxPrice = Number(document.getElementById("homePriceSelect").value);
  
  filterState.query = q;
  filterState.type = activeHeroTab;
  filterState.maxPrice = maxPrice;

  showPage('explore');
}

function quickFilterByHub(hub) {
  filterState.query = hub.toLowerCase();
  filterState.type = "All";
  showPage('explore');
}

function quickFilterByType(type) {
  filterState.type = type;
  filterState.query = "";
  showPage('explore');
}

// --- Explore Page (With Backend Multi-Filter & Sorting) ---
function explorePage() {
  document.getElementById("app").innerHTML = `
  <section class="section">
    <div class="section-header-modern">
      <div>
        <div class="section-tag">Explore Stays</div>
        <h2 class="section-title">Find Your Ideal Place</h2>
        <p class="section-subtitle">Browse verified, approved accommodations directly from B4Umove.</p>
      </div>
    </div>

    <!-- Multi-tier Filter Bar -->
    <div class="filter-bar-modern">
      <div class="filter-row-top">
        <div class="filter-control">
          <label>Search Keyword / College</label>
          <input id="searchQueryInput" placeholder="Locality, property name, city..." value="${escapeAttr(filterState.query)}" oninput="handleFilterChange()">
        </div>

        <div class="filter-control">
          <label>Property Type</label>
          <select id="typeFilterSelect" onchange="handleFilterChange()">
            <option value="All" ${filterState.type === 'All' ? 'selected' : ''}>All Types</option>
            <option value="PG" ${filterState.type === 'PG' ? 'selected' : ''}>PG</option>
            <option value="Flat" ${filterState.type === 'Flat' ? 'selected' : ''}>Flat</option>
            <option value="Hostel" ${filterState.type === 'Hostel' ? 'selected' : ''}>Hostel</option>
            <option value="Room" ${filterState.type === 'Room' ? 'selected' : ''}>Room</option>
          </select>
        </div>

        <div class="filter-control">
          <label>Max Monthly Budget</label>
          <select id="priceFilterSelect" onchange="handleFilterChange()">
            <option value="50000" ${filterState.maxPrice >= 50000 ? 'selected' : ''}>Any Budget</option>
            <option value="7000" ${filterState.maxPrice === 7000 ? 'selected' : ''}>Up to ₹7,000</option>
            <option value="10000" ${filterState.maxPrice === 10000 ? 'selected' : ''}>Up to ₹10,000</option>
            <option value="15000" ${filterState.maxPrice === 15000 ? 'selected' : ''}>Up to ₹15,000</option>
            <option value="25000" ${filterState.maxPrice === 25000 ? 'selected' : ''}>Up to ₹25,000</option>
          </select>
        </div>

        <div class="filter-control">
          <label>Gender Suitability</label>
          <select id="genderFilterSelect" onchange="handleFilterChange()">
            <option value="All" ${filterState.gender === 'All' ? 'selected' : ''}>Any Gender</option>
            <option value="Boys" ${filterState.gender === 'Boys' ? 'selected' : ''}>Boys Only</option>
            <option value="Girls" ${filterState.gender === 'Girls' ? 'selected' : ''}>Girls Only</option>
            <option value="Co-ed" ${filterState.gender === 'Co-ed' ? 'selected' : ''}>Co-ed / Unisex</option>
          </select>
        </div>
      </div>

      <!-- Amenity Chips Toggle Row -->
      <div class="filter-chips-row">
        <span style="font-size:12px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Must Haves:</span>
        <button class="amenity-chip ${filterState.selectedAmenities.includes('Wi-Fi') ? 'active' : ''}" onclick="toggleAmenityFilter('Wi-Fi', this)">📶 Wi-Fi</button>
        <button class="amenity-chip ${filterState.selectedAmenities.includes('AC') ? 'active' : ''}" onclick="toggleAmenityFilter('AC', this)">❄️ AC</button>
        <button class="amenity-chip ${filterState.selectedAmenities.includes('Food') ? 'active' : ''}" onclick="toggleAmenityFilter('Food', this)">🍽️ Food / Meals</button>
        <button class="amenity-chip ${filterState.selectedAmenities.includes('Power backup') ? 'active' : ''}" onclick="toggleAmenityFilter('Power backup', this)">⚡ Power Backup</button>
        <button class="amenity-chip ${filterState.selectedAmenities.includes('Gym') ? 'active' : ''}" onclick="toggleAmenityFilter('Gym', this)">🏋️ Gym</button>
        <button class="amenity-chip ${filterState.selectedAmenities.includes('Parking') ? 'active' : ''}" onclick="toggleAmenityFilter('Parking', this)">🚗 Parking</button>
        
        <button class="filter-reset-btn" onclick="resetFilters()">↺ Reset Filters</button>
      </div>
    </div>

    <!-- Results Meta Bar -->
    <div class="results-meta-bar">
      <div class="results-count" id="resultsCount">
        Loading properties...
      </div>

      <div class="sort-controls">
        <span style="font-size: 13px; color: var(--text-muted);">Sort by:</span>
        <select id="sortSelect" onchange="handleSortChange()">
          <option value="featured">Featured First</option>
          <option value="price-asc">Price: Low to High</option>
          <option value="price-desc">Price: High to Low</option>
          <option value="rating-desc">Highest Rated</option>
        </select>
      </div>
    </div>

    <!-- Cards Container -->
    <div id="resultsGrid" class="cards-grid">
      <div class="empty" style="grid-column: 1/-1; padding: 60px 20px;">
        <p style="color: var(--text-muted); font-weight: 600;">Loading verified properties...</p>
      </div>
    </div>
  </section>`;

  applyExploreFilters();
}

function handleFilterChange() {
  filterState.query = document.getElementById("searchQueryInput").value.trim().toLowerCase();
  filterState.type = document.getElementById("typeFilterSelect").value;
  filterState.maxPrice = Number(document.getElementById("priceFilterSelect").value);
  filterState.gender = document.getElementById("genderFilterSelect").value;
  applyExploreFilters();
}

function toggleAmenityFilter(amenity, btn) {
  btn.classList.toggle('active');
  const idx = filterState.selectedAmenities.indexOf(amenity);
  if (idx > -1) {
    filterState.selectedAmenities.splice(idx, 1);
  } else {
    filterState.selectedAmenities.push(amenity);
  }
  applyExploreFilters();
}

function resetFilters() {
  filterState = {
    query: "",
    type: "All",
    maxPrice: 50000,
    gender: "All",
    sharing: "All",
    selectedAmenities: []
  };

  const qIn = document.getElementById("searchQueryInput");
  const tSel = document.getElementById("typeFilterSelect");
  const pSel = document.getElementById("priceFilterSelect");
  const gSel = document.getElementById("genderFilterSelect");
  const sSel = document.getElementById("sortSelect");

  if (qIn) qIn.value = "";
  if (tSel) tSel.value = "All";
  if (pSel) pSel.value = "50000";
  if (gSel) gSel.value = "All";
  if (sSel) sSel.value = "featured";

  document.querySelectorAll('.amenity-chip').forEach(b => b.classList.remove('active'));
  applyExploreFilters();
  showToast("Filters reset to default", "↺");
}

async function applyExploreFilters() {
  const seq = ++exploreRequestSeq;
  const { query, type, maxPrice, gender, selectedAmenities } = filterState;
  const sortVal = document.getElementById("sortSelect") ? document.getElementById("sortSelect").value : "featured";

  const resultsGrid = document.getElementById("resultsGrid");
  const countEl = document.getElementById("resultsCount");

  if (countEl) countEl.textContent = "Searching verified properties...";
  if (resultsGrid) {
    resultsGrid.innerHTML = `
      <div class="empty" style="grid-column: 1/-1; padding: 60px 20px;">
        <p style="color: var(--text-muted); font-weight: 600;">Loading verified properties...</p>
      </div>
    `;
  }

  const params = {
    sort: sortVal,
  };
  if (query && query.trim()) params.q = query.trim();
  if (type && type !== "All") params.type = type;
  if (maxPrice && maxPrice < 50000) params.maxPrice = maxPrice;
  if (gender && gender !== "All") params.gender = gender;
  if (selectedAmenities && selectedAmenities.length > 0) {
    params.amenities = selectedAmenities.join(',');
  }

  const response = await fetchPublicProperties(params);
  if (seq !== exploreRequestSeq) return;

  const liveGrid = document.getElementById("resultsGrid");
  const liveCount = document.getElementById("resultsCount");

  if (!response.ok) {
    if (liveCount) liveCount.textContent = "Unable to load properties";
    if (liveGrid) {
      liveGrid.innerHTML = `
        <div class="empty" style="grid-column: 1/-1; padding: 60px 20px;">
          <div style="font-size: 44px; margin-bottom: 14px;">⚠️</div>
          <h3>Could not load properties</h3>
          <p class="muted" style="margin-top: 6px;">${escapeHtml(response.error || 'Please ensure the backend server is running.')}</p>
          <button class="cta-pill-btn" style="margin-top: 20px;" onclick="applyExploreFilters()">Retry</button>
        </div>
      `;
    }
    return;
  }

  const results = response.properties;
  currentResults = results;
  const hasActiveFilters =
    Boolean(query && query.trim()) ||
    type !== "All" ||
    (maxPrice && maxPrice < 50000) ||
    gender !== "All" ||
    (selectedAmenities && selectedAmenities.length > 0);

  if (!hasActiveFilters) {
    setPublicPropertiesCache(results);
  }

  if (liveCount) liveCount.innerHTML = `Showing <strong>${results.length}</strong> available properties`;
  if (liveGrid) {
    liveGrid.innerHTML = results.length ? results.map(card).join('') : `
      <div class="empty" style="grid-column: 1/-1; padding: 60px 20px;">
        <div style="font-size: 48px; margin-bottom: 16px;">${hasActiveFilters ? '🔍' : '🏠'}</div>
        <h3>${hasActiveFilters ? 'No properties match your filter criteria' : 'No approved properties available yet'}</h3>
        <p class="muted" style="margin-top: 6px;">${hasActiveFilters ? 'Try expanding your budget, selecting another locality, or resetting filters.' : 'Approved, available listings from verified owners will appear here once published.'}</p>
        ${hasActiveFilters ? '<button class="cta-pill-btn" style="margin-top: 20px;" onclick="resetFilters()">Reset All Filters</button>' : ''}
      </div>
    `;
  }
}

function handleSortChange() {
  applyExploreFilters();
}

// --- Property Detail View ---
async function details(id) {
  const pid = String(id);
  const seq = ++detailRequestSeq;
  const appEl = document.getElementById("app");
  if (!appEl) return;

  appEl.innerHTML = `
  <section class="detail-container" style="text-align:center; padding:80px 20px;">
    <p style="color:var(--text-muted); font-weight:600;">Loading property details...</p>
  </section>`;
  window.scrollTo(0, 0);

  const response = await fetchPublicPropertyById(pid);
  if (seq !== detailRequestSeq) return;

  if (!response.ok || !response.property) {
    currentDetailProperty = null;
    appEl.innerHTML = `
    <section class="detail-container">
      <div class="detail-back-bar">
        <button onclick="showPage('explore')" class="back-btn">
          <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2.2" fill="none"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
          Back to all listings
        </button>
      </div>
      <div class="empty" style="padding: 64px 20px;">
        <div style="font-size: 46px; margin-bottom: 14px;">${response.status === 404 ? '🏠' : '⚠️'}</div>
        <h3>${response.status === 404 ? 'Property unavailable' : 'Unable to load property details'}</h3>
        <p class="muted" style="margin-top: 6px;">${escapeHtml(response.error || 'This listing may have been removed or is pending approval.')}</p>
        <div style="margin-top: 20px; display: flex; gap: 12px; justify-content: center; flex-wrap: wrap;">
          ${response.status !== 404 ? `<button class="cta-pill-btn" onclick="details('${escapeAttr(pid)}')">Retry</button>` : ''}
          <button class="back-btn" onclick="showPage('explore')">Browse Approved Stays</button>
        </div>
      </div>
    </section>`;
    return;
  }

  const p = response.property;
  currentDetailProperty = p;
  const pidAttr = escapeAttr(p.id);
  const isFav = favorites.includes(p.id);
  const images = p.images && p.images.length ? p.images : [p.img || FALLBACK_PROPERTY_IMAGE];

  // Calculate move-in costs
  const monthlyRent = p.price;
  const deposit = p.deposit || p.price;
  const maintenance = 500;
  const totalMoveIn = monthlyRent + deposit + maintenance;
  const ratingDisplay =
    p.rating !== null && p.rating !== undefined && p.reviewsCount > 0
      ? `${Number(p.rating).toFixed(1)} <span>(${p.reviewsCount} reviews)</span>`
      : p.rating !== null && p.rating !== undefined
        ? `${Number(p.rating).toFixed(1)}`
        : 'Unrated';

  appEl.innerHTML = `
  <section class="detail-container">
    <div class="detail-back-bar">
      <button onclick="showPage('explore')" class="back-btn">
        <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2.2" fill="none"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
        Back to all listings
      </button>
    </div>

    <div class="detail-layout-grid">
      <!-- Left Column: Media & Specs -->
      <div class="detail-main-info">
        <!-- Photo Gallery with Thumbnails -->
        <div class="gallery-wrapper">
          <div class="gallery-main">
            <img id="mainGalleryImg" src="${escapeAttr(images[0])}" alt="${escapeAttr(p.name)}" onerror="this.onerror=null;this.src=FALLBACK_PROPERTY_IMAGE;">
          </div>
          <div class="gallery-thumbs">
            ${images.map((img, i) => `
              <div class="gallery-thumb ${i === 0 ? 'active' : ''}" onclick="switchGalleryImg('${escapeAttr(img)}', this)">
                <img src="${escapeAttr(img)}" alt="Thumb ${i+1}" onerror="this.onerror=null;this.src=FALLBACK_PROPERTY_IMAGE;">
              </div>
            `).join('')}
          </div>
        </div>

        <div class="detail-header-block">
          <div class="detail-meta-tags">
            <span class="badge-type">${escapeHtml(p.type)}</span>
            ${p.is_verified ? '<span class="badge-verified">✓ 100% Verified</span>' : ''}
            <span class="gender-pill" style="background:var(--border-subtle); color:var(--text-main);">${escapeHtml(p.gender)} Suitable</span>
          </div>

          <h1 class="detail-title">${escapeHtml(p.name)}</h1>
          <div class="detail-loc">
            📍 ${escapeHtml(p.location)} · <span>${escapeHtml(p.distance || 'Convenient location')}</span>
          </div>
        </div>

        <!-- Specs Strip -->
        <div class="detail-specs-strip">
          <div class="spec-item">
            <small>Sharing</small>
            <strong>${escapeHtml(p.sharing || 'Single / Double')}</strong>
          </div>
          <div class="spec-item">
            <small>Security Deposit</small>
            <strong>₹${deposit.toLocaleString()}</strong>
          </div>
          <div class="spec-item">
            <small>Food / Mess</small>
            <strong>${escapeHtml(p.meals || 'Self Cooking')}</strong>
          </div>
          <div class="spec-item">
            <small>Curfew Time</small>
            <strong>${escapeHtml(p.curfew || 'No Curfew')}</strong>
          </div>
        </div>

        <!-- Description -->
        <h3 class="detail-section-title">About this property</h3>
        <p class="detail-desc-text">${escapeHtml(p.desc)}</p>

        <!-- Amenities -->
        <h3 class="detail-section-title">Amenities & Facilities</h3>
        <div class="detail-amenities-grid">
          ${(p.amenities || []).map(a => `
            <div class="amenity-card">
              <span style="color:var(--accent);">✓</span> ${escapeHtml(a)}
            </div>
          `).join('')}
        </div>

        <!-- Neighborhood Guide -->
        <h3 class="detail-section-title">🗺️ What's Nearby — Neighborhood Guide</h3>
        ${renderNeighborhoodGuide(p)}

        <!-- Reviews & Ratings -->
        <h3 class="detail-section-title" style="margin-top:32px;">💬 User Reviews & Ratings</h3>
        <div id="reviewsSectionContainer">
          ${renderReviews(p, [])}
        </div>
      </div>

      <!-- Right Column: Sticky Booking & Cost Card -->
      <div class="detail-sidebar">
        <div class="booking-card-modern">
          <div class="booking-price-header">
            <div>
              <strong>₹${p.price.toLocaleString()}</strong>
              <small>/ month</small>
            </div>
            <div class="rating-pill" style="font-size:13px;">⭐ ${ratingDisplay}</div>
          </div>

          <!-- Move-in cost breakdown -->
          <div class="cost-breakdown-list">
            <div class="cost-row">
              <span>First Month Rent</span>
              <span>₹${monthlyRent.toLocaleString()}</span>
            </div>
            <div class="cost-row">
              <span>Refundable Security Deposit</span>
              <span>₹${deposit.toLocaleString()}</span>
            </div>
            <div class="cost-row">
              <span>Maintenance & Cleaning</span>
              <span>₹${maintenance.toLocaleString()}</span>
            </div>
            <div class="cost-row total">
              <span>Estimated Move-In Total</span>
              <span>₹${totalMoveIn.toLocaleString()}</span>
            </div>
          </div>

          <div class="booking-actions">
            <button class="action-btn-primary" onclick="openScheduleModal('${pidAttr}')">
              ${b4uIcon('calendar')} Schedule Property Visit
            </button>
            <button class="action-btn-outline" onclick="openContactModal('${pidAttr}')">
              ${b4uIcon('message')} Contact Property Owner
            </button>
            <button class="action-btn-outline" onclick="toggleFavorite('${pidAttr}'); if (isLoggedIn()) this.innerHTML = favorites.includes('${pidAttr}') ? 'Saved in Wishlist' : 'Save to Wishlist';">
              ${isFav ? 'Saved in Wishlist' : 'Save to Wishlist'}
            </button>
            <button class="action-btn-share" onclick="shareProperty('${pidAttr}')">
              ${b4uIcon('share')} Share This Property
            </button>
          </div>
        </div>

        <!-- Verified Owner Card -->
        <div class="verified-owner-card">
          <div class="owner-avatar">🏠</div>
          <div class="owner-info">
            <strong>Verified Property Partner</strong>
            <small>✓ Fast Responder (under 15 mins)</small>
            <div style="font-size:12px; color:var(--text-muted); margin-top:3px;">B4Umove certified clean premises</div>
          </div>
        </div>
      </div>
    </div>
  </section>`;

  window.scrollTo(0, 0);
  loadPropertyReviews(p.id);
}

// --- Neighborhood Guide Renderer ---
function renderNeighborhoodGuide(p) {
  const data = neighborhoodData[p.city] || defaultNeighborhood;
  const sections = [
    { label: "🚇 Transit & Commute",    items: data.transit },
    { label: "🎓 Nearby Colleges",      items: data.education },
    { label: "🛒 Everyday Essentials",  items: data.essentials },
    { label: "🏥 Health & Emergency",   items: data.health }
  ];
  return `
    <div class="neighborhood-guide">
      ${sections.map(sec => `
        <div class="nb-section">
          <div class="nb-section-title">${sec.label}</div>
          <ul class="nb-list">
            ${sec.items.map(item => `<li>${item}</li>`).join('')}
          </ul>
        </div>
      `).join('')}
    </div>
  `;
}

// --- Star Rating Renderer ---
function renderStars(rating) {
  const full = Math.floor(rating);
  const half = rating % 1 >= 0.5;
  let html = '';
  for (let i = 0; i < full; i++) html += '<span class="star filled">★</span>';
  if (half) html += '<span class="star half">★</span>';
  for (let i = full + (half ? 1 : 0); i < 5; i++) html += '<span class="star empty">★</span>';
  return html;
}

// --- Reviews Renderer & Backend Sync ---
function renderReviewForm(propId, existingReview = null) {
  const pidAttr = escapeAttr(propId);
  if (!isLoggedIn()) {
    return `
      <div style="margin-top:16px; padding:16px; border:1px dashed var(--border-strong); border-radius:var(--radius-md); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
        <span class="muted" style="font-size:13.5px;">Have you stayed here? Log in as a Property Seeker to share your review.</span>
        <button type="button" class="action-btn-outline" style="width:auto; padding:9px 16px;" onclick="requireAuthForAction({ type: 'page', page: 'explore', message: 'Please log in as a Property Seeker to write a review.' })">Log in to Review</button>
      </div>`;
  }
  if (!isStudentUser()) {
    return `<p class="muted" style="font-size:13px; margin-top:14px;">Reviews can be submitted by verified Property Seeker accounts.</p>`;
  }

  const currentStars = existingReview?.rating || 5;
  const currentComment = existingReview?.comment || '';
  return `
    <form onsubmit="submitPropertyReview(event, '${pidAttr}')" style="margin-top:18px; padding:18px; border:1px solid var(--border-subtle); border-radius:var(--radius-md); background:var(--bg-main); display:grid; gap:12px;">
      <strong style="font-size:14px;">${existingReview ? 'Update Your Review' : 'Write a Review'}</strong>
      <div class="filter-control">
        <label for="reviewRatingInput">Rating (1–5 Stars)</label>
        <select id="reviewRatingInput" required>
          ${[5, 4, 3, 2, 1].map((s) => `<option value="${s}" ${s === currentStars ? 'selected' : ''}>${s} Star${s === 1 ? '' : 's'}</option>`).join('')}
        </select>
      </div>
      <div class="filter-control">
        <label for="reviewCommentInput">Your Review *</label>
        <textarea id="reviewCommentInput" required minlength="5" maxlength="1000" rows="3" placeholder="Share your genuine experience with this property..." style="padding:12px 14px; background:var(--bg-surface); border:1px solid var(--border-subtle); border-radius:var(--radius-md); font-family:inherit; font-size:14px; color:var(--text-main);">${escapeHtml(currentComment)}</textarea>
      </div>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button type="submit" class="action-btn-primary" id="reviewSubmitBtn" style="width:auto; padding:10px 20px;">${existingReview ? 'Update Review' : 'Submit Review'}</button>
      </div>
    </form>`;
}

function renderReviews(p, reviewsList = null) {
  const reviews = Array.isArray(reviewsList) ? reviewsList : [];
  const count = p.reviewsCount ?? reviews.length ?? 0;
  const avgVal = p.rating !== null && p.rating !== undefined ? Number(p.rating) : null;
  const myReview = isStudentUser() && currentUser ? reviews.find((r) => r.user_id === currentUser.id) : null;

  if (reviews.length === 0 || count === 0 || avgVal === null) {
    return `
      <div class="reviews-section">
        <div class="empty" style="padding: 28px 20px;">
          <div style="font-size: 32px; margin-bottom: 8px;">💬</div>
          <h4>No user reviews yet</h4>
          <p class="muted" style="margin-top: 4px;">Ratings and feedback will appear here once Property Seekers submit reviews.</p>
        </div>
        ${renderReviewForm(p.id, myReview)}
      </div>
    `;
  }

  const avgRating = avgVal.toFixed(1);
  return `
    <div class="reviews-section">
      <div class="reviews-summary">
        <div class="reviews-avg-score">${escapeHtml(avgRating)}</div>
        <div>
          <div class="reviews-stars-row">${renderStars(parseFloat(avgRating))}</div>
          <div class="reviews-count-label">Based on ${escapeHtml(String(count))} user ${count === 1 ? 'review' : 'reviews'}</div>
        </div>
      </div>
      <div class="reviews-list">
        ${reviews.map((r) => {
          const initials = escapeHtml((r.reviewer_name || 'U').trim().charAt(0).toUpperCase());
          const dateLabel = r.created_at ? new Date(r.created_at).toLocaleDateString() : '';
          const isMine = isStudentUser() && currentUser && r.user_id === currentUser.id;
          return `
          <div class="review-card">
            <div class="review-header">
              <div class="review-avatar">${initials}</div>
              <div class="review-meta">
                <strong>${escapeHtml(r.reviewer_name || 'Verified User')}</strong>
                <span class="review-date">${escapeHtml(dateLabel)}</span>
              </div>
              <div class="review-stars-inline">${renderStars(Number(r.rating || 0))}</div>
            </div>
            <p class="review-text">${escapeHtml(r.comment || '')}</p>
            ${isMine ? `<button type="button" class="action-btn-outline" style="width:auto; padding:6px 12px; font-size:12px; margin-top:8px;" onclick="deleteMyPropertyReview('${escapeAttr(p.id)}', '${escapeAttr(r.id)}')">Delete Review</button>` : ''}
          </div>`;
        }).join('')}
      </div>
      ${renderReviewForm(p.id, myReview)}
    </div>
  `;
}

async function loadPropertyReviews(propId) {
  const container = document.getElementById('reviewsSectionContainer');
  if (!container) return;
  try {
    const res = await fetch(`${API_BASE_URL}/properties/${encodeURIComponent(propId)}/reviews`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;
    if (currentDetailProperty && String(currentDetailProperty.id) === String(propId)) {
      currentDetailProperty.rating = data.rating ?? null;
      currentDetailProperty.reviewsCount = data.reviews_count ?? 0;
      container.innerHTML = renderReviews(currentDetailProperty, data.reviews || []);
    }
  } catch {
    // Keep initial empty/cached render
  }
}

async function submitPropertyReview(e, propId) {
  e.preventDefault();
  if (!isStudentUser() || !authToken) {
    requireAuthForAction({ type: 'page', page: 'explore', message: 'Please log in as a Property Seeker to submit a review.' });
    return;
  }
  const rating = Number(document.getElementById('reviewRatingInput')?.value || 0);
  const comment = document.getElementById('reviewCommentInput')?.value.trim() || '';
  const btn = document.getElementById('reviewSubmitBtn');
  if (btn) btn.disabled = true;

  try {
    const res = await fetch(`${API_BASE_URL}/properties/${encodeURIComponent(propId)}/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ rating, comment }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to save review.', '❌');
      return;
    }
    showToast('Review saved!', '⭐');
    await loadPropertyReviews(propId);
  } catch {
    showToast('Could not reach server to save review.', '⚠️');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function deleteMyPropertyReview(propId, reviewId) {
  if (!isStudentUser() || !authToken) return;
  try {
    const res = await fetch(
      `${API_BASE_URL}/properties/${encodeURIComponent(propId)}/reviews/${encodeURIComponent(reviewId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to delete review.', '❌');
      return;
    }
    showToast('Review deleted.', '🗑️');
    await loadPropertyReviews(propId);
  } catch {
    showToast('Could not reach server to delete review.', '⚠️');
  }
}

// --- Share Property ---
function shareProperty(id) {
  const pid = String(id);
  const p = (currentDetailProperty && String(currentDetailProperty.id) === pid)
    ? currentDetailProperty
    : properties.find(x => String(x.id) === pid);
  if (!p) return;

  const shareText = `Check out "${p.name}" on B4Umove!\n📍 ${p.location}\n💰 ₹${p.price.toLocaleString()}/month\n⭐ ${p.rating} rating\n🔗 https://b4umove.netlify.app/`;

  if (navigator.clipboard) {
    navigator.clipboard.writeText(shareText).then(() => {
      showToast('Property details copied to clipboard! Share it anywhere.', '📤');
    }).catch(() => fallbackShare(shareText));
  } else {
    fallbackShare(shareText);
  }
}

function fallbackShare(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
  showToast('Property link copied! Share it with your friends.', '📤');
}

function switchGalleryImg(src, thumbEl) {
  const main = document.getElementById('mainGalleryImg');
  if (main) main.src = src;
  document.querySelectorAll('.gallery-thumb').forEach(t => t.classList.remove('active'));
  thumbEl.classList.add('active');
}

// --- Schedule Visit & Contact Modals ---
function openScheduleModal(propId) {
  const pid = String(propId);
  if (!isLoggedIn()) {
    requireAuthForAction({
      type: 'schedule',
      propertyId: pid,
      message: 'Please log in to schedule a property visit.',
    });
    return;
  }

  const p = (currentDetailProperty && String(currentDetailProperty.id) === pid)
    ? currentDetailProperty
    : properties.find(x => String(x.id) === pid);
  if (!p) return;

  const istToday = getIstTodayDate();
  const prefillName = currentUser?.full_name || '';
  const prefillPhone = currentUser?.phone || '';

  const html = `
    <button class="modal-close-btn" onclick="closeModal()">✕</button>
    <div class="b4u-modal-head">
      <h3>Schedule Property Visit</h3>
      <p class="muted">Request an in-person tour for <strong>${escapeHtml(p.name)}</strong></p>
    </div>

    <form class="b4u-modal-form" onsubmit="handleScheduleSubmit(event, '${escapeAttr(p.id)}')">
      <div class="b4u-field">
        <label>Selected Property</label>
        <input readonly value="${escapeAttr(p.name)}">
      </div>
      <div class="b4u-modal-grid-2">
        <div class="b4u-field">
          <label for="visitName">Your Name</label>
          <input required id="visitName" value="${escapeAttr(prefillName)}" placeholder="Enter your full name">
        </div>
        <div class="b4u-field">
          <label for="visitPhone">Phone Number</label>
          <input required type="tel" id="visitPhone" value="${escapeAttr(prefillPhone)}" placeholder="+91 98765 43210">
        </div>
      </div>
      <div class="b4u-field">
        <label for="visitDate">Preferred Date (IST)</label>
        <input required type="date" id="visitDate" min="${istToday}" value="${istToday}" onclick="try{this.showPicker()}catch{}" onchange="loadVisitSlotsForModal('${escapeAttr(p.id)}', this.value)" style="cursor:pointer;">
      </div>
      <div class="b4u-field">
        <label>Select Time Slot</label>
        <input type="hidden" id="visitTime" value="">
        <div id="visitSlotGrid" class="visit-slot-grid">
          <p class="muted" style="font-size:12.5px; grid-column:1/-1;">Loading available slots...</p>
        </div>
        <p id="visitSlotStatusNote" class="muted" style="font-size:12px; margin-top:6px;"></p>
      </div>
      <div class="b4u-field">
        <label for="visitMessage">Additional Message (Optional)</label>
        <textarea id="visitMessage" rows="2" placeholder="Any specific questions or requirements for the visit"></textarea>
      </div>
      <button type="submit" id="visitSubmitBtn" class="action-btn-primary">Submit Visit Request</button>
    </form>
  `;
  openModal(html);
  loadVisitSlotsForModal(p.id, istToday);
}

function getIstTodayDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find(p => p.type === 'year')?.value || '2026';
  const m = parts.find(p => p.type === 'month')?.value || '01';
  const d = parts.find(p => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

async function loadVisitSlotsForModal(propId, visitDate) {
  const grid = document.getElementById('visitSlotGrid');
  const hiddenInput = document.getElementById('visitTime');
  const noteEl = document.getElementById('visitSlotStatusNote');
  if (!grid || !hiddenInput) return;

  hiddenInput.value = '';
  grid.innerHTML = `<p class="muted" style="font-size:12.5px; grid-column:1/-1;">Checking slot availability...</p>`;
  if (noteEl) noteEl.textContent = '';

  try {
    const res = await fetch(`${API_BASE_URL}/properties/${encodeURIComponent(propId)}/visit-slots?date=${encodeURIComponent(visitDate)}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      grid.innerHTML = `<p class="muted" style="font-size:12.5px; grid-column:1/-1; color:#dc2626;">${escapeHtml(data.error || 'Unable to load visit slots.')}</p>`;
      return;
    }

    const slots = Array.isArray(data.slots) ? data.slots : [];
    if (!slots.length) {
      grid.innerHTML = `<p class="muted" style="font-size:12.5px; grid-column:1/-1;">No slots configured.</p>`;
      return;
    }

    let availableCount = 0;
    grid.innerHTML = slots.map(s => {
      if (s.available) availableCount += 1;
      const reason = s.unavailable_reason === 'past'
        ? 'Past slot'
        : (s.unavailable_reason === 'booked' ? 'Booked / Pending' : 'Available');
      return `
        <button type="button"
          class="visit-slot-btn ${s.available ? '' : 'unavailable'}"
          ${s.available ? '' : 'disabled'}
          onclick="selectVisitSlot(this, '${escapeAttr(s.slot)}')">
          <span>${escapeHtml(s.slot)}</span>
          <small style="display:block; font-size:11px; opacity:0.8; margin-top:2px;">${escapeHtml(reason)}</small>
        </button>
      `;
    }).join('');

    if (noteEl) {
      noteEl.textContent = availableCount > 0
        ? `${availableCount} of ${slots.length} slots open for ${visitDate}. Pending requests remain reserved until reviewed.`
        : `No slots remain for ${visitDate}. Please choose another date.`;
    }
  } catch {
    grid.innerHTML = `<p class="muted" style="font-size:12.5px; grid-column:1/-1; color:#dc2626;">Could not reach server to load visit slots.</p>`;
  }
}

function selectVisitSlot(btn, slotValue) {
  const hiddenInput = document.getElementById('visitTime');
  const grid = document.getElementById('visitSlotGrid');
  if (!hiddenInput || !grid || btn.disabled) return;
  grid.querySelectorAll('.visit-slot-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  hiddenInput.value = slotValue;
}

async function handleScheduleSubmit(e, propId) {
  e.preventDefault();
  if (!isStudentUser()) {
    closeModal();
    showToast("Only Property Seeker accounts can submit visit requests.", "🔒");
    return;
  }

  const name = document.getElementById('visitName').value.trim();
  const phone = document.getElementById('visitPhone').value.trim();
  const date = document.getElementById('visitDate').value;
  const time = document.getElementById('visitTime').value.trim();
  const extraMsg = (document.getElementById('visitMessage')?.value || '').trim();

  if (!time) {
    showToast("Please select an available visit time slot.", "⚠️");
    return;
  }

  const message = extraMsg
    ? `Requested property visit (${time}) — ${extraMsg}`
    : `Requested property visit (${time})`;

  try {
    const res = await fetch(`${API_BASE_URL}/seeker/enquiries`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        enquiry_type: 'visit',
        property_id: String(propId),
        sender_name: name,
        sender_phone: phone,
        visit_date: date,
        visit_time: time,
        message,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || "Unable to submit visit request.", "❌");
      if (res.status === 409) {
        loadVisitSlotsForModal(propId, date);
      }
      return;
    }
    closeModal();
    showToast(`Visit request submitted for ${date} (${time})!`, "🎉");
  } catch {
    showToast("Could not reach server to book visit.", "⚠️");
  }
}

function openContactModal(propId) {
  const pid = String(propId);
  if (!isLoggedIn()) {
    requireAuthForAction({
      type: 'contactOwner',
      propertyId: pid,
      message: 'Please log in to contact property owners directly.',
    });
    return;
  }

  const p = (currentDetailProperty && String(currentDetailProperty.id) === pid)
    ? currentDetailProperty
    : properties.find(x => String(x.id) === pid);
  if (!p) return;

  const prefillName = currentUser?.full_name || '';
  const prefillPhone = currentUser?.phone || '';

  const html = `
    <button class="modal-close-btn" onclick="closeModal()">✕</button>
    <div class="b4u-modal-head">
      <h3>Contact Property Owner</h3>
      <p class="muted">Send a direct enquiry to the owner of <strong>${escapeHtml(p.name)}</strong></p>
    </div>

    <form class="b4u-modal-form" onsubmit="handleContactOwnerSubmit(event, '${escapeAttr(p.id)}')">
      <div class="b4u-modal-grid-2">
        <div class="b4u-field">
          <label for="chatName">Your Name</label>
          <input required id="chatName" value="${escapeAttr(prefillName)}" placeholder="Your full name">
        </div>
        <div class="b4u-field">
          <label for="chatPhone">Phone (Optional)</label>
          <input type="tel" id="chatPhone" value="${escapeAttr(prefillPhone)}" placeholder="+91 98765 43210">
        </div>
      </div>
      <div class="b4u-field">
        <label for="chatMsg">Your Message</label>
        <textarea required id="chatMsg" placeholder="Ask about availability, move-in dates, or house rules" rows="3"></textarea>
      </div>
      <button type="submit" class="action-btn-primary">
        Send Enquiry to Owner
      </button>
    </form>
  `;
  openModal(html);
}

async function handleContactOwnerSubmit(e, propId) {
  e.preventDefault();
  if (!isStudentUser()) {
    closeModal();
    showToast("Only Property Seeker accounts can contact property owners.", "🔒");
    return;
  }

  const name = document.getElementById('chatName').value.trim();
  const phone = (document.getElementById('chatPhone')?.value || '').trim();
  const message = document.getElementById('chatMsg').value.trim();

  try {
    const res = await fetch(`${API_BASE_URL}/seeker/enquiries`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        enquiry_type: 'owner_contact',
        property_id: String(propId),
        sender_name: name,
        sender_phone: phone || null,
        message,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || "Unable to send enquiry.", "❌");
      return;
    }
    closeModal();
    showToast("Enquiry saved and sent to the property owner!", "✅");
  } catch {
    showToast("Could not reach server to send enquiry.", "⚠️");
  }
}

// --- Modal Helper Methods ---
function openModal(contentHtml) {
  const overlay = document.getElementById('modalOverlay');
  const container = document.getElementById('modalContainer');
  if (overlay && container) {
    container.innerHTML = contentHtml;
    overlay.classList.add('active');
  }
}

function closeModal() {
  const overlay = document.getElementById('modalOverlay');
  if (overlay) overlay.classList.remove('active');
}

function closeModalOnOverlay(e) {
  if (e.target.id === 'modalOverlay') closeModal();
}

// Close modal on Escape
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

// --- Wishlist / Saved Stays Page ---
async function wishlistPage() {
  if (!isLoggedIn()) {
    requireAuthForAction({
      type: 'page',
      page: 'wishlist',
      message: 'Please log in to view and save properties to your personal account.',
    });
    return;
  }
  if (!isStudentUser()) {
    showToast("Saved Stays is available for Property Seeker accounts.", "🔒");
    showPage('home');
    return;
  }

  const appEl = document.getElementById("app");
  if (appEl) {
    appEl.innerHTML = `<section class="section wishlist-page-marker" style="text-align:center; padding:60px 20px;"><p style="color:var(--text-muted); font-weight:600;">Loading your saved stays...</p></section>`;
  }

  const savedRows = await syncSeekerFavorites();
  const favProps = savedRows.filter((r) => r.property && !r.is_unavailable).map((r) => normalizeProperty(r.property));
  const unavailableRows = savedRows.filter((r) => !r.property || r.is_unavailable);

  appEl.innerHTML = `
  <section class="section wishlist-page-marker">
    <div class="section-header-modern">
      <div>
        <div class="section-tag">Your Wishlist</div>
        <h2 class="section-title">Saved Accommodations (${savedRows.length})</h2>
        <p class="section-subtitle">Synced with your Property Seeker account across sessions and devices.</p>
      </div>
      ${savedRows.length ? `<button class="back-btn" onclick="clearAllFavorites()">Clear All</button>` : ''}
    </div>

    ${savedRows.length ? `
      ${favProps.length ? `<div class="cards-grid">${favProps.map(card).join('')}</div>` : ''}
      ${unavailableRows.length ? `
        <div style="margin-top:24px;">
          <h3 style="margin-bottom:12px;">Unavailable or Archived Saved Stays (${unavailableRows.length})</h3>
          <div class="seeker-enquiry-list">
            ${unavailableRows.map((item) => `
              <div class="seeker-enquiry-card">
                <div class="seeker-enquiry-head">
                  <div>
                    <strong>${escapeHtml(item.property?.name || 'Listing no longer available')}</strong>
                    <div class="muted" style="font-size:13px;">${escapeHtml(item.property?.location || 'This property is currently archived or unavailable')}</div>
                  </div>
                  <div style="display:flex; gap:8px; align-items:center;">
                    <span class="status-pill unavailable">Unavailable / Archived</span>
                    <button class="back-btn" style="padding:6px 12px; font-size:12px;" onclick="confirmRemoveFavorite('${escapeAttr(item.property_id)}', '${escapeAttr(item.property?.name || 'this stay')}')">Remove</button>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    ` : `
      <div class="empty" style="padding:80px 20px;">
        <div style="font-size:52px; margin-bottom:16px;">🤍</div>
        <h3>No saved stays yet</h3>
        <p class="muted" style="margin-top:6px;">Click the heart icon on any stay card while browsing to save it to your account.</p>
        <button class="cta-pill-btn" style="margin-top:20px;" onclick="showPage('explore')">Start Shortlisting Places →</button>
      </div>
    `}
  </section>`;
}

async function clearAllFavorites() {
  if (!isStudentUser() || !favorites.length) return;
  if (!window.confirm(`Remove all ${favorites.length} saved stays from your account?`)) return;
  await Promise.all(
    [...favorites].map((pid) =>
      fetch(`${API_BASE_URL}/seeker/favorites/${encodeURIComponent(pid)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {})
    )
  );
  await syncSeekerFavorites();
  wishlistPage();
  showToast("Saved stays cleared", "🗑️");
}

// --- Compare Stays Page ---
async function comparePage() {
  if (compareList.length > 0 && properties.length === 0) {
    const res = await fetchPublicProperties();
    if (res.ok) setPublicPropertiesCache(res.properties);
  }
  const compareProps = properties.filter(p => compareList.includes(String(p.id)));

  document.getElementById("app").innerHTML = `
  <section class="compare-container">
    <div class="section-header-modern">
      <div>
        <div class="section-tag">Side-by-Side Analysis</div>
        <h2 class="section-title">Compare Selected Accommodations</h2>
        <p class="section-subtitle">Evaluate rent, security deposits, amenities, food, and curfew rules.</p>
      </div>
      ${compareProps.length ? `<button class="back-btn" onclick="clearCompareList()">Clear Comparison</button>` : ''}
    </div>

    ${compareProps.length >= 2 ? `
      <div class="compare-table-wrapper">
        <table class="compare-table">
          <thead>
            <tr>
              <th>Features</th>
              ${compareProps.map(p => `
                <th>
                  <div class="compare-prop-head">
                    <img src="${p.img}" class="compare-prop-thumb" alt="${p.name}">
                    <div>
                      <strong>${p.name}</strong>
                      <div class="muted" style="font-size:12px;">${p.location}</div>
                    </div>
                  </div>
                </th>
              `).join('')}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Monthly Rent</strong></td>
              ${compareProps.map(p => `<td><strong style="color:var(--accent); font-size:16px;">₹${p.price.toLocaleString()}</strong></td>`).join('')}
            </tr>
            <tr>
              <td><strong>Security Deposit</strong></td>
              ${compareProps.map(p => `<td>₹${(p.deposit || p.price).toLocaleString()}</td>`).join('')}
            </tr>
            <tr>
              <td><strong>Property Type</strong></td>
              ${compareProps.map(p => `<td><span class="badge-type">${p.type}</span></td>`).join('')}
            </tr>
            <tr>
              <td><strong>Sharing / Room</strong></td>
              ${compareProps.map(p => `<td>${p.sharing || 'Single / Double'}</td>`).join('')}
            </tr>
            <tr>
              <td><strong>Food / Mess</strong></td>
              ${compareProps.map(p => `<td>${p.meals || 'Self Cooking'}</td>`).join('')}
            </tr>
            <tr>
              <td><strong>Curfew Time</strong></td>
              ${compareProps.map(p => `<td>${p.curfew || 'No Curfew'}</td>`).join('')}
            </tr>
            <tr>
              <td><strong>Rating</strong></td>
              ${compareProps.map(p => `<td>⭐ ${p.rating !== null && p.rating !== undefined ? Number(p.rating).toFixed(1) : 'New'} (${p.reviewsCount || 0} reviews)</td>`).join('')}
            </tr>
            <tr>
              <td><strong>Key Amenities</strong></td>
              ${compareProps.map(p => `<td>${(p.amenities || []).slice(0, 4).map(escapeHtml).join(', ')}</td>`).join('')}
            </tr>
            <tr>
              <td><strong>Action</strong></td>
              ${compareProps.map(p => `
                <td>
                  <button class="p-detail-btn" onclick="details('${escapeAttr(p.id)}')">Full Details</button>
                </td>
              `).join('')}
            </tr>
          </tbody>
        </table>
      </div>
    ` : `
      <div class="empty" style="padding:80px 20px;">
        <div style="font-size:52px; margin-bottom:16px;">⚖️</div>
        <h3>Select at least 2 properties to compare</h3>
        <p class="muted" style="margin-top:6px;">Click the ⚖️ compare icon on any property card to view a side-by-side spec comparison.</p>
        <button class="cta-pill-btn" style="margin-top:20px;" onclick="showPage('explore')">Explore Properties to Compare →</button>
      </div>
    `}
  </section>`;
}

function clearCompareList() {
  compareList = [];
  localStorage.setItem('b4u_compare', JSON.stringify(compareList));
  updateBadges();
  comparePage();
  showToast("Comparison cleared", "🗑️");
}

// --- Rent Budget Affordability Estimator ---
function calculatorPage() {
  document.getElementById("app").innerHTML = `
  <section class="calc-container">
    <div style="text-align:center; max-width:650px; margin:0 auto 30px;">
      <div class="section-tag">Financial Planning Tool</div>
      <h2 class="section-title">Rent Affordability Calculator</h2>
      <p class="section-subtitle">Financial experts recommend spending no more than <strong>30%–35%</strong> of your monthly income or student allowance on housing.</p>
    </div>

    <div class="calc-card-modern">
      <div class="calc-slider-box">
        <div class="calc-slider-header">
          <span>Your Monthly Income / Allowance</span>
          <strong id="sliderDisplayVal">₹25,000</strong>
        </div>
        <input type="range" class="calc-range-slider" min="6000" max="80000" step="1000" value="25000" id="incomeSlider" oninput="updateRentCalculations()">
      </div>

      <div class="calc-breakdown-grid">
        <div class="calc-result-box" style="border-color:var(--accent);">
          <small style="font-weight:700; color:var(--accent); text-transform:uppercase;">Recommended Max Rent</small>
          <strong id="calcMaxRent" style="color:var(--accent);">₹7,500</strong>
          <span class="muted" style="font-size:12px;">30% allocation</span>
        </div>
        <div class="calc-result-box">
          <small style="font-weight:700; text-transform:uppercase;">Food & Groceries</small>
          <strong id="calcFood">₹6,250</strong>
          <span class="muted" style="font-size:12px;">25% allocation</span>
        </div>
        <div class="calc-result-box">
          <small style="font-weight:700; text-transform:uppercase;">Transport & Savings</small>
          <strong id="calcSavings">₹11,250</strong>
          <span class="muted" style="font-size:12px;">45% remainder</span>
        </div>
      </div>

      <div style="margin-top:30px; text-align:center;">
        <button class="cta-pill-btn" onclick="applyCalculatedBudget()">
          Find Stays Within This Budget →
        </button>
      </div>
    </div>
  </section>`;
}

function updateRentCalculations() {
  const income = Number(document.getElementById('incomeSlider').value);
  document.getElementById('sliderDisplayVal').textContent = `₹${income.toLocaleString()}`;

  const maxRent = Math.round(income * 0.30);
  const food = Math.round(income * 0.25);
  const savings = income - maxRent - food;

  document.getElementById('calcMaxRent').textContent = `₹${maxRent.toLocaleString()}`;
  document.getElementById('calcFood').textContent = `₹${food.toLocaleString()}`;
  document.getElementById('calcSavings').textContent = `₹${savings.toLocaleString()}`;
}

function applyCalculatedBudget() {
  const income = Number(document.getElementById('incomeSlider').value);
  const maxRent = Math.round(income * 0.30);

  filterState.maxPrice = maxRent;
  filterState.type = "All";
  filterState.query = "";
  showPage('explore');
  showToast(`Showing stays up to ₹${maxRent.toLocaleString()} / month`, "🎯");
}

// --- About Page ---
function aboutPage() {
  document.getElementById("app").innerHTML = `
  <section class="section">
    <div style="text-align:center; max-width:750px; margin:0 auto 40px;">
      <div class="section-tag">About B4Umove</div>
      <h2 class="section-title">Redefining How India Discovers Living Stays</h2>
      <p class="section-subtitle">Born out of the real-world housing struggles faced by college students and early-career movers across Delhi-NCR and major educational hubs.</p>
    </div>

    <div class="category-cards-grid" style="margin-bottom:40px;">
      <div class="cat-card-modern">
        <div class="cat-icon-bubble">${b4uIcon('target')}</div>
        <h3>Our Core Mission</h3>
        <p>To provide transparent pricing, zero brokerage, real photos, and direct owner enquiries so nobody moves blindly.</p>
      </div>

      <div class="cat-card-modern">
        <div class="cat-icon-bubble">${b4uIcon('shield')}</div>
        <h3>Approved Listings</h3>
        <p>Every listed PG, hostel, and apartment is reviewed for basic water supply, electricity backup, and student security.</p>
      </div>

      <div class="cat-card-modern">
        <div class="cat-icon-bubble">${b4uIcon('home')}</div>
        <h3>Campus Proximity</h3>
        <p>Engineered around top institutions like KIET, AKGEC, DU Colleges, JSS, and corporate tech parks.</p>
      </div>

      <div class="cat-card-modern">
        <div class="cat-icon-bubble">${b4uIcon('chart')}</div>
        <h3>Fast Discovery</h3>
        <p>Single Page Application architecture with instant filtering, side-by-side comparison, and dark mode support.</p>
      </div>
    </div>
  </section>`;
}

// --- Add Property Listing Page ---
async function addPage(existingProp = null) {
  ownerEditPropertyId = existingProp ? String(existingProp.id) : null;
  ownerSelectedFiles = [];
  const appEl = document.getElementById("app");
  if (appEl) {
    appEl.innerHTML = `<section class="section" style="text-align:center; padding:60px 20px;"><p style="color:var(--text-muted); font-weight:600;">Verifying access...</p></section>`;
  }

  const check = await verifyServerRole(['owner']);
  if (!check) {
    showToast("Please log in to continue.", "🔒");
    loginPage();
    return;
  }
  if (!check.authorized) {
    showToast("Only Property Owners can add or edit listings.", "🔒");
    homePage();
    return;
  }

  appEl.innerHTML = `
  <section class="section" style="max-width:760px; margin:0 auto;">
    <div class="section-header-modern" style="text-align:center; display:block;">
      <div class="section-tag">Owner & Partner Portal</div>
      <h2 class="section-title">${existingProp ? 'Edit Property Listing' : 'Add a New Property'}</h2>
      <p class="section-subtitle">${existingProp ? 'Update your accommodation details. Administrative review rules still apply.' : 'New listings are submitted as Pending Approval and reviewed by an administrator before going live.'}</p>
    </div>

    ${renderPropertyFormHtml(existingProp)}
  </section>`;
}

function renderPropertyFormHtml(p = null) {
  const isEdit = Boolean(p && p.id);
  const amenitiesStr = Array.isArray(p?.amenities) ? p.amenities.join(', ') : '';

  return `
    <div class="movefit-disclaimer" style="margin-bottom:16px;">
      ℹ️ <strong>Moderation Notice:</strong> New listings start as <strong>Pending Approval</strong>, unverified, and unfeatured. Edited listings retain their moderation rules and may require administrative review.
    </div>

    <div id="propertyFormErrorBox" style="display:none; margin-bottom:14px; background:var(--rose-bg); color:var(--rose); border:1px solid var(--rose); padding:10px 12px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;"></div>

    <form class="filter-bar-modern" onsubmit="addListing(event)" style="display:grid; gap:16px;">
      <div class="filter-control">
        <label for="listingName">Property Name *</label>
        <input id="listingName" required placeholder="e.g. Green Meadows Luxury PG" value="${escapeAttr(p?.name || '')}">
      </div>

      <div class="form-grid-2">
        <div class="filter-control">
          <label for="listingCity">City *</label>
          <input id="listingCity" required placeholder="e.g. Ghaziabad / Noida" value="${escapeAttr(p?.city || '')}">
        </div>
        <div class="filter-control">
          <label for="listingLocation">Locality / Address *</label>
          <input id="listingLocation" required placeholder="e.g. Muradnagar, near KIET" value="${escapeAttr(p?.location || '')}">
        </div>
      </div>

      <div class="form-grid-2">
        <div class="filter-control">
          <label for="listingPrice">Monthly Rent (₹) *</label>
          <input id="listingPrice" type="number" min="500" required placeholder="6500" value="${escapeAttr(p?.price ?? '')}">
        </div>
        <div class="filter-control">
          <label for="listingDeposit">Security Deposit (₹) *</label>
          <input id="listingDeposit" type="number" min="0" required placeholder="6500" value="${escapeAttr(p?.deposit ?? '')}">
        </div>
      </div>

      <div class="form-grid-2">
        <div class="filter-control">
          <label for="listingType">Property Type *</label>
          <select id="listingType">
            ${['PG', 'Flat', 'Hostel', 'Room'].map((t) => `<option value="${t}" ${p?.type === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
        <div class="filter-control">
          <label for="listingGender">Gender Suitability *</label>
          <select id="listingGender">
            ${['Boys', 'Girls', 'Co-ed', 'Family / Bachelors'].map((g) => `<option value="${g}" ${p?.gender === g ? 'selected' : ''}>${g}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="form-grid-2">
        <div class="filter-control">
          <label for="listingSharing">Sharing / Layout *</label>
          <input id="listingSharing" required placeholder="e.g. Double / Single Room" value="${escapeAttr(p?.sharing || '')}">
        </div>
        <div class="filter-control">
          <label for="listingMeals">Meals / Mess *</label>
          <input id="listingMeals" required placeholder="e.g. 3 Meals Included / Self Cooking" value="${escapeAttr(p?.meals || '')}">
        </div>
      </div>

      <div class="form-grid-2">
        <div class="filter-control">
          <label for="listingCurfew">Curfew Policy *</label>
          <input id="listingCurfew" required placeholder="e.g. 10:30 PM / No Curfew" value="${escapeAttr(p?.curfew || '')}">
        </div>
        <div class="filter-control">
          <label for="listingDistance">Distance Label *</label>
          <input id="listingDistance" required placeholder="e.g. 400m from KIET Gate" value="${escapeAttr(p?.distance || '')}">
        </div>
      </div>

      <div class="form-grid-2">
        <div class="filter-control">
          <label for="listingDistanceMeters">Distance in Meters (Optional)</label>
          <input id="listingDistanceMeters" type="number" min="0" placeholder="e.g. 400" value="${escapeAttr(p?.distance_meters ?? '')}">
        </div>
        <div class="filter-control">
          <label for="listingAvailable">Initial Availability</label>
          <select id="listingAvailable" ${p?.is_archived ? 'disabled' : ''}>
            <option value="true" ${p?.is_available !== false ? 'selected' : ''}>Available</option>
            <option value="false" ${p?.is_available === false ? 'selected' : ''}>Unavailable</option>
          </select>
        </div>
      </div>

      ${!isEdit ? `
      <!-- Device Multi-Image Upload Zone -->
      <div class="filter-control">
        <label>Property Photos (JPEG, PNG, WebP · max 5 MB each, up to 10)</label>
        <div class="file-upload-dropzone" id="listingDropzone" onclick="document.getElementById('listingFileInput').click()" ondragover="handleListingDragOver(event)" ondragleave="handleListingDragLeave(event)" ondrop="handleListingDrop(event)">
          <input type="file" id="listingFileInput" accept="image/jpeg,image/png,image/webp" multiple style="display:none;" onchange="handleListingFileSelect(event)">
          <div class="dropzone-content" id="dropzonePrompt">
            <div class="dropzone-icon">📸</div>
            <div class="dropzone-text">
              <span class="dropzone-title"><strong>Select up to 10 photos</strong> or drag & drop here</span>
              <span class="dropzone-sub">JPEG, PNG, or WebP (max 5 MB per image)</span>
            </div>
            <button type="button" class="dropzone-browse-btn">Browse Files</button>
          </div>
          <div id="multiImagePreviewGrid" style="display:none; width:100%;"></div>
        </div>
      </div>
      ` : ''}

      <div class="filter-control">
        <div class="label-with-action">
          <label for="listingDesc">Description *</label>
          ${isAdminUser() ? `
            <button type="button" class="ai-sparkle-pill-btn" onclick="generateAiListingDesc()">
              <span>Auto-Write with AI</span>
            </button>
          ` : ''}
        </div>
        <textarea id="listingDesc" required placeholder="Describe the room, food, proximity to campus or metro..." rows="3" style="width:100%; padding:12px; border:1px solid var(--border-subtle); border-radius:var(--radius-md); background:var(--bg-main); color:var(--text-main); font-family:inherit;">${escapeHtml(p?.description || p?.desc || '')}</textarea>
      </div>

      <div class="filter-control">
        <label for="listingAmenities">Amenities (Comma-separated)</label>
        <input id="listingAmenities" placeholder="e.g. Wi-Fi, AC, Power backup, Food Included, RO Water" value="${escapeAttr(amenitiesStr)}">
      </div>

      <div id="listingUploadStatus" class="muted" style="display:none; font-size:13px; font-weight:600;"></div>

      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button class="action-btn-primary" type="submit" id="listingSubmitBtn" style="flex:1;">
          ${isEdit ? '✓ Save Property Changes' : '✓ Submit Property for Review'}
        </button>
        ${isEdit && isOwnerUser() ? `<button type="button" class="back-btn" onclick="renderOwnerTab('properties')">Cancel</button>` : ''}
      </div>
    </form>`;
}

const ALLOWED_OWNER_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_OWNER_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_OWNER_IMAGE_COUNT = 10;

function validateOwnerImageFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length > MAX_OWNER_IMAGE_COUNT) {
    return { error: `You can upload up to ${MAX_OWNER_IMAGE_COUNT} images per request.` };
  }
  for (const file of files) {
    if (!ALLOWED_OWNER_IMAGE_MIMES.has(file.type)) {
      return { error: `"${file.name}" is not supported. Only JPEG, PNG, and WebP images are allowed.` };
    }
    if (file.size > MAX_OWNER_IMAGE_BYTES) {
      return { error: `"${file.name}" exceeds the 5 MB per-image limit.` };
    }
  }
  return { files };
}

function handleListingFileSelect(event) {
  const { files, error } = validateOwnerImageFiles(event.target.files);
  if (error) {
    showToast(error, "⚠️");
    return;
  }
  ownerSelectedFiles = files;
  renderSelectedFilesPreview(files, 'dropzonePrompt', 'multiImagePreviewGrid', 'listingDropzone');
}

function renderSelectedFilesPreview(files, promptId, gridId, dropzoneId) {
  const promptBox = document.getElementById(promptId);
  const grid = document.getElementById(gridId);
  const dropzone = document.getElementById(dropzoneId);
  if (!grid) return;

  if (!files || !files.length) {
    grid.style.display = 'none';
    grid.innerHTML = '';
    if (promptBox) promptBox.style.display = 'flex';
    if (dropzone) dropzone.classList.remove('has-file');
    return;
  }

  if (promptBox) promptBox.style.display = 'none';
  if (dropzone) dropzone.classList.add('has-file');
  grid.style.display = 'grid';
  grid.className = 'owner-image-grid';
  grid.innerHTML = files.map((file) => {
    const url = URL.createObjectURL(file);
    return `
      <div class="owner-image-tile">
        <img src="${url}" alt="${escapeAttr(file.name)}" onload="if(window.URL&&typeof window.URL.revokeObjectURL==='function')window.URL.revokeObjectURL(this.src)">
        <small style="word-break:break-word;">${escapeHtml(file.name)} (${(file.size / 1024 / 1024).toFixed(2)} MB)</small>
      </div>`;
  }).join('');
}

function clearListingFile(e) {
  if (e) e.stopPropagation();
  ownerSelectedFiles = [];
  const fileInput = document.getElementById("listingFileInput");
  if (fileInput) fileInput.value = "";
  renderSelectedFilesPreview([], 'dropzonePrompt', 'multiImagePreviewGrid', 'listingDropzone');
}

function handleListingDragOver(e) {
  e.preventDefault();
  e.stopPropagation();
  const dropzone = document.getElementById("listingDropzone");
  if (dropzone) dropzone.classList.add("dragover");
}

function handleListingDragLeave(e) {
  e.preventDefault();
  e.stopPropagation();
  const dropzone = document.getElementById("listingDropzone");
  if (dropzone) dropzone.classList.remove("dragover");
}

function handleListingDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  const dropzone = document.getElementById("listingDropzone");
  if (dropzone) dropzone.classList.remove("dragover");
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
    const { files, error } = validateOwnerImageFiles(e.dataTransfer.files);
    if (error) {
      showToast(error, "⚠️");
      return;
    }
    ownerSelectedFiles = files;
    renderSelectedFilesPreview(files, 'dropzonePrompt', 'multiImagePreviewGrid', 'listingDropzone');
  }
}

async function addListing(e) {
  e.preventDefault();
  const errEl = document.getElementById('propertyFormErrorBox');
  const statusEl = document.getElementById('listingUploadStatus');
  const submitBtn = document.getElementById('listingSubmitBtn');
  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }

  const showErr = (msg) => {
    if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
    showToast(msg, "❌");
  };

  const name = document.getElementById("listingName")?.value.trim() || '';
  const city = document.getElementById("listingCity")?.value.trim() || '';
  const location = document.getElementById("listingLocation")?.value.trim() || '';
  const price = Number(document.getElementById("listingPrice")?.value);
  const deposit = Number(document.getElementById("listingDeposit")?.value);
  const type = document.getElementById("listingType")?.value || 'PG';
  const gender = document.getElementById("listingGender")?.value || 'Boys';
  const sharing = document.getElementById("listingSharing")?.value.trim() || '';
  const meals = document.getElementById("listingMeals")?.value.trim() || '';
  const curfew = document.getElementById("listingCurfew")?.value.trim() || '';
  const distance = document.getElementById("listingDistance")?.value.trim() || '';
  const rawDistMeters = document.getElementById("listingDistanceMeters")?.value.trim() || '';
  const is_available = document.getElementById("listingAvailable")?.value !== 'false';
  const description = document.getElementById("listingDesc")?.value.trim() || '';
  const amenitiesStr = document.getElementById("listingAmenities")?.value.trim() || '';
  const amenities = amenitiesStr ? amenitiesStr.split(",").map((a) => a.trim()).filter(Boolean) : [];

  if (!name || !city || !location || !sharing || !meals || !curfew || !distance || !description) {
    showErr("Please complete all required (*) property fields.");
    return;
  }
  if (!Number.isInteger(price) || price <= 0) {
    showErr("Monthly rent must be a positive whole number.");
    return;
  }
  if (!Number.isInteger(deposit) || deposit < 0) {
    showErr("Security deposit must be zero or a positive whole number.");
    return;
  }
  const distance_meters = rawDistMeters === '' ? null : Number(rawDistMeters);
  if (distance_meters !== null && (!Number.isInteger(distance_meters) || distance_meters < 0)) {
    showErr("Distance in meters must be a non-negative whole number.");
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  if (statusEl) {
    statusEl.style.display = 'block';
    statusEl.textContent = ownerEditPropertyId ? 'Saving property changes...' : 'Submitting property listing...';
  }

  try {
    const isEdit = Boolean(ownerEditPropertyId);
    const endpoint = isEdit
      ? `${API_BASE_URL}/properties/${encodeURIComponent(ownerEditPropertyId)}`
      : `${API_BASE_URL}/properties`;
    const method = isEdit ? 'PATCH' : 'POST';

    const res = await fetch(endpoint, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        name,
        description,
        type,
        location,
        city,
        price,
        deposit,
        gender,
        sharing,
        meals,
        curfew,
        distance,
        distance_meters,
        amenities,
        is_available,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.property) {
      showErr(data.error || "Unable to save property listing.");
      return;
    }

    const savedPropId = data.property.id;
    if (!isEdit && ownerSelectedFiles.length > 0) {
      if (statusEl) statusEl.textContent = `Uploading ${ownerSelectedFiles.length} image(s)...`;
      const fd = new FormData();
      ownerSelectedFiles.forEach((f) => fd.append('images', f));
      const imgRes = await fetch(`${API_BASE_URL}/properties/${encodeURIComponent(savedPropId)}/images`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
        body: fd,
      });
      const imgData = await imgRes.json().catch(() => ({}));
      if (!imgRes.ok) {
        showToast(`Property saved, but image upload failed: ${imgData.error || 'Unknown error'}`, "⚠️");
      }
    }

    ownerSelectedFiles = [];
    ownerEditPropertyId = null;
    showToast(isEdit ? "Property updated successfully!" : "Property submitted for admin approval!", "🎉");

    if (isOwnerUser()) {
      ownerDashboardPage('properties');
    } else if (isAdminUser()) {
      showPage('dashboard');
    } else {
      showPage('home');
    }
  } catch {
    showErr("Could not reach backend server. Your entered form data has been preserved.");
  } finally {
    if (submitBtn) submitBtn.disabled = false;
    if (statusEl) statusEl.style.display = 'none';
  }
}

// --- Property Seeker Dashboard (Phase 2 — 'student' role displayed as Property Seeker) ---
async function seekerDashboardPage(initialTab = seekerActiveTab || 'overview') {
  seekerActiveTab = initialTab;
  const appEl = document.getElementById("app");
  if (appEl) {
    appEl.innerHTML = `<section class="section" style="text-align:center; padding:60px 20px;"><p style="color:var(--text-muted); font-weight:600;">Verifying Property Seeker access...</p></section>`;
  }

  const check = await verifyServerRole(['student']);
  if (!check) {
    requireAuthForAction({
      type: 'page',
      page: 'seekerDashboard',
      message: 'Please log in as a Property Seeker to access your dashboard.',
    });
    return;
  }
  if (!check.authorized) {
    showToast("Property Seeker Dashboard is available only for Property Seeker accounts.", "🔒");
    showPage(isAdminUser() ? 'dashboard' : 'home');
    return;
  }

  const userName = check.user.full_name || 'Property Seeker';
  appEl.innerHTML = `
  <section class="section">
    <div class="seeker-dashboard-shell">
      <aside class="seeker-sidebar" aria-label="Property Seeker Navigation">
        <div class="seeker-sidebar-user">
          <div style="font-weight:800; font-size:16px; color:var(--text-main);">${escapeHtml(userName)}</div>
          <div class="muted" style="font-size:12.5px; word-break:break-word;">${escapeHtml(check.user.email || '')}</div>
          <span class="seeker-role-pill">🧭 Property Seeker</span>
        </div>

        <button class="seeker-nav-btn ${seekerActiveTab === 'overview' ? 'active' : ''}" data-seeker-tab="overview" onclick="renderSeekerTab('overview')">${b4uIcon('chart')} Overview</button>
        <button class="seeker-nav-btn ${seekerActiveTab === 'saved' ? 'active' : ''}" data-seeker-tab="saved" onclick="renderSeekerTab('saved')">${b4uIcon('heart')} Saved Stays</button>
        <button class="seeker-nav-btn ${seekerActiveTab === 'enquiries' ? 'active' : ''}" data-seeker-tab="enquiries" onclick="renderSeekerTab('enquiries')">${b4uIcon('message')} My Enquiries</button>
        <button class="seeker-nav-btn ${seekerActiveTab === 'movefit' ? 'active' : ''}" data-seeker-tab="movefit" onclick="renderSeekerTab('movefit')">${b4uIcon('target')} MoveFit</button>
        <button class="seeker-nav-btn ${seekerActiveTab === 'activity' ? 'active' : ''}" data-seeker-tab="activity" onclick="renderSeekerTab('activity')">${b4uIcon('bell')} Activity</button>
        <button class="seeker-nav-btn ${seekerActiveTab === 'support' ? 'active' : ''}" data-seeker-tab="support" onclick="renderSeekerTab('support')">${b4uIcon('support')} Support</button>
        <button class="seeker-nav-btn ${seekerActiveTab === 'profile' ? 'active' : ''}" data-seeker-tab="profile" onclick="renderSeekerTab('profile')">${b4uIcon('user')} Profile</button>
      </aside>

      <div class="seeker-main-panel" id="seekerMainPanel">
        <div class="seeker-panel-card" style="text-align:center; padding:48px 20px;">
          <p class="muted" style="font-weight:600;">Loading your dashboard...</p>
        </div>
      </div>
    </div>
  </section>`;

  renderSeekerTab(seekerActiveTab);
}

async function renderSeekerTab(tabName) {
  seekerActiveTab = tabName;
  document.querySelectorAll('.seeker-nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.seekerTab === tabName);
  });

  const panel = document.getElementById('seekerMainPanel');
  if (!panel) return;

  panel.innerHTML = `
    <div class="seeker-panel-card" style="text-align:center; padding:48px 20px;">
      <p class="muted" style="font-weight:600;">Loading ${escapeHtml(tabName)}...</p>
    </div>`;

  if (tabName === 'overview') {
    await renderSeekerOverviewTab(panel);
  } else if (tabName === 'saved') {
    await renderSeekerSavedTab(panel);
  } else if (tabName === 'enquiries') {
    await renderSeekerEnquiriesTab(panel);
  } else if (tabName === 'movefit') {
    await renderSeekerMovefitTab(panel);
  } else if (tabName === 'activity') {
    await renderSeekerActivityTab(panel);
  } else if (tabName === 'support') {
    await renderSupportTab(panel, 'student');
  } else if (tabName === 'profile') {
    renderSeekerProfileTab(panel);
  }
}

async function renderSeekerOverviewTab(panel) {
  try {
    const res = await fetch(`${API_BASE_URL}/seeker/overview`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Unable to load overview.', "renderSeekerTab('overview')");
      return;
    }

    const stats = data.stats || { savedCount: 0, totalEnquiries: 0, pendingEnquiries: 0, respondedEnquiries: 0, hasMovefitProfile: false };
    const activity = Array.isArray(data.activity) ? data.activity : [];
    favorites = favorites; // Keep synced via syncSeekerFavorites if needed

    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="section-tag">Property Seeker Hub</div>
        <h2 style="margin-top:4px;">Welcome back, ${escapeHtml(currentUser?.full_name || 'Property Seeker')}!</h2>
        <p class="muted" style="margin-top:6px;">Track your saved stays, property enquiries, MoveFit budget match, and account details.</p>
      </div>

      <div class="seeker-stat-grid">
        <div class="metric-box">
          <div class="metric-icon-wrap">❤️</div>
          <div class="metric-info">
            <strong>${stats.savedCount}</strong>
            <span>Saved Stays</span>
          </div>
        </div>
        <div class="metric-box">
          <div class="metric-icon-wrap">📩</div>
          <div class="metric-info">
            <strong>${stats.totalEnquiries}</strong>
            <span>Total Enquiries</span>
          </div>
        </div>
        <div class="metric-box">
          <div class="metric-icon-wrap">⏳</div>
          <div class="metric-info">
            <strong>${stats.pendingEnquiries}</strong>
            <span>Pending Enquiries</span>
          </div>
        </div>
        <div class="metric-box">
          <div class="metric-icon-wrap">💬</div>
          <div class="metric-info">
            <strong>${stats.respondedEnquiries}</strong>
            <span>Responded</span>
          </div>
        </div>
      </div>

      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head" style="margin-bottom:14px;">
          <h3>Recent Activity</h3>
          <button class="back-btn" style="padding:6px 12px; font-size:12px;" onclick="renderSeekerTab('movefit')">
            ${stats.hasMovefitProfile ? '🎯 View MoveFit Matches' : '🎯 Set MoveFit Preferences'}
          </button>
        </div>
        ${activity.length ? `
          <div class="seeker-activity-list">
            ${activity.slice(0, 6).map((item) => `
              <div class="seeker-activity-item">
                <div class="seeker-enquiry-head">
                  <strong>${escapeHtml(item.title)}</strong>
                  <span class="muted" style="font-size:12px;">${formatSeekerDate(item.timestamp)}</span>
                </div>
                <div class="muted" style="font-size:13px; margin-top:4px;">${escapeHtml(item.detail || '')}</div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="empty" style="padding:36px 16px;">
            <div style="font-size:36px; margin-bottom:8px;">✨</div>
            <h4>No activity yet</h4>
            <p class="muted" style="margin-top:4px;">Save properties, submit enquiries, or configure MoveFit to see your activity here.</p>
            <button class="cta-pill-btn" style="margin-top:14px;" onclick="showPage('explore')">Explore Stays →</button>
          </div>
        `}
      </div>`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load overview.', "renderSeekerTab('overview')");
  }
}

async function renderSeekerSavedTab(panel) {
  try {
    const res = await fetch(`${API_BASE_URL}/seeker/favorites`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load saved properties.', "renderSeekerTab('saved')");
      return;
    }

    const savedRows = Array.isArray(data.favorites) ? data.favorites : [];
    seekerFavoritesDetailed = savedRows;
    favorites = savedRows.map((f) => String(f.property_id));
    updateBadges();

    if (!savedRows.length) {
      panel.innerHTML = `
        <div class="seeker-panel-card">
          <div class="empty" style="padding:48px 16px;">
            <div style="font-size:44px; margin-bottom:10px;">🤍</div>
            <h3>No saved stays yet</h3>
            <p class="muted" style="margin-top:6px;">Properties you save while browsing will sync here across all your devices.</p>
            <button class="cta-pill-btn" style="margin-top:16px;" onclick="showPage('explore')">Browse Properties →</button>
          </div>
        </div>`;
      return;
    }

    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head" style="margin-bottom:16px;">
          <div>
            <h3>Saved Properties (${savedRows.length})</h3>
            <p class="muted" style="font-size:13px;">Synced from your account wishlist.</p>
          </div>
          <button class="back-btn" style="padding:6px 12px; font-size:12px;" onclick="showPage('explore')">+ Browse More</button>
        </div>

        <div class="cards-grid">
          ${savedRows.map((item) => {
            const p = item.property ? normalizeProperty(item.property) : null;
            const pidAttr = escapeAttr(item.property_id);
            const propName = p ? p.name : 'Listing no longer available';
            const propLoc = p ? p.location : 'Location unavailable';
            const propPrice = p ? `₹${p.price.toLocaleString()}/mo` : '—';
            const imgSrc = p ? p.img : FALLBACK_PROPERTY_IMAGE;

            return `
              <article class="property-card-modern">
                <div class="p-card-media">
                  <img src="${escapeAttr(imgSrc)}" alt="${escapeAttr(propName)}" loading="lazy" onerror="this.onerror=null;this.src=FALLBACK_PROPERTY_IMAGE;">
                  <div class="p-media-badges">
                    ${item.is_unavailable
                      ? '<span class="status-pill unavailable">Unavailable / Archived</span>'
                      : `<span class="badge-type">${escapeHtml(p?.type || 'Stay')}</span>`}
                  </div>
                </div>
                <div class="p-card-body">
                  <div class="p-card-location">📍 ${escapeHtml(propLoc)}</div>
                  <h3 class="p-card-title">${escapeHtml(propName)}</h3>
                  <div class="p-card-footer">
                    <div class="p-price-block"><strong>${propPrice}</strong></div>
                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                      ${!item.is_unavailable && p ? `<button class="p-detail-btn" onclick="details('${pidAttr}')">View</button>` : ''}
                      <button class="back-btn" style="padding:6px 10px; font-size:12px; color:var(--rose);" onclick="confirmRemoveFavorite('${pidAttr}', '${escapeAttr(propName)}')">Remove</button>
                    </div>
                  </div>
                </div>
              </article>`;
          }).join('')}
        </div>
      </div>`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load saved stays.', "renderSeekerTab('saved')");
  }
}

async function confirmRemoveFavorite(propertyId, propName) {
  if (!window.confirm(`Remove "${propName}" from your saved stays?`)) return;
  try {
    const res = await fetch(`${API_BASE_URL}/seeker/favorites/${encodeURIComponent(propertyId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showToast(data.error || 'Failed to remove saved stay.', '❌');
      return;
    }
    await syncSeekerFavorites();
    showToast('Removed from saved stays.', '💔');
    renderSeekerTab('saved');
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function renderSeekerEnquiriesTab(panel) {
  try {
    const res = await fetch(`${API_BASE_URL}/seeker/enquiries`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load enquiries.', "renderSeekerTab('enquiries')");
      return;
    }

    const enquiries = Array.isArray(data.enquiries) ? data.enquiries : [];
    seekerEnquiriesCache = enquiries;
    if (!enquiries.length) {
      panel.innerHTML = `
        <div class="seeker-panel-card">
          <div class="empty" style="padding:48px 16px;">
            <div style="font-size:44px; margin-bottom:10px;">📩</div>
            <h3>No enquiries submitted yet</h3>
            <p class="muted" style="margin-top:6px;">Schedule a visit or message an owner from any listing to track responses here.</p>
            <button class="cta-pill-btn" style="margin-top:16px;" onclick="showPage('explore')">Find a Stay →</button>
          </div>
        </div>`;
      return;
    }

    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head" style="margin-bottom:16px;">
          <div>
            <h3>My Enquiries (${enquiries.length})</h3>
            <p class="muted" style="font-size:13px;">Track your visit bookings, owner messages, and replies.</p>
          </div>
        </div>
        <div class="seeker-enquiry-list">
          ${enquiries.map((enq) => {
            const badge = getEnquiryStatusBadge(enq.status, Boolean(enq.owner_reply));
            const propTitle = enq.properties?.name || 'General Platform Enquiry';
            const propSub = enq.properties?.location ? `📍 ${enq.properties.location}` : 'General support';
            const typeText = enq.enquiry_type === 'visit' ? 'Scheduled Visit' : enq.enquiry_type === 'owner_contact' ? 'Owner Message' : 'General Enquiry';

            return `
              <div class="seeker-enquiry-card">
                <div class="seeker-enquiry-head">
                  <div>
                    <strong>${escapeHtml(propTitle)}</strong>
                    <div class="muted" style="font-size:12.5px; margin-top:2px;">${escapeHtml(typeText)} · ${escapeHtml(propSub)} · ${formatSeekerDate(enq.created_at)}</div>
                    ${enq.visit_date ? `<div class="muted" style="font-size:12.5px; margin-top:2px;">📅 Visit Date: <strong>${escapeHtml(enq.visit_date)}</strong>${enq.visit_time ? ` · 🕒 <strong>${escapeHtml(enq.visit_time)}</strong>` : ''}</div>` : ''}
                  </div>
                  <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span class="status-pill ${badge.cls}">${escapeHtml(badge.label)}</span>
                    <button type="button" class="p-detail-btn" style="padding:5px 10px; font-size:12px;" onclick="openEnquiryDetailModal('${escapeAttr(enq.id)}', 'seeker')">View Details</button>
                  </div>
                </div>
                <p style="margin-top:10px; font-size:14px;">"${escapeHtml(enq.message)}"</p>
                ${enq.owner_reply ? `
                  <div class="owner-reply-box">
                    <strong>Owner Reply</strong> ${enq.replied_at ? `<span class="muted" style="font-size:12px;">(${formatSeekerDate(enq.replied_at)})</span>` : ''}
                    <p style="margin-top:4px;">${escapeHtml(enq.owner_reply)}</p>
                  </div>
                ` : ''}
              </div>`;
          }).join('')}
        </div>
      </div>`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load enquiries.', "renderSeekerTab('enquiries')");
  }
}

async function renderSeekerMovefitTab(panel) {
  try {
    const res = await fetch(`${API_BASE_URL}/seeker/movefit`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load MoveFit preferences.', "renderSeekerTab('movefit')");
      return;
    }

    const pf = data.profile || {};
    const matches = Array.isArray(data.matches) ? data.matches : [];
    const selectedAmenities = Array.isArray(pf.preferred_amenities) ? pf.preferred_amenities : [];
    const amenityOptions = ['Wi-Fi', 'AC', 'Food', 'Power backup', 'Gym', 'Parking', 'Laundry'];

    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="section-tag">MoveFit Suitability</div>
        <h3 style="margin-top:4px;">Your Accommodation Preferences</h3>
        <div class="movefit-disclaimer" style="margin-top:10px;">
          ℹ️ <strong>${escapeHtml(data.disclaimer || 'MoveFit measures budget and preference suitability only. It is not a property verification or safety guarantee.')}</strong>
          <div class="muted" style="font-size:12px; margin-top:4px;">Weights: Rent affordability (30%) · Commute distance (25%) · Required amenities (20%) · Deposit affordability (15%) · Listing completeness (10%). Missing property fields never auto-pass.</div>
        </div>

        <form onsubmit="saveMovefitPreferences(event)" style="display:grid; gap:14px; margin-top:18px;">
          <div class="form-grid-2">
            <div class="filter-control">
              <label for="mfAllowance">Monthly Allowance (₹) *</label>
              <input id="mfAllowance" type="number" min="1000" required value="${escapeAttr(pf.monthly_allowance || 25000)}">
            </div>
            <div class="filter-control">
              <label for="mfMaxRent">Max Rent Budget (₹) *</label>
              <input id="mfMaxRent" type="number" min="1000" required value="${escapeAttr(pf.max_rent_budget || 10000)}">
            </div>
          </div>

          <div class="form-grid-2">
            <div class="filter-control">
              <label for="mfCity">Preferred City</label>
              <input id="mfCity" placeholder="e.g. Ghaziabad, Noida, Delhi" value="${escapeAttr(pf.preferred_city || '')}">
            </div>
            <div class="filter-control">
              <label for="mfType">Preferred Property Type</label>
              <select id="mfType">
                ${['All', 'PG', 'Flat', 'Hostel', 'Room'].map((t) => `<option value="${t}" ${pf.preferred_type === t ? 'selected' : ''}>${t}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="form-grid-2">
            <div class="filter-control">
              <label for="mfGender">Gender Suitability</label>
              <select id="mfGender">
                ${['All', 'Boys', 'Girls', 'Co-ed'].map((g) => `<option value="${g}" ${pf.preferred_gender === g ? 'selected' : ''}>${g}</option>`).join('')}
              </select>
            </div>
            <div class="filter-control" style="justify-content:center;">
              <label style="display:flex; align-items:center; gap:8px; cursor:pointer; text-transform:none; font-size:14px;">
                <input type="checkbox" id="mfMeals" ${pf.meals_required ? 'checked' : ''} style="width:auto;">
                Meals / Mess Required
              </label>
            </div>
          </div>

          <div class="filter-control">
            <label>Required Amenities</label>
            <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:4px;">
              ${amenityOptions.map((am) => `
                <label style="display:inline-flex; align-items:center; gap:6px; padding:6px 12px; border:1px solid var(--border-subtle); border-radius:999px; font-size:12.5px; cursor:pointer; text-transform:none;">
                  <input type="checkbox" name="mfAmenities" value="${escapeAttr(am)}" ${selectedAmenities.includes(am) ? 'checked' : ''} style="width:auto;">
                  ${escapeHtml(am)}
                </label>
              `).join('')}
            </div>
          </div>

          <button type="submit" class="action-btn-primary" id="mfSaveBtn">Save MoveFit Preferences</button>
        </form>
      </div>

      <div class="seeker-panel-card">
        <h3 style="margin-bottom:14px;">MoveFit Scored Listings</h3>
        ${!data.profile ? `
          <div class="empty" style="padding:32px 16px;">
            <p class="muted">Save your MoveFit preferences above to score approved properties against your budget and requirements.</p>
          </div>
        ` : matches.length === 0 ? `
          <div class="empty" style="padding:32px 16px;">
            <div style="font-size:36px; margin-bottom:8px;">🏠</div>
            <h4>No matching approved listings right now</h4>
            <p class="muted" style="margin-top:4px;">No approved, available listings currently match your selected MoveFit filters.</p>
          </div>
        ` : `
          <div class="movefit-match-list">
            ${matches.map(({ property, movefit }) => `
              <div class="movefit-match-card">
                <div class="movefit-match-head">
                  <div>
                    <strong>${escapeHtml(property.name)}</strong>
                    <div class="muted" style="font-size:13px;">📍 ${escapeHtml(property.location)} · ₹${property.price.toLocaleString()}/mo</div>
                  </div>
                  <div style="display:flex; align-items:center; gap:10px;">
                    <span class="seeker-role-pill" style="margin-top:0; font-size:13px;">Score: ${movefit.totalScore} / 100</span>
                    <button class="p-detail-btn" onclick="details('${escapeAttr(property.id)}')">View</button>
                  </div>
                </div>
                <div class="movefit-breakdown-grid">
                  ${Object.values(movefit.breakdown).map((f) => `
                    <div class="movefit-factor-item">
                      <strong>${escapeHtml(f.label)} (${f.weight}%): ${f.score}/${f.weight}</strong>
                      <div class="muted" style="margin-top:2px;">${escapeHtml(f.note)}</div>
                    </div>
                  `).join('')}
                </div>
                ${movefit.hasInsufficientData ? `
                  <div class="movefit-warning-box">
                    ⚠️ Insufficient Data: ${movefit.insufficientDataWarnings.map(escapeHtml).join(' ')}
                  </div>
                ` : ''}
              </div>
            `).join('')}
          </div>
        `}
      </div>`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load MoveFit.', "renderSeekerTab('movefit')");
  }
}

async function saveMovefitPreferences(e) {
  e.preventDefault();
  const btn = document.getElementById('mfSaveBtn');
  if (btn) btn.disabled = true;

  const monthly_allowance = Number(document.getElementById('mfAllowance')?.value);
  const max_rent_budget = Number(document.getElementById('mfMaxRent')?.value);
  const preferred_city = document.getElementById('mfCity')?.value.trim() || null;
  const preferred_type = document.getElementById('mfType')?.value || 'All';
  const preferred_gender = document.getElementById('mfGender')?.value || 'All';
  const meals_required = Boolean(document.getElementById('mfMeals')?.checked);
  const preferred_amenities = Array.from(document.querySelectorAll('input[name="mfAmenities"]:checked')).map((el) => el.value);

  try {
    const res = await fetch(`${API_BASE_URL}/seeker/movefit`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        monthly_allowance,
        max_rent_budget,
        preferred_city,
        preferred_type,
        preferred_gender,
        preferred_amenities,
        meals_required,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Failed to save MoveFit preferences.', '❌');
      return;
    }
    showToast('MoveFit preferences saved!', '🎯');
    renderSeekerTab('movefit');
  } catch {
    showToast('Could not connect to server.', '⚠️');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function renderSeekerActivityTab(panel) {
  try {
    const res = await fetch(`${API_BASE_URL}/seeker/overview`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load activity.', "renderSeekerTab('activity')");
      return;
    }

    const activity = Array.isArray(data.activity) ? data.activity : [];
    panel.innerHTML = `
      <div class="seeker-panel-card">
        <h3>Activity & Account Updates</h3>
        <p class="muted" style="font-size:13px; margin-top:4px;">${escapeHtml(data.activityNote || 'Derived from your saved stays, enquiries, and owner replies.')}</p>
        ${activity.length ? `
          <div class="seeker-activity-list" style="margin-top:16px;">
            ${activity.map((item) => `
              <div class="seeker-activity-item">
                <div class="seeker-enquiry-head">
                  <strong>${escapeHtml(item.title)}</strong>
                  <span class="muted" style="font-size:12px;">${formatSeekerDate(item.timestamp)}</span>
                </div>
                <div class="muted" style="font-size:13px; margin-top:4px;">${escapeHtml(item.detail || '')}</div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="empty" style="padding:48px 16px;">
            <div style="font-size:40px; margin-bottom:8px;">🔔</div>
            <h4>No activity recorded yet</h4>
            <p class="muted" style="margin-top:4px;">Your saved stays, enquiries, and owner replies will appear in this timeline.</p>
          </div>
        `}
      </div>`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load activity.', "renderSeekerTab('activity')");
  }
}

function renderSeekerProfileTab(panel) {
  const user = currentUser || {};
  panel.innerHTML = `
    <div class="seeker-panel-card">
      <div class="section-tag">Account Settings</div>
      <h3 style="margin-top:4px;">Profile & Account Information</h3>
      <p class="muted" style="font-size:13px; margin-top:4px;">Update your contact details. Changing your email triggers Supabase email verification.</p>
      ${renderProfileNoticeHtml()}

      <form onsubmit="saveSeekerProfile(event)" style="display:grid; gap:14px; margin-top:18px;">
        <div class="form-grid-2">
          <div class="filter-control">
            <label for="profFullName">Full Name *</label>
            <input id="profFullName" required value="${escapeAttr(user.full_name || '')}">
          </div>
          <div class="filter-control">
            <label for="profPhone">Phone Number</label>
            <input id="profPhone" type="tel" placeholder="+91 98765 43210" value="${escapeAttr(user.phone || '')}">
          </div>
        </div>

        <div class="filter-control">
          <label for="profEmail">Email Address *</label>
          <input id="profEmail" type="email" required value="${escapeAttr(user.email || '')}">
        </div>

        <div class="form-grid-2">
          <div class="filter-control">
            <label>Account Role (Read-only)</label>
            <input value="${escapeAttr(formatRoleLabel(user.role))}" disabled>
          </div>
          <div class="filter-control">
            <label>Account ID (Read-only)</label>
            <input value="${escapeAttr(user.id || '')}" disabled>
          </div>
        </div>

        <button type="submit" class="action-btn-primary" id="profSaveBtn">Save Profile Changes</button>
      </form>
    </div>
    <div id="seekerTrustedDevicesBox" style="margin-top:18px;"></div>`;
  loadTrustedDevices('seekerTrustedDevicesBox');
}

async function saveSeekerProfile(e) {
  e.preventDefault();
  const btn = document.getElementById('profSaveBtn');
  if (btn) btn.disabled = true;

  const full_name = document.getElementById('profFullName')?.value.trim() || '';
  const phone = document.getElementById('profPhone')?.value.trim() || null;
  const email = document.getElementById('profEmail')?.value.trim() || '';

  profileNoticeError = '';
  try {
    const res = await fetch(`${API_BASE_URL}/auth/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ full_name, phone, email }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      profileNoticeError = data.error || 'Unable to update profile.';
      showToast(profileNoticeError, '❌');
      seekerDashboardPage('profile');
      return;
    }
    if (data.user) {
      currentUser = data.user;
    }
    pendingProfileEmail = (data.emailVerificationPending || data.email_change_pending) ? (data.pendingEmail || email) : '';
    showToast(data.message || 'Profile updated successfully.', '✅');
    seekerDashboardPage('profile');
  } catch {
    profileNoticeError = 'Could not connect to server to update profile.';
    showToast(profileNoticeError, '⚠️');
    seekerDashboardPage('profile');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function getEnquiryStatusBadge(status, hasReply) {
  const s = String(status || '').toLowerCase();
  if (s === 'accepted') return { cls: 'accepted', label: 'Visit Accepted' };
  if (s === 'rejected') return { cls: 'rejected', label: 'Visit Declined' };
  if (s === 'resolved') return { cls: 'replied', label: 'Resolved' };
  if (s === 'replied' || hasReply) return { cls: 'replied', label: 'Replied' };
  return { cls: 'pending', label: 'Pending' };
}

function openEnquiryDetailModal(enqId, viewerRole) {
  const list = viewerRole === 'owner' ? ownerEnquiriesCache : seekerEnquiriesCache;
  const enq = list.find(x => String(x.id) === String(enqId));
  if (!enq) return;

  const badge = getEnquiryStatusBadge(enq.status, Boolean(enq.owner_reply));
  const propTitle = enq.properties?.name || 'General Platform Enquiry';
  const propLoc = enq.properties?.location ? `📍 ${enq.properties.location}` : '';
  const typeText = enq.enquiry_type === 'visit' ? 'Property Visit Request' : enq.enquiry_type === 'owner_contact' ? 'Direct Owner Enquiry' : 'General Enquiry';

  const html = `
    <button class="modal-close-btn" onclick="closeModal()">✕</button>
    <div style="margin-bottom:14px;">
      <div class="section-tag">${escapeHtml(typeText)}</div>
      <h3 style="margin-top:4px;">${escapeHtml(propTitle)}</h3>
      ${propLoc ? `<p class="muted" style="font-size:13px;">${escapeHtml(propLoc)}</p>` : ''}
    </div>
    <div style="display:grid; gap:10px; font-size:13.5px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <span class="muted">Submitted: <strong>${formatSeekerDate(enq.created_at)}</strong></span>
        <span class="status-pill ${badge.cls}">${escapeHtml(badge.label)}</span>
      </div>
      ${enq.visit_date ? `
        <div class="profile-notice-banner pending" style="margin-top:0;">
          📅 Scheduled Date: <strong>${escapeHtml(enq.visit_date)}</strong>${enq.visit_time ? ` &nbsp;|&nbsp; 🕒 Time Slot: <strong>${escapeHtml(enq.visit_time)}</strong>` : ''}
        </div>
      ` : ''}
      <div style="background:var(--bg-soft); padding:12px; border-radius:10px; border:1px solid var(--border);">
        <strong style="font-size:12px; text-transform:uppercase; color:var(--text-muted);">Message</strong>
        <p style="margin-top:6px;">${escapeHtml(enq.message)}</p>
      </div>
      ${enq.owner_reply ? `
        <div class="owner-reply-box">
          <strong>Owner Response</strong> ${enq.replied_at ? `<span class="muted" style="font-size:12px;">(${formatSeekerDate(enq.replied_at)})</span>` : ''}
          <p style="margin-top:6px;">${escapeHtml(enq.owner_reply)}</p>
        </div>
      ` : `<p class="muted" style="font-size:12.5px;">Awaiting response from the property owner.</p>`}
    </div>
  `;
  openModal(html);
}

function renderProfileNoticeHtml() {
  const parts = [];
  if (pendingProfileEmail) {
    parts.push(`
      <div class="profile-notice-banner pending">
        📩 Verification email sent to <strong>${escapeHtml(pendingProfileEmail)}</strong>. Your active account email will update after you click the confirmation link.
      </div>
    `);
  }
  if (profileNoticeError) {
    parts.push(`
      <div class="profile-notice-banner error">
        ⚠️ ${escapeHtml(profileNoticeError)}
      </div>
    `);
  }
  return parts.join('');
}

async function renderSupportTab(panel, roleLabel) {
  try {
    const res = await fetch(`${API_BASE_URL}/support/mine`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = `<div class="seeker-panel-card"><p class="muted">${escapeHtml(data.error || 'Failed to load support tickets.')}</p></div>`;
      return;
    }

    const tickets = Array.isArray(data.tickets) ? data.tickets : [];
    supportTicketsCache = tickets;

    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="section-tag">Developer Support</div>
        <h3 style="margin-top:4px;">Contact B4U Move Developer Support</h3>
        <p class="muted" style="font-size:13px; margin-top:4px;">Report an issue, ask a question, or track replies from the B4U Move team.</p>

        <form onsubmit="submitSupportTicket(event, '${escapeAttr(roleLabel)}')" style="display:grid; gap:12px; margin-top:16px;">
          <div class="form-grid-2">
            <div class="filter-control">
              <label for="supportSubject">Subject *</label>
              <input id="supportSubject" required maxlength="160" placeholder="e.g. Need help with visit booking or account">
            </div>
            <div class="filter-control">
              <label for="supportPhone">Contact Phone (Optional)</label>
              <input id="supportPhone" type="tel" value="${escapeAttr(currentUser?.phone || '')}" placeholder="+91 98765 43210">
            </div>
          </div>
          <div class="filter-control">
            <label for="supportMessage">Message *</label>
            <textarea id="supportMessage" required rows="3" maxlength="4000" placeholder="Describe your issue or question in detail..." style="padding:10px; border:1px solid var(--border-strong); border-radius:8px; background:var(--bg-main); color:var(--text-main); font-family:inherit;"></textarea>
          </div>
          <button type="submit" class="action-btn-primary" id="supportSubmitBtn">Submit Support Ticket</button>
        </form>
      </div>

      <div class="seeker-panel-card" style="margin-top:18px;">
        <h3>My Support Tickets (${tickets.length})</h3>
        ${tickets.length ? `
          <div class="support-thread-list" style="margin-top:14px;">
            ${tickets.map((t) => `
              <div class="seeker-enquiry-card">
                <div class="seeker-enquiry-head">
                  <div>
                    <strong>${escapeHtml(t.subject)}</strong>
                    <div class="muted" style="font-size:12px; margin-top:2px;">Submitted ${formatSeekerDate(t.created_at)} · ${(t.replies || []).length} replies</div>
                  </div>
                  <div style="display:flex; align-items:center; gap:8px;">
                    <span class="status-pill ${t.status === 'resolved' || t.status === 'replied' ? 'replied' : 'pending'}">${escapeHtml(t.status || 'open')}</span>
                    <button type="button" class="p-detail-btn" style="padding:5px 10px; font-size:12px;" onclick="openSupportTicketModal('${escapeAttr(t.id)}', false)">Open Thread</button>
                  </div>
                </div>
                <p style="margin-top:8px; font-size:13.5px;">${escapeHtml(t.message)}</p>
              </div>
            `).join('')}
          </div>
        ` : `<p class="muted" style="margin-top:10px; font-size:13.5px;">You have not submitted any support tickets yet.</p>`}
      </div>
    `;
  } catch {
    panel.innerHTML = `<div class="seeker-panel-card"><p class="muted">Could not connect to server to load support tickets.</p></div>`;
  }
}

async function submitSupportTicket(e, roleLabel) {
  e.preventDefault();
  const btn = document.getElementById('supportSubmitBtn');
  if (btn) btn.disabled = true;

  const subject = document.getElementById('supportSubject')?.value.trim() || '';
  const sender_phone = document.getElementById('supportPhone')?.value.trim() || null;
  const message = document.getElementById('supportMessage')?.value.trim() || '';

  try {
    const res = await fetch(`${API_BASE_URL}/support`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ subject, sender_phone, message }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to submit support ticket.', '❌');
      return;
    }
    showToast('Support ticket submitted!', '✅');
    if (roleLabel === 'owner') {
      await renderOwnerTab('support');
    } else {
      await renderSeekerTab('support');
    }
  } catch {
    showToast('Could not connect to server.', '⚠️');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function openSupportTicketModal(ticketId, isAdmin) {
  try {
    const res = await fetch(`${API_BASE_URL}/support/${encodeURIComponent(ticketId)}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ticket) {
      showToast(data.error || 'Could not load ticket details.', '❌');
      return;
    }

    const t = data.ticket;
    const replies = Array.isArray(data.ticket?.replies)
      ? data.ticket.replies
      : (Array.isArray(data.replies) ? data.replies : []);

    const html = `
      <button class="modal-close-btn" onclick="closeModal()">✕</button>
      <div style="margin-bottom:14px;">
        <div class="section-tag">Support Ticket · ${escapeHtml(t.sender_role || '')}</div>
        <h3 style="margin-top:4px;">${escapeHtml(t.subject)}</h3>
        <p class="muted" style="font-size:12.5px; margin-top:2px;">
          From: <strong>${escapeHtml(t.sender_name)}</strong> (${escapeHtml(t.sender_email)})${t.sender_phone ? ` · 📞 ${escapeHtml(t.sender_phone)}` : ''} · Status: <strong>${escapeHtml(t.status)}</strong>
        </p>
      </div>

      <div style="background:var(--bg-soft); padding:12px; border-radius:10px; border:1px solid var(--border); margin-bottom:14px;">
        <strong style="font-size:11.5px; text-transform:uppercase; color:var(--text-muted);">Original Message (${formatSeekerDate(t.created_at)})</strong>
        <p style="margin-top:6px; font-size:14px;">${escapeHtml(t.message)}</p>
      </div>

      <div style="max-height:240px; overflow-y:auto; display:grid; gap:8px; margin-bottom:14px;">
        ${replies.length ? replies.map(r => `
          <div class="support-reply-item ${r.author_role === 'admin' ? 'admin' : ''}">
            <div style="display:flex; justify-content:space-between; font-size:12px;">
              <strong>${r.author_role === 'admin' ? '🛡️ Developer Support' : `👤 ${escapeHtml(r.author_name || 'User')}`}</strong>
              <span class="muted">${formatSeekerDate(r.created_at)}</span>
            </div>
            <p style="margin-top:4px; font-size:13.5px;">${escapeHtml(r.message || r.reply_text || '')}</p>
          </div>
        `).join('') : `<p class="muted" style="font-size:12.5px;">No replies yet.</p>`}
      </div>

      <form onsubmit="postSupportReply(event, '${escapeAttr(t.id)}', ${isAdmin ? 'true' : 'false'})" style="display:grid; gap:10px;">
        <textarea id="supportReplyInput" required rows="2" placeholder="Write a reply..." style="width:100%; padding:10px; border:1px solid var(--border-strong); border-radius:8px; background:var(--bg-main); color:var(--text-main); font-family:inherit;"></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="submit" class="action-btn-primary" style="flex:1;">Send Reply</button>
          ${isAdmin && t.status !== 'resolved' ? `
            <button type="button" class="p-detail-btn" onclick="updateAdminTicketStatus('${escapeAttr(t.id)}', 'resolved')">Mark Resolved</button>
          ` : ''}
          ${isAdmin && t.status === 'resolved' ? `
            <button type="button" class="p-detail-btn" onclick="updateAdminTicketStatus('${escapeAttr(t.id)}', 'open')">Reopen Ticket</button>
          ` : ''}
        </div>
      </form>
    `;
    openModal(html);
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function postSupportReply(e, ticketId, isAdmin) {
  e.preventDefault();
  const reply_text = document.getElementById('supportReplyInput')?.value.trim() || '';
  if (!reply_text) return;

  try {
    const res = await fetch(`${API_BASE_URL}/support/${encodeURIComponent(ticketId)}/replies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ message: reply_text }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Failed to send reply.', '❌');
      return;
    }
    showToast('Reply sent!', '✅');
    await openSupportTicketModal(ticketId, isAdmin);
    if (isAdmin) {
      const adminPanel = document.getElementById('adminMainPanel');
      if (adminPanel && adminActiveTab === 'support') renderAdminSupportTab(adminPanel);
    } else if (isOwnerUser()) {
      const ownerPanel = document.getElementById('ownerMainPanel');
      if (ownerPanel && ownerActiveTab === 'support') renderSupportTab(ownerPanel, 'owner');
    } else {
      const seekerPanel = document.getElementById('seekerMainPanel');
      if (seekerPanel && seekerActiveTab === 'support') renderSupportTab(seekerPanel, 'student');
    }
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

function formatSeekerDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return String(iso);
  }
}

function seekerErrorCard(msg, retryCall) {
  return `
    <div class="seeker-panel-card">
      <div class="empty" style="padding:40px 16px;">
        <div style="font-size:38px; margin-bottom:10px;">⚠️</div>
        <h4>Something went wrong</h4>
        <p class="muted" style="margin-top:6px;">${escapeHtml(msg)}</p>
        <button class="cta-pill-btn" style="margin-top:16px;" onclick="${retryCall}">Retry</button>
      </div>
    </div>`;
}

// --- Property Owner Dashboard (Phase 3 — 'owner' role displayed as Property Owner) ---
async function ownerDashboardPage(initialTab = ownerActiveTab || 'overview') {
  ownerActiveTab = initialTab;
  const appEl = document.getElementById("app");
  if (appEl) {
    appEl.innerHTML = `<section class="section" style="text-align:center; padding:60px 20px;"><p style="color:var(--text-muted); font-weight:600;">Verifying Property Owner access...</p></section>`;
  }

  const check = await verifyServerRole(['owner']);
  if (!check) {
    requireAuthForAction({
      type: 'page',
      page: 'ownerDashboard',
      message: 'Please log in as a Property Owner to access your Owner Dashboard.',
    });
    return;
  }
  if (!check.authorized) {
    showToast("Property Owner Dashboard is available only for Property Owner accounts.", "🔒");
    showPage(isAdminUser() ? 'dashboard' : 'home');
    return;
  }

  const userName = check.user.full_name || 'Property Owner';
  appEl.innerHTML = `
  <section class="section">
    <div class="seeker-dashboard-shell">
      <aside class="seeker-sidebar" aria-label="Property Owner Navigation">
        <div class="seeker-sidebar-user">
          <div style="font-weight:800; font-size:16px; color:var(--text-main);">${escapeHtml(userName)}</div>
          <div class="muted" style="font-size:12.5px; word-break:break-word;">${escapeHtml(check.user.email || '')}</div>
          <span class="seeker-role-pill">🏢 Property Owner</span>
        </div>

        <button class="seeker-nav-btn ${ownerActiveTab === 'overview' ? 'active' : ''}" data-owner-tab="overview" onclick="renderOwnerTab('overview')">${b4uIcon('chart')} Overview</button>
        <button class="seeker-nav-btn ${ownerActiveTab === 'properties' ? 'active' : ''}" data-owner-tab="properties" onclick="renderOwnerTab('properties')">${b4uIcon('home')} My Properties</button>
        <button class="seeker-nav-btn ${ownerActiveTab === 'add' ? 'active' : ''}" data-owner-tab="add" onclick="renderOwnerTab('add')">${b4uIcon('plus')} Add Property</button>
        <button class="seeker-nav-btn ${ownerActiveTab === 'enquiries' ? 'active' : ''}" data-owner-tab="enquiries" onclick="renderOwnerTab('enquiries')">${b4uIcon('message')} Enquiries</button>
        <button class="seeker-nav-btn ${ownerActiveTab === 'activity' ? 'active' : ''}" data-owner-tab="activity" onclick="renderOwnerTab('activity')">${b4uIcon('bell')} Activity</button>
        <button class="seeker-nav-btn ${ownerActiveTab === 'support' ? 'active' : ''}" data-owner-tab="support" onclick="renderOwnerTab('support')">${b4uIcon('support')} Support</button>
        <button class="seeker-nav-btn ${ownerActiveTab === 'profile' ? 'active' : ''}" data-owner-tab="profile" onclick="renderOwnerTab('profile')">${b4uIcon('user')} Profile</button>
      </aside>

      <div class="seeker-main-panel" id="ownerMainPanel">
        <div class="seeker-panel-card" style="text-align:center; padding:48px 20px;">
          <p class="muted" style="font-weight:600;">Loading your Owner Dashboard...</p>
        </div>
      </div>
    </div>
  </section>`;

  renderOwnerTab(ownerActiveTab);
}

async function renderOwnerTab(tabName, editProp = null) {
  ownerActiveTab = tabName;
  if (tabName !== 'add') {
    ownerEditPropertyId = null;
    ownerSelectedFiles = [];
  }
  document.querySelectorAll('.seeker-nav-btn[data-owner-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.ownerTab === tabName);
  });

  const panel = document.getElementById('ownerMainPanel');
  if (!panel) return;

  if (tabName === 'add') {
    ownerEditPropertyId = editProp ? String(editProp.id) : null;
    ownerSelectedFiles = [];
    panel.innerHTML = `
      <div class="seeker-panel-card">
        <h3 style="margin-bottom:6px;">${editProp ? `Edit Listing: ${escapeHtml(editProp.name)}` : 'Add a New Property'}</h3>
        <p class="muted" style="font-size:13px; margin-bottom:14px;">${editProp ? 'Update your property details below.' : 'Submit a new property for admin approval.'}</p>
        ${renderPropertyFormHtml(editProp)}
      </div>`;
    return;
  }

  panel.innerHTML = `
    <div class="seeker-panel-card" style="text-align:center; padding:48px 20px;">
      <p class="muted" style="font-weight:600;">Loading ${escapeHtml(tabName)}...</p>
    </div>`;

  if (tabName === 'overview') {
    await renderOwnerOverviewTab(panel);
  } else if (tabName === 'properties') {
    await renderOwnerPropertiesTab(panel);
  } else if (tabName === 'enquiries') {
    await renderOwnerEnquiriesTab(panel);
  } else if (tabName === 'activity') {
    await renderOwnerActivityTab(panel);
  } else if (tabName === 'support') {
    await renderSupportTab(panel, 'owner');
  } else if (tabName === 'profile') {
    renderOwnerProfileTab(panel);
  }
}

async function renderOwnerOverviewTab(panel) {
  try {
    const res = await fetch(`${API_BASE_URL}/owner/overview`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load owner overview.', "renderOwnerTab('overview')");
      return;
    }

    const s = data.stats || {};
    const recentEnqs = Array.isArray(data.recentEnquiries) ? data.recentEnquiries : [];
    const activity = Array.isArray(data.activity) ? data.activity : [];

    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head">
          <div>
            <div class="section-tag">Property Owner Hub</div>
            <h2 style="margin-top:4px;">Welcome back, ${escapeHtml(currentUser?.full_name || 'Property Owner')}!</h2>
            <p class="muted" style="margin-top:4px;">Manage your properties, images, availability, and seeker enquiries.</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="cta-pill-btn" onclick="renderOwnerTab('add')">+ Add Property</button>
            <button class="back-btn" onclick="renderOwnerTab('properties')">Manage Listings</button>
          </div>
        </div>
      </div>

      <div class="seeker-stat-grid">
        <div class="metric-box"><div class="metric-icon-wrap">🏢</div><div class="metric-info"><strong>${s.totalProperties ?? 0}</strong><span>Total Properties</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">✅</div><div class="metric-info"><strong>${s.approvedCount ?? 0}</strong><span>Approved</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">⏳</div><div class="metric-info"><strong>${s.pendingCount ?? 0}</strong><span>Pending Approval</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">❌</div><div class="metric-info"><strong>${s.rejectedCount ?? 0}</strong><span>Rejected</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">🛡️</div><div class="metric-info"><strong>${s.verifiedCount ?? 0}</strong><span>Verified</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">🟢</div><div class="metric-info"><strong>${s.availableCount ?? 0}</strong><span>Available</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">⏸️</div><div class="metric-info"><strong>${s.unavailableCount ?? 0}</strong><span>Unavailable</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">📩</div><div class="metric-info"><strong>${s.totalEnquiries ?? 0}</strong><span>Enquiries (${s.pendingEnquiries ?? 0} pending · ${s.respondedEnquiries ?? 0} replied)</span></div></div>
      </div>

      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head" style="margin-bottom:12px;">
          <h3>Recent Enquiries</h3>
          <button class="back-btn" style="padding:6px 12px; font-size:12px;" onclick="renderOwnerTab('enquiries')">View All →</button>
        </div>
        ${recentEnqs.length ? `
          <div class="seeker-enquiry-list">
            ${recentEnqs.map((e) => `
              <div class="seeker-enquiry-card">
                <div class="seeker-enquiry-head">
                  <strong>${escapeHtml(e.sender_name)} · ${escapeHtml(e.properties?.name || 'Property')}</strong>
                  <span class="status-pill ${e.owner_reply || e.status === 'replied' || e.status === 'resolved' ? 'replied' : 'pending'}">${e.owner_reply ? 'Replied' : 'Pending'}</span>
                </div>
                <p class="muted" style="font-size:13px; margin-top:4px;">"${escapeHtml(e.message)}"</p>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="empty" style="padding:28px 16px;">
            <p class="muted">No enquiries received yet. Enquiries from Property Seekers will appear here.</p>
          </div>
        `}
      </div>

      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head" style="margin-bottom:12px;">
          <h3>Recent Property Activity</h3>
          <button class="back-btn" style="padding:6px 12px; font-size:12px;" onclick="renderOwnerTab('activity')">Full Timeline →</button>
        </div>
        ${activity.length ? `
          <div class="seeker-activity-list">
            ${activity.slice(0, 5).map((ev) => `
              <div class="seeker-activity-item">
                <div class="seeker-enquiry-head">
                  <strong>${escapeHtml(ev.title)}</strong>
                  <span class="muted" style="font-size:12px;">${formatSeekerDate(ev.timestamp)}</span>
                </div>
                <div class="muted" style="font-size:13px; margin-top:4px;">${escapeHtml(ev.detail || '')}</div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="empty" style="padding:28px 16px;">
            <p class="muted">No property activity yet. Submit your first property listing to get started.</p>
          </div>
        `}
      </div>`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load overview.', "renderOwnerTab('overview')");
  }
}

async function renderOwnerPropertiesTab(panel) {
  try {
    const res = await fetch(`${API_BASE_URL}/properties/mine`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load your properties.', "renderOwnerTab('properties')");
      return;
    }

    ownerPropertiesCache = (data.properties || []).map((p) => ({
      ...normalizeProperty(p),
      rejection_reason: p.rejection_reason || null,
      latest_moderation: p.latest_moderation || null,
      completeness: p.completeness || null,
    }));

    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head" style="margin-bottom:14px;">
          <div>
            <h3>My Properties (${ownerPropertiesCache.length})</h3>
            <p class="muted" style="font-size:13px;">Manage availability, details, images, and moderation status.</p>
          </div>
          <button class="cta-pill-btn" onclick="renderOwnerTab('add')">+ Add Property</button>
        </div>

        <div class="form-grid-2" style="margin-bottom:16px;">
          <div class="filter-control">
            <label for="ownerPropSearch">Search</label>
            <input id="ownerPropSearch" placeholder="Search by name, city, or locality..." oninput="filterOwnerPropertiesList()">
          </div>
          <div class="form-grid-2">
            <div class="filter-control">
              <label for="ownerApprovalFilter">Approval</label>
              <select id="ownerApprovalFilter" onchange="filterOwnerPropertiesList()">
                <option value="all">All Statuses</option>
                <option value="approved">Approved</option>
                <option value="pending">Pending</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div class="filter-control">
              <label for="ownerAvailFilter">Availability</label>
              <select id="ownerAvailFilter" onchange="filterOwnerPropertiesList()">
                <option value="all">All</option>
                <option value="available">Available</option>
                <option value="unavailable">Unavailable</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>
        </div>

        <div id="ownerPropertiesList" class="owner-prop-list"></div>
      </div>`;

    filterOwnerPropertiesList();
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load properties.', "renderOwnerTab('properties')");
  }
}

function filterOwnerPropertiesList() {
  const listEl = document.getElementById('ownerPropertiesList');
  if (!listEl) return;

  const q = (document.getElementById('ownerPropSearch')?.value || '').trim().toLowerCase();
  const appFilter = document.getElementById('ownerApprovalFilter')?.value || 'all';
  const availFilter = document.getElementById('ownerAvailFilter')?.value || 'all';

  const filtered = ownerPropertiesCache.filter((p) => {
    const matchQ = !q || p.name.toLowerCase().includes(q) || p.location.toLowerCase().includes(q) || p.city.toLowerCase().includes(q);
    const matchApp = appFilter === 'all' || p.approval_status === appFilter;
    const matchAvail =
      availFilter === 'all' ||
      (availFilter === 'archived' && p.is_archived) ||
      (availFilter === 'available' && !p.is_archived && p.is_available) ||
      (availFilter === 'unavailable' && !p.is_archived && !p.is_available);
    return matchQ && matchApp && matchAvail;
  });

  if (!ownerPropertiesCache.length) {
    listEl.innerHTML = `
      <div class="empty" style="padding:40px 16px;">
        <div style="font-size:40px; margin-bottom:8px;">🏠</div>
        <h4>No properties listed yet</h4>
        <p class="muted" style="margin-top:4px;">Create your first property listing to submit it for review.</p>
        <button class="cta-pill-btn" style="margin-top:14px;" onclick="renderOwnerTab('add')">+ Add Property</button>
      </div>`;
    return;
  }

  if (!filtered.length) {
    listEl.innerHTML = `
      <div class="empty" style="padding:36px 16px;">
        <h4>No listings match your filters</h4>
        <p class="muted" style="margin-top:4px;">Try clearing your search or status filter.</p>
      </div>`;
    return;
  }

  listEl.innerHTML = filtered.map((p) => {
    const pidAttr = escapeAttr(p.id);
    const appClass = p.approval_status === 'approved' ? 'approved' : p.approval_status === 'rejected' ? 'rejected' : 'pending';
    const comp = p.completeness || { percentage: 0, completedFields: [], missingFields: [], suggestions: [] };

    return `
      <div class="owner-prop-card">
        <img class="owner-prop-thumb" src="${escapeAttr(p.img || FALLBACK_PROPERTY_IMAGE)}" alt="${escapeAttr(p.name)}" onerror="this.onerror=null;this.src=FALLBACK_PROPERTY_IMAGE;">
        <div style="min-width:0;">
          <div class="seeker-enquiry-head">
            <div>
              <strong style="font-size:16px;">${escapeHtml(p.name)}</strong>
              <div class="muted" style="font-size:13px; margin-top:2px;">📍 ${escapeHtml(p.location)}, ${escapeHtml(p.city)} · <strong>₹${p.price.toLocaleString()}/mo</strong></div>
              <div class="muted" style="font-size:12px; margin-top:2px;">Updated: ${formatSeekerDate(p.updated_at || p.created_at)}</div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <span class="status-pill ${appClass}">${escapeHtml(p.approval_status)}</span>
              ${p.is_verified ? '<span class="status-pill verified">✓ Verified</span>' : ''}
              ${p.is_archived
                ? '<span class="status-pill unavailable">Archived</span>'
                : `<span class="status-pill ${p.is_available ? 'replied' : 'pending'}">${p.is_available ? 'Available' : 'Unavailable'}</span>`}
            </div>
          </div>

          <div class="completeness-box">
            <div class="seeker-enquiry-head">
              <strong>Listing Completeness: ${comp.percentage}%</strong>
              <span class="muted">Completeness is not verification</span>
            </div>
            <div class="completeness-bar-track"><div class="completeness-bar-fill" style="width:${comp.percentage}%;"></div></div>
            ${comp.missingFields?.length ? `<div class="muted">Missing: ${comp.missingFields.map(escapeHtml).join(', ')}</div>` : '<div style="color:var(--emerald); font-weight:600;">All completeness criteria met.</div>'}
          </div>

          ${p.approval_status === 'rejected' ? `
            <div class="rejection-box">
              <strong>Rejection Feedback:</strong> ${escapeHtml(p.rejection_reason || 'No specific reason recorded.')}
              <div style="margin-top:4px; font-size:12px;">Edit your listing to fix the feedback above, then click <strong>Resubmit for Review</strong> to return it to the Admin moderation queue.</div>
            </div>
          ` : ''}

          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:12px;">
            ${p.approval_status === 'approved' && p.is_available && !p.is_archived ? `<button class="p-detail-btn" onclick="details('${pidAttr}')">View Public</button>` : ''}
            ${p.approval_status === 'rejected' && !p.is_archived ? `<button class="p-detail-btn" onclick="resubmitOwnerProperty('${pidAttr}')">🔄 Resubmit for Review</button>` : ''}
            <button class="back-btn" style="padding:6px 12px; font-size:12.5px;" onclick="editOwnerProperty('${pidAttr}')">✏️ Edit</button>
            <button class="back-btn" style="padding:6px 12px; font-size:12.5px;" onclick="openOwnerImageManager('${pidAttr}')">📸 Images (${(p.images || []).filter((x) => x !== FALLBACK_PROPERTY_IMAGE).length})</button>
            ${!p.is_archived ? `
              <button class="back-btn" style="padding:6px 12px; font-size:12.5px;" onclick="toggleOwnerAvailability('${pidAttr}', ${!p.is_available})">
                ${p.is_available ? '⏸️ Mark Unavailable' : '🟢 Mark Available'}
              </button>
            ` : ''}
            <button class="back-btn" style="padding:6px 12px; font-size:12.5px; color:var(--rose);" onclick="confirmOwnerArchive('${pidAttr}', ${!p.is_archived}, '${escapeAttr(p.name)}')">
              ${p.is_archived ? '♻️ Unarchive' : '🗄️ Archive'}
            </button>
          </div>
        </div>
      </div>`;
  }).join('');
}

function editOwnerProperty(propId) {
  const prop = ownerPropertiesCache.find((p) => String(p.id) === String(propId));
  if (!prop) return;
  renderOwnerTab('add', prop);
}

async function resubmitOwnerProperty(propId) {
  const note = window.prompt('Optional resubmission note for the Admin reviewer (leave blank if none):', '');
  if (note === null) return;
  try {
    const res = await fetch(`${API_BASE_URL}/properties/${encodeURIComponent(propId)}/resubmit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ note: note.trim() || null }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to resubmit property.', '❌');
      return;
    }
    showToast(data.message || 'Property resubmitted for Admin review!', '🔄');
    renderOwnerTab('properties');
  } catch {
    showToast('Could not connect to server to resubmit property.', '⚠️');
  }
}

async function toggleOwnerAvailability(propId, nextAvailable) {
  try {
    const res = await fetch(`${API_BASE_URL}/owner/properties/${encodeURIComponent(propId)}/availability`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ is_available: nextAvailable }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to update availability.', '❌');
      return;
    }
    showToast(data.message || 'Availability updated.', '✅');
    renderOwnerTab('properties');
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function confirmOwnerArchive(propId, targetArchived, propName) {
  const actionWord = targetArchived ? 'Archive' : 'Unarchive';
  if (!window.confirm(`${actionWord} "${propName}"? ${targetArchived ? 'Archived listings are hidden from public search and marked unavailable.' : ''}`)) {
    return;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/properties/${encodeURIComponent(propId)}/archive`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ is_archived: targetArchived }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to update archive status.', '❌');
      return;
    }
    showToast(data.message || 'Archive status updated.', '✅');
    renderOwnerTab('properties');
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function openOwnerImageManager(propId) {
  const res = await fetch(`${API_BASE_URL}/properties/mine`, {
    headers: { Authorization: `Bearer ${authToken}` },
  }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  const rawProp = (data.properties || []).find((p) => String(p.id) === String(propId));
  if (!rawProp) {
    showToast('Unable to load property images.', '❌');
    return;
  }

  const images = Array.isArray(rawProp.images) ? rawProp.images : [];
  const pidAttr = escapeAttr(propId);

  openModal(`
    <button class="modal-close-btn" onclick="closeModal()">✕</button>
    <h3>Manage Photos — ${escapeHtml(rawProp.name)}</h3>
    <p class="muted" style="font-size:13px; margin-top:4px;">JPEG, PNG, or WebP · Max 5 MB per file · Up to 10 images per upload.</p>

    <div style="margin-top:14px;">
      <input type="file" id="modalImageInput" accept="image/jpeg,image/png,image/webp" multiple>
      <div id="modalImageProgress" class="muted" style="font-size:12.5px; margin-top:6px;"></div>
      <button type="button" class="action-btn-primary" style="margin-top:10px;" onclick="uploadModalOwnerImages('${pidAttr}')">⬆️ Upload Selected Images</button>
    </div>

    <div class="owner-image-grid">
      ${images.length ? images.map((img) => {
        const imgSrc = img.url || img.signed_url || img.image_url || FALLBACK_PROPERTY_IMAGE;
        const imgIdAttr = escapeAttr(img.id);
        return `
          <div class="owner-image-tile">
            <img src="${escapeAttr(imgSrc)}" alt="Property Photo" onerror="this.onerror=null;this.src=FALLBACK_PROPERTY_IMAGE;">
            ${img.is_primary ? '<span class="status-pill approved" style="justify-content:center;">Primary Photo</span>' : `<button type="button" class="back-btn" style="padding:4px 8px; font-size:11.5px;" onclick="setOwnerPrimaryImage('${pidAttr}', '${imgIdAttr}')">Set Primary</button>`}
            <button type="button" class="back-btn" style="padding:4px 8px; font-size:11.5px; color:var(--rose);" onclick="deleteOwnerImage('${pidAttr}', '${imgIdAttr}')">Delete</button>
          </div>`;
      }).join('') : '<p class="muted" style="grid-column:1/-1; margin-top:10px;">No images uploaded yet.</p>'}
    </div>
  `);
}

async function uploadModalOwnerImages(propId) {
  const input = document.getElementById('modalImageInput');
  const progress = document.getElementById('modalImageProgress');
  const { files, error } = validateOwnerImageFiles(input?.files);
  if (error) {
    showToast(error, '⚠️');
    return;
  }
  if (!files.length) {
    showToast('Please select at least one image file.', '⚠️');
    return;
  }
  if (progress) progress.textContent = `Uploading ${files.length} image(s)...`;

  const fd = new FormData();
  files.forEach((f) => fd.append('images', f));
  try {
    const res = await fetch(`${API_BASE_URL}/properties/${encodeURIComponent(propId)}/images`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (progress) progress.textContent = data.error || 'Upload failed.';
      showToast(data.error || 'Image upload failed.', '❌');
      return;
    }
    showToast(data.message || 'Images uploaded!', '📸');
    await openOwnerImageManager(propId);
    if (ownerActiveTab === 'properties') renderOwnerTab('properties');
  } catch {
    if (progress) progress.textContent = 'Network error during upload.';
    showToast('Could not connect to server.', '⚠️');
  }
}

async function setOwnerPrimaryImage(propId, imageId) {
  try {
    const res = await fetch(`${API_BASE_URL}/properties/${encodeURIComponent(propId)}/images/${encodeURIComponent(imageId)}/primary`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Failed to set primary image.', '❌');
      return;
    }
    showToast('Primary image updated.', '✅');
    await openOwnerImageManager(propId);
    if (ownerActiveTab === 'properties') renderOwnerTab('properties');
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function deleteOwnerImage(propId, imageId) {
  if (!window.confirm('Delete this property image permanently?')) return;
  try {
    const res = await fetch(`${API_BASE_URL}/properties/${encodeURIComponent(propId)}/images/${encodeURIComponent(imageId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Failed to delete image.', '❌');
      return;
    }
    showToast('Image deleted.', '🗑️');
    await openOwnerImageManager(propId);
    if (ownerActiveTab === 'properties') renderOwnerTab('properties');
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function renderOwnerEnquiriesTab(panel, statusFilter = 'all') {
  try {
    const res = await fetch(`${API_BASE_URL}/owner/enquiries?status=${encodeURIComponent(statusFilter)}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load enquiries.', "renderOwnerTab('enquiries')");
      return;
    }

    const enquiries = Array.isArray(data.enquiries) ? data.enquiries : [];
    ownerEnquiriesCache = enquiries;
    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head" style="margin-bottom:14px;">
          <div>
            <h3>Received Enquiries (${enquiries.length})</h3>
            <p class="muted" style="font-size:13px;">Respond to Property Seekers interested in your listings.</p>
          </div>
          <select onchange="renderOwnerEnquiriesTab(document.getElementById('ownerMainPanel'), this.value)" style="padding:8px 12px; border-radius:8px; border:1px solid var(--border-subtle); background:var(--bg-main); color:var(--text-main);">
            <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>All Enquiries</option>
            <option value="pending" ${statusFilter === 'pending' ? 'selected' : ''}>Pending</option>
            <option value="responded" ${statusFilter === 'responded' ? 'selected' : ''}>Responded</option>
          </select>
        </div>

        ${enquiries.length ? `
          <div class="seeker-enquiry-list">
            ${enquiries.map((enq) => {
              const eidAttr = escapeAttr(enq.id);
              const badge = getEnquiryStatusBadge(enq.status, Boolean(enq.owner_reply));
              const isVisit = enq.enquiry_type === 'visit';
              return `
                <div class="seeker-enquiry-card">
                  <div class="seeker-enquiry-head">
                    <div>
                      <strong>${escapeHtml(enq.properties?.name || 'Property Listing')}</strong>
                      <div class="muted" style="font-size:12.5px; margin-top:2px;">
                        From: ${escapeHtml(enq.sender_name)} (${escapeHtml(enq.sender_email)})${enq.sender_phone ? ` · 📞 ${escapeHtml(enq.sender_phone)}` : ''} · ${escapeHtml(isVisit ? 'Visit Request' : enq.enquiry_type)} · ${formatSeekerDate(enq.created_at)}
                      </div>
                      ${enq.visit_date ? `<div class="muted" style="font-size:12.5px; margin-top:2px;">📅 Visit Date: <strong>${escapeHtml(enq.visit_date)}</strong>${enq.visit_time ? ` · 🕒 <strong>${escapeHtml(enq.visit_time)}</strong>` : ''}</div>` : ''}
                    </div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                      <span class="status-pill ${badge.cls}">${escapeHtml(badge.label)}</span>
                      <button type="button" class="p-detail-btn" style="padding:5px 10px; font-size:12px;" onclick="openEnquiryDetailModal('${eidAttr}', 'owner')">View Details</button>
                    </div>
                  </div>
                  <p style="margin-top:10px; font-size:14px;">"${escapeHtml(enq.message)}"</p>

                  ${enq.owner_reply ? `
                    <div class="owner-reply-box">
                      <strong>Your Reply</strong> ${enq.replied_at ? `<span class="muted" style="font-size:12px;">(${formatSeekerDate(enq.replied_at)})</span>` : ''}
                      <p style="margin-top:4px;">${escapeHtml(enq.owner_reply)}</p>
                    </div>
                  ` : ''}

                  ${isVisit ? `
                    <div style="display:grid; gap:8px; margin-top:12px;">
                      <textarea id="replyText-${eidAttr}" maxlength="2000" rows="2" placeholder="Optional note for the seeker (e.g. gate instructions or reschedule note)..." style="width:100%; padding:10px; border-radius:8px; border:1px solid var(--border-subtle); background:var(--bg-surface); color:var(--text-main); font-family:inherit;">${escapeHtml(enq.owner_reply || '')}</textarea>
                      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                        ${enq.status !== 'accepted' ? `<button type="button" class="p-detail-btn" style="padding:7px 14px;" onclick="respondOwnerVisit('${eidAttr}', 'accepted')">✅ Accept Visit</button>` : ''}
                        ${enq.status !== 'rejected' ? `<button type="button" class="back-btn" style="padding:7px 14px; color:var(--rose);" onclick="respondOwnerVisit('${eidAttr}', 'rejected')">✕ Reject Visit</button>` : ''}
                        ${enq.status === 'accepted' ? `<button type="button" class="back-btn" style="padding:7px 14px;" onclick="respondOwnerVisit('${eidAttr}', 'resolved')">✔ Mark Completed</button>` : ''}
                      </div>
                    </div>
                  ` : `
                    <form onsubmit="replyOwnerEnquiry(event, '${eidAttr}')" style="display:grid; gap:8px; margin-top:12px;">
                      <textarea id="replyText-${eidAttr}" required minlength="2" maxlength="2000" rows="2" placeholder="Write your reply to this seeker..." style="width:100%; padding:10px; border-radius:8px; border:1px solid var(--border-subtle); background:var(--bg-surface); color:var(--text-main); font-family:inherit;">${escapeHtml(enq.owner_reply || '')}</textarea>
                      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                        <select id="replyStatus-${eidAttr}" style="padding:7px 10px; border-radius:8px; border:1px solid var(--border-subtle); background:var(--bg-surface); color:var(--text-main);">
                          <option value="replied" ${enq.status !== 'resolved' ? 'selected' : ''}>Mark Replied</option>
                          <option value="resolved" ${enq.status === 'resolved' ? 'selected' : ''}>Mark Resolved</option>
                        </select>
                        <button type="submit" class="p-detail-btn" style="padding:7px 14px;">Send Reply</button>
                      </div>
                    </form>
                  `}
                </div>`;
            }).join('')}
          </div>
        ` : `
          <div class="empty" style="padding:40px 16px;">
            <div style="font-size:40px; margin-bottom:8px;">📩</div>
            <h4>No enquiries found</h4>
            <p class="muted" style="margin-top:4px;">Enquiries from Property Seekers for your listings will appear here.</p>
          </div>
        `}
      </div>`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load enquiries.', "renderOwnerTab('enquiries')");
  }
}

async function respondOwnerVisit(enquiryId, status) {
  const replyEl = document.getElementById(`replyText-${enquiryId}`);
  const owner_reply = replyEl?.value.trim() || '';
  try {
    const res = await fetch(`${API_BASE_URL}/owner/enquiries/${encodeURIComponent(enquiryId)}/reply`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ owner_reply: owner_reply || null, status }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Failed to update visit request.', '❌');
      return;
    }
    showToast(status === 'accepted' ? 'Visit accepted!' : status === 'rejected' ? 'Visit declined.' : 'Visit marked completed.', '✅');
    renderOwnerTab('enquiries');
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function replyOwnerEnquiry(e, enquiryId) {
  e.preventDefault();
  const replyEl = document.getElementById(`replyText-${enquiryId}`);
  const statusEl = document.getElementById(`replyStatus-${enquiryId}`);
  const owner_reply = replyEl?.value.trim() || '';
  const status = statusEl?.value || 'replied';

  try {
    const res = await fetch(`${API_BASE_URL}/owner/enquiries/${encodeURIComponent(enquiryId)}/reply`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ owner_reply, status }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Failed to send reply.', '❌');
      return;
    }
    showToast('Reply sent!', '✅');
    renderOwnerTab('enquiries');
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function renderOwnerActivityTab(panel) {
  try {
    const res = await fetch(`${API_BASE_URL}/owner/overview`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load activity.', "renderOwnerTab('activity')");
      return;
    }

    const activity = Array.isArray(data.activity) ? data.activity : [];
    panel.innerHTML = `
      <div class="seeker-panel-card">
        <h3>Owner Activity & Updates</h3>
        <p class="muted" style="font-size:13px; margin-top:4px;">${escapeHtml(data.activityNote || '')}</p>
        ${activity.length ? `
          <div class="seeker-activity-list" style="margin-top:16px;">
            ${activity.map((ev) => `
              <div class="seeker-activity-item">
                <div class="seeker-enquiry-head">
                  <strong>${escapeHtml(ev.title)}</strong>
                  <span class="muted" style="font-size:12px;">${formatSeekerDate(ev.timestamp)}</span>
                </div>
                <div class="muted" style="font-size:13px; margin-top:4px;">${escapeHtml(ev.detail || '')}</div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="empty" style="padding:40px 16px;">
            <div style="font-size:38px; margin-bottom:8px;">🔔</div>
            <h4>No activity yet</h4>
            <p class="muted" style="margin-top:4px;">Property submissions, moderation updates, and enquiries will appear here.</p>
          </div>
        `}
      </div>`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load activity.', "renderOwnerTab('activity')");
  }
}

function renderOwnerProfileTab(panel) {
  const user = currentUser || {};
  panel.innerHTML = `
    <div class="seeker-panel-card">
      <div class="section-tag">Account Settings</div>
      <h3 style="margin-top:4px;">Property Owner Profile</h3>
      <p class="muted" style="font-size:13px; margin-top:4px;">Update your contact information. Email changes trigger Supabase email verification.</p>
      ${renderProfileNoticeHtml()}

      <form onsubmit="saveOwnerProfile(event)" style="display:grid; gap:14px; margin-top:18px;">
        <div class="form-grid-2">
          <div class="filter-control">
            <label for="ownProfName">Full Name *</label>
            <input id="ownProfName" required value="${escapeAttr(user.full_name || '')}">
          </div>
          <div class="filter-control">
            <label for="ownProfPhone">Phone Number</label>
            <input id="ownProfPhone" type="tel" value="${escapeAttr(user.phone || '')}">
          </div>
        </div>
        <div class="filter-control">
          <label for="ownProfEmail">Email Address *</label>
          <input id="ownProfEmail" type="email" required value="${escapeAttr(user.email || '')}">
        </div>
        <div class="form-grid-2">
          <div class="filter-control">
            <label>Account Role (Read-only)</label>
            <input value="Property Owner" disabled>
          </div>
          <div class="filter-control">
            <label>Account ID (Read-only)</label>
            <input value="${escapeAttr(user.id || '')}" disabled>
          </div>
        </div>
        <button type="submit" class="action-btn-primary" id="ownProfSaveBtn">Save Profile Changes</button>
      </form>
    </div>
    <div id="ownerTrustedDevicesBox" style="margin-top:18px;"></div>`;
  loadTrustedDevices('ownerTrustedDevicesBox');
}

async function saveOwnerProfile(e) {
  e.preventDefault();
  const btn = document.getElementById('ownProfSaveBtn');
  if (btn) btn.disabled = true;

  const full_name = document.getElementById('ownProfName')?.value.trim() || '';
  const phone = document.getElementById('ownProfPhone')?.value.trim() || null;
  const email = document.getElementById('ownProfEmail')?.value.trim() || '';

  profileNoticeError = '';
  try {
    const res = await fetch(`${API_BASE_URL}/auth/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ full_name, phone, email }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      profileNoticeError = data.error || 'Unable to update profile.';
      showToast(profileNoticeError, '❌');
      ownerDashboardPage('profile');
      return;
    }
    if (data.user) currentUser = data.user;
    pendingProfileEmail = (data.emailVerificationPending || data.email_change_pending) ? (data.pendingEmail || email) : '';
    showToast(data.message || 'Profile updated.', '✅');
    ownerDashboardPage('profile');
  } catch {
    profileNoticeError = 'Could not connect to server.';
    showToast(profileNoticeError, '⚠️');
    ownerDashboardPage('profile');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// --- Admin Moderation Dashboard (Phase 4 — 'admin' role) ---
let adminActiveTab = 'overview';
let adminQueueState = {
  search: '',
  approval_status: 'all',
  type: 'all',
  is_verified: 'all',
  featured: 'all',
  is_available: 'all',
  is_archived: 'all',
  sort: 'newest',
  page: 1,
  limit: 10,
};
let adminPropertiesCache = [];
let adminHistoryPage = 1;
let adminHistoryActionFilter = 'all';

async function dashboardPage(initialTab = adminActiveTab || 'overview') {
  adminActiveTab = initialTab;
  const appEl = document.getElementById("app");
  if (appEl) {
    appEl.innerHTML = `<section class="section" style="text-align:center; padding:60px 20px;"><p style="color:var(--text-muted); font-weight:600;">Verifying admin access...</p></section>`;
  }

  const check = await verifyServerRole(['admin']);
  if (!check) {
    requireAuthForAction({
      type: 'page',
      page: 'dashboard',
      message: 'Please log in as an administrator to continue.',
    });
    return;
  }
  if (!check.authorized) {
    showToast("Admin access required.", "🔒");
    homePage();
    return;
  }

  const userName = check.user.full_name || 'Administrator';
  appEl.innerHTML = `
  <section class="section">
    <div class="seeker-dashboard-shell">
      <aside class="seeker-sidebar" aria-label="Admin Moderation Navigation">
        <div class="seeker-sidebar-user">
          <div style="font-weight:800; font-size:16px; color:var(--text-main);">${escapeHtml(userName)}</div>
          <div class="muted" style="font-size:12.5px; word-break:break-word;">${escapeHtml(check.user.email || '')}</div>
          <span class="seeker-role-pill">${hasDeveloperAccess ? '🛠️ Developer (Owner)' : '🛡️ Property Admin'}</span>
        </div>

        <button class="seeker-nav-btn ${adminActiveTab === 'overview' ? 'active' : ''}" data-admin-tab="overview" onclick="renderAdminTab('overview')">${b4uIcon('chart')} Overview</button>
        <button class="seeker-nav-btn ${adminActiveTab === 'queue' ? 'active' : ''}" data-admin-tab="queue" onclick="renderAdminTab('queue')">${b4uIcon('shield')} Moderation Queue</button>
        <button class="seeker-nav-btn ${adminActiveTab === 'featured' ? 'active' : ''}" data-admin-tab="featured" onclick="renderAdminTab('featured')">${b4uIcon('star')} Featured</button>
        <button class="seeker-nav-btn ${adminActiveTab === 'history' ? 'active' : ''}" data-admin-tab="history" onclick="renderAdminTab('history')">${b4uIcon('history')} Moderation History</button>
        <button class="seeker-nav-btn ${adminActiveTab === 'support' ? 'active' : ''}" data-admin-tab="support" onclick="renderAdminTab('support')">${b4uIcon('support')} Support Inbox</button>
        <button class="seeker-nav-btn ${adminActiveTab === 'profile' ? 'active' : ''}" data-admin-tab="profile" onclick="renderAdminTab('profile')">${b4uIcon('user')} Admin Profile</button>
      </aside>

      <div class="seeker-main-panel" id="adminMainPanel">
        <div class="seeker-panel-card" style="text-align:center; padding:48px 20px;">
          <p class="muted" style="font-weight:600;">Loading Admin Moderation Console...</p>
        </div>
      </div>
    </div>
  </section>`;

  renderAdminTab(adminActiveTab);
}

async function renderAdminTab(tabName) {
  adminActiveTab = tabName;
  document.querySelectorAll('.seeker-nav-btn[data-admin-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.adminTab === tabName);
  });

  const panel = document.getElementById('adminMainPanel');
  if (!panel) return;

  panel.innerHTML = `
    <div class="seeker-panel-card" style="text-align:center; padding:48px 20px;">
      <p class="muted" style="font-weight:600;">Loading ${escapeHtml(tabName)}...</p>
    </div>`;

  if (tabName === 'overview') {
    await renderAdminOverviewTab(panel);
  } else if (tabName === 'queue') {
    await renderAdminQueueTab(panel);
  } else if (tabName === 'featured') {
    await renderAdminFeaturedTab(panel);
  } else if (tabName === 'history') {
    await renderAdminHistoryTab(panel);
  } else if (tabName === 'support') {
    await renderAdminSupportTab(panel);
  } else if (tabName === 'profile') {
    renderAdminProfileTab(panel);
  }
}

async function renderAdminOverviewTab(panel) {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/overview`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load admin overview.', "renderAdminTab('overview')");
      return;
    }

    const s = data.stats || {};
    const pendingQueue = Array.isArray(data.pendingQueue) ? data.pendingQueue : [];
    const recentSubmissions = Array.isArray(data.recentSubmissions) ? data.recentSubmissions : [];
    const recentModerated = Array.isArray(data.recentModerated) ? data.recentModerated : [];

    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head">
          <div>
            <div class="section-tag">Admin Moderation Console</div>
            <h2 style="margin-top:4px;">Platform Moderation Overview</h2>
            <p class="muted" style="margin-top:4px;">Review submissions, approve or reject listings, manage verification & featured placement.</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="cta-pill-btn" onclick="adminQueueState.approval_status='pending'; adminQueueState.page=1; renderAdminTab('queue')">⏳ Review Pending (${s.pendingCount ?? 0})</button>
            <button class="back-btn" onclick="renderAdminTab('history')">📜 Audit History</button>
          </div>
        </div>
      </div>

      <div class="seeker-stat-grid">
        <div class="metric-box"><div class="metric-icon-wrap">🏢</div><div class="metric-info"><strong>${s.totalProperties ?? 0}</strong><span>Total Properties</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">⏳</div><div class="metric-info"><strong>${s.pendingCount ?? 0}</strong><span>Pending Approvals</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">✅</div><div class="metric-info"><strong>${s.approvedCount ?? 0}</strong><span>Approved</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">❌</div><div class="metric-info"><strong>${s.rejectedCount ?? 0}</strong><span>Rejected</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">🛡️</div><div class="metric-info"><strong>${s.verifiedCount ?? 0}</strong><span>Verified (${s.unverifiedCount ?? 0} unverified)</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">⭐</div><div class="metric-info"><strong>${s.featuredCount ?? 0}</strong><span>Featured</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">🟢</div><div class="metric-info"><strong>${s.availableCount ?? 0}</strong><span>Available (${s.unavailableCount ?? 0} unavail)</span></div></div>
        <div class="metric-box"><div class="metric-icon-wrap">🗄️</div><div class="metric-info"><strong>${s.archivedCount ?? 0}</strong><span>Archived</span></div></div>
      </div>

      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head" style="margin-bottom:12px;">
          <h3>Pending Moderation Queue</h3>
          <button class="back-btn" style="padding:6px 12px; font-size:12px;" onclick="adminQueueState.approval_status='pending'; adminQueueState.page=1; renderAdminTab('queue')">Open Queue →</button>
        </div>
        ${pendingQueue.length ? `
          <div class="seeker-enquiry-list">
            ${pendingQueue.map((p) => `
              <div class="seeker-enquiry-card">
                <div class="seeker-enquiry-head">
                  <div>
                    <strong>${escapeHtml(p.name)}</strong>
                    <div class="muted" style="font-size:12.5px;">${escapeHtml(p.type)} · ${escapeHtml(p.location)}, ${escapeHtml(p.city)} · ₹${Number(p.price || 0).toLocaleString()}/mo · Owner: ${escapeHtml(p.owner?.full_name || p.owner?.email || 'Owner')}</div>
                  </div>
                  <button class="p-detail-btn" style="padding:6px 12px; font-size:12px;" onclick="inspectPropertyById('${escapeAttr(p.id)}')">Inspect</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `<div class="empty" style="padding:24px 16px;"><p class="muted">No pending listings awaiting review.</p></div>`}
      </div>

      <div class="form-grid-2">
        <div class="seeker-panel-card">
          <h3 style="margin-bottom:12px;">Recent Submissions</h3>
          ${recentSubmissions.length ? `
            <div class="seeker-activity-list">
              ${recentSubmissions.map((p) => `
                <div class="seeker-activity-item">
                  <div class="seeker-enquiry-head">
                    <strong>${escapeHtml(p.name)}</strong>
                    <span class="status-pill ${p.approval_status === 'approved' ? 'approved' : p.approval_status === 'rejected' ? 'rejected' : 'pending'}">${escapeHtml(p.approval_status)}</span>
                  </div>
                  <div class="muted" style="font-size:12px; margin-top:4px;">${formatSeekerDate(p.created_at)} · ${escapeHtml(p.city)}</div>
                </div>
              `).join('')}
            </div>
          ` : `<p class="muted">No submissions yet.</p>`}
        </div>

        <div class="seeker-panel-card">
          <h3 style="margin-bottom:12px;">Recently Moderated</h3>
          ${recentModerated.length ? `
            <div class="seeker-activity-list">
              ${recentModerated.map((h) => `
                <div class="seeker-activity-item">
                  <div class="seeker-enquiry-head">
                    <strong>${escapeHtml(h.property?.name || 'Property')} · ${escapeHtml(h.action)}</strong>
                    <span class="muted" style="font-size:12px;">${formatSeekerDate(h.created_at)}</span>
                  </div>
                  <div class="muted" style="font-size:12px; margin-top:4px;">By ${escapeHtml(h.admin?.full_name || h.admin?.email || 'Admin')}${h.reason ? ` — "${escapeHtml(h.reason)}"` : ''}</div>
                </div>
              `).join('')}
            </div>
          ` : `<p class="muted">No moderation actions recorded yet.</p>`}
        </div>
      </div>`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load admin overview.', "renderAdminTab('overview')");
  }
}

async function renderAdminQueueTab(panel) {
  panel.innerHTML = `
    <div class="seeker-panel-card">
      <div class="seeker-enquiry-head" style="margin-bottom:14px;">
        <div>
          <h3>Property Moderation Queue</h3>
          <p class="muted" style="font-size:13px;">Search, filter, inspect, and moderate listings.</p>
        </div>
        <button class="back-btn" style="padding:6px 12px; font-size:12px;" onclick="resetAdminQueueFilters()">↺ Reset Filters</button>
      </div>

      <div class="form-grid-2" style="margin-bottom:12px;">
        <div class="filter-control">
          <label for="admSearchInput">Search (Property, City, Locality, Owner)</label>
          <input id="admSearchInput" placeholder="Search listings or owner..." value="${escapeAttr(adminQueueState.search)}" oninput="onAdminFilterChange(true)">
        </div>
        <div class="form-grid-2">
          <div class="filter-control">
            <label for="admApprovalSelect">Approval Status</label>
            <select id="admApprovalSelect" onchange="onAdminFilterChange(true)">
              ${['all', 'pending', 'approved', 'rejected'].map((v) => `<option value="${v}" ${adminQueueState.approval_status === v ? 'selected' : ''}>${v === 'all' ? 'All Statuses' : v}</option>`).join('')}
            </select>
          </div>
          <div class="filter-control">
            <label for="admTypeSelect">Property Type</label>
            <select id="admTypeSelect" onchange="onAdminFilterChange(true)">
              ${['all', 'PG', 'Flat', 'Hostel', 'Room'].map((v) => `<option value="${v}" ${adminQueueState.type === v ? 'selected' : ''}>${v === 'all' ? 'All Types' : v}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="form-grid-2" style="margin-bottom:16px;">
        <div class="form-grid-2">
          <div class="filter-control">
            <label for="admVerifiedSelect">Verification</label>
            <select id="admVerifiedSelect" onchange="onAdminFilterChange(true)">
              <option value="all" ${adminQueueState.is_verified === 'all' ? 'selected' : ''}>All</option>
              <option value="true" ${adminQueueState.is_verified === 'true' ? 'selected' : ''}>Verified</option>
              <option value="false" ${adminQueueState.is_verified === 'false' ? 'selected' : ''}>Unverified</option>
            </select>
          </div>
          <div class="filter-control">
            <label for="admFeaturedSelect">Featured</label>
            <select id="admFeaturedSelect" onchange="onAdminFilterChange(true)">
              <option value="all" ${adminQueueState.featured === 'all' ? 'selected' : ''}>All</option>
              <option value="true" ${adminQueueState.featured === 'true' ? 'selected' : ''}>Featured</option>
              <option value="false" ${adminQueueState.featured === 'false' ? 'selected' : ''}>Not Featured</option>
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="filter-control">
            <label for="admAvailSelect">Availability & Archive</label>
            <select id="admAvailSelect" onchange="onAdminFilterChange(true)">
              <option value="all" ${adminQueueState.is_available === 'all' && adminQueueState.is_archived === 'all' ? 'selected' : ''}>All</option>
              <option value="available" ${adminQueueState.is_available === 'true' && adminQueueState.is_archived === 'false' ? 'selected' : ''}>Available</option>
              <option value="unavailable" ${adminQueueState.is_available === 'false' && adminQueueState.is_archived === 'false' ? 'selected' : ''}>Unavailable</option>
              <option value="archived" ${adminQueueState.is_archived === 'true' ? 'selected' : ''}>Archived</option>
            </select>
          </div>
          <div class="filter-control">
            <label for="admSortSelect">Sort By</label>
            <select id="admSortSelect" onchange="onAdminFilterChange(true)">
              <option value="newest" ${adminQueueState.sort === 'newest' ? 'selected' : ''}>Newest First</option>
              <option value="oldest" ${adminQueueState.sort === 'oldest' ? 'selected' : ''}>Oldest First</option>
              <option value="price-asc" ${adminQueueState.sort === 'price-asc' ? 'selected' : ''}>Rent: Low to High</option>
              <option value="price-desc" ${adminQueueState.sort === 'price-desc' ? 'selected' : ''}>Rent: High to Low</option>
            </select>
          </div>
        </div>
      </div>

      <div id="adminQueueResults"><p class="muted" style="text-align:center; padding:32px;">Loading moderation queue...</p></div>
    </div>`;

  await loadAdminQueueResults();
}

function onAdminFilterChange(resetPage = false) {
  adminQueueState.search = document.getElementById('admSearchInput')?.value || '';
  adminQueueState.approval_status = document.getElementById('admApprovalSelect')?.value || 'all';
  adminQueueState.type = document.getElementById('admTypeSelect')?.value || 'all';
  adminQueueState.is_verified = document.getElementById('admVerifiedSelect')?.value || 'all';
  adminQueueState.featured = document.getElementById('admFeaturedSelect')?.value || 'all';
  adminQueueState.sort = document.getElementById('admSortSelect')?.value || 'newest';

  const availMode = document.getElementById('admAvailSelect')?.value || 'all';
  if (availMode === 'available') {
    adminQueueState.is_available = 'true';
    adminQueueState.is_archived = 'false';
  } else if (availMode === 'unavailable') {
    adminQueueState.is_available = 'false';
    adminQueueState.is_archived = 'false';
  } else if (availMode === 'archived') {
    adminQueueState.is_available = 'all';
    adminQueueState.is_archived = 'true';
  } else {
    adminQueueState.is_available = 'all';
    adminQueueState.is_archived = 'all';
  }

  if (resetPage) adminQueueState.page = 1;
  loadAdminQueueResults();
}

function resetAdminQueueFilters() {
  adminQueueState = {
    search: '',
    approval_status: 'all',
    type: 'all',
    is_verified: 'all',
    featured: 'all',
    is_available: 'all',
    is_archived: 'all',
    sort: 'newest',
    page: 1,
    limit: 10,
  };
  renderAdminTab('queue');
}

async function loadAdminQueueResults() {
  const container = document.getElementById('adminQueueResults');
  if (!container) return;

  const qs = new URLSearchParams();
  Object.entries(adminQueueState).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') {
      qs.set(k, String(v));
    }
  });

  try {
    const res = await fetch(`${API_BASE_URL}/admin/properties?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      container.innerHTML = `<div class="empty" style="padding:32px 16px;"><p class="muted">${escapeHtml(data.error || 'Failed to load properties.')}</p></div>`;
      return;
    }

    const list = (data.properties || []).map((p) => ({
      ...normalizeProperty(p),
      owner: p.owner || null,
      completeness: p.completeness || { percentage: 0 },
      approval_history: p.approval_history || [],
      rejection_reason: p.rejection_reason || null,
    }));
    adminPropertiesCache = list;
    const pag = data.pagination || { page: 1, totalPages: 0, total: list.length };

    if (!list.length) {
      container.innerHTML = `
        <div class="empty" style="padding:40px 16px;">
          <div style="font-size:40px; margin-bottom:8px;">🛡️</div>
          <h4>No properties match these moderation filters</h4>
          <p class="muted" style="margin-top:4px;">Adjust your filters or check back when owners submit new listings.</p>
        </div>`;
      return;
    }

    container.innerHTML = `
      <div class="muted" style="font-size:13px; margin-bottom:12px;">Showing ${list.length} of ${pag.total} properties (Page ${pag.page} of ${Math.max(1, pag.totalPages)})</div>
      <div class="owner-prop-list">
        ${list.map((p) => {
          const pidAttr = escapeAttr(p.id);
          const appClass = p.approval_status === 'approved' ? 'approved' : p.approval_status === 'rejected' ? 'rejected' : 'pending';
          return `
            <div class="owner-prop-card">
              <img class="owner-prop-thumb" src="${escapeAttr(p.img || FALLBACK_PROPERTY_IMAGE)}" alt="${escapeAttr(p.name)}" onerror="this.onerror=null;this.src=FALLBACK_PROPERTY_IMAGE;">
              <div style="min-width:0;">
                <div class="seeker-enquiry-head">
                  <div>
                    <strong style="font-size:16px;">${escapeHtml(p.name)}</strong>
                    <div class="muted" style="font-size:13px;">${escapeHtml(p.type)} · 📍 ${escapeHtml(p.location)}, ${escapeHtml(p.city)}</div>
                    <div class="muted" style="font-size:12.5px;">Rent: <strong>₹${p.price.toLocaleString()}</strong> · Deposit: <strong>₹${p.deposit.toLocaleString()}</strong> · Completeness: <strong>${p.completeness?.percentage ?? 0}%</strong></div>
                    <div class="muted" style="font-size:12px;">Owner: ${escapeHtml(p.owner?.full_name || 'Unknown')} (${escapeHtml(p.owner?.email || '—')}) · Submitted: ${formatSeekerDate(p.created_at)}</div>
                  </div>
                  <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <span class="status-pill ${appClass}">${escapeHtml(p.approval_status)}</span>
                    ${p.is_verified ? '<span class="status-pill verified">✓ Verified</span>' : ''}
                    ${p.featured ? '<span class="status-pill replied">⭐ Featured</span>' : ''}
                    ${p.is_archived ? '<span class="status-pill unavailable">Archived</span>' : ''}
                  </div>
                </div>

                <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:12px;">
                  <button class="p-detail-btn" onclick="openAdminInspectModal('${pidAttr}')">🔍 Inspect & Moderate</button>
                  ${p.approval_status !== 'approved' ? `<button class="back-btn" style="padding:6px 12px; font-size:12px;" onclick="submitAdminModeration('${pidAttr}', 'approved')">✅ Approve</button>` : ''}
                </div>
              </div>
            </div>`;
        }).join('')}
      </div>

      ${pag.totalPages > 1 ? `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:16px; gap:10px; flex-wrap:wrap;">
          <button class="back-btn" ${pag.page <= 1 ? 'disabled' : ''} onclick="adminQueueState.page=${pag.page - 1}; loadAdminQueueResults()">← Previous</button>
          <span class="muted" style="font-size:13px;">Page ${pag.page} of ${pag.totalPages}</span>
          <button class="back-btn" ${pag.page >= pag.totalPages ? 'disabled' : ''} onclick="adminQueueState.page=${pag.page + 1}; loadAdminQueueResults()">Next →</button>
        </div>
      ` : ''}`;
  } catch {
    container.innerHTML = `<p class="muted" style="text-align:center; padding:24px;">Cannot reach server to load queue.</p>`;
  }
}

async function inspectPropertyById(propId) {
  let prop = adminPropertiesCache.find((p) => String(p.id) === String(propId));
  if (!prop) {
    const res = await fetch(`${API_BASE_URL}/admin/properties?limit=100`, {
      headers: { Authorization: `Bearer ${authToken}` },
    }).catch(() => null);
    if (res && res.ok) {
      const data = await res.json().catch(() => ({}));
      adminPropertiesCache = (data.properties || []).map((p) => ({
        ...normalizeProperty(p),
        owner: p.owner || null,
        completeness: p.completeness || { percentage: 0 },
        approval_history: p.approval_history || [],
        rejection_reason: p.rejection_reason || null,
      }));
      prop = adminPropertiesCache.find((p) => String(p.id) === String(propId));
    }
  }
  if (prop) openAdminInspectModal(prop.id);
  else showToast('Property could not be loaded for inspection.', '❌');
}

function openAdminInspectModal(propId) {
  const p = adminPropertiesCache.find((x) => String(x.id) === String(propId));
  if (!p) return;

  const pidAttr = escapeAttr(p.id);
  const imgs = p.images && p.images.length ? p.images : [FALLBACK_PROPERTY_IMAGE];
  const comp = p.completeness || { percentage: 0, completedFields: [], missingFields: [] };
  const history = Array.isArray(p.approval_history) ? p.approval_history : [];
  const isApproved = p.approval_status === 'approved';

  openModal(`
    <button class="modal-close-btn" onclick="closeModal()">✕</button>
    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap; padding-right:28px;">
      <div>
        <div class="section-tag">Moderation Inspection</div>
        <h3 style="margin-top:4px;">${escapeHtml(p.name)}</h3>
        <div class="muted" style="font-size:13px;">${escapeHtml(p.type)} · 📍 ${escapeHtml(p.location)}, ${escapeHtml(p.city)}</div>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <span class="status-pill ${isApproved ? 'approved' : p.approval_status === 'rejected' ? 'rejected' : 'pending'}">${escapeHtml(p.approval_status)}</span>
        ${p.is_verified ? '<span class="status-pill verified">✓ Verified</span>' : ''}
        ${p.featured ? '<span class="status-pill replied">⭐ Featured</span>' : ''}
      </div>
    </div>

    <div style="margin-top:14px;">
      <img id="admInspectMainImg" src="${escapeAttr(imgs[0])}" alt="${escapeAttr(p.name)}" style="width:100%; max-height:260px; object-fit:cover; border-radius:10px;" onerror="this.onerror=null;this.src=FALLBACK_PROPERTY_IMAGE;">
      ${imgs.length > 1 ? `
        <div style="display:flex; gap:8px; overflow-x:auto; margin-top:8px;">
          ${imgs.map((src, i) => `
            <img src="${escapeAttr(src)}" alt="Photo ${i + 1}" style="width:68px; height:52px; object-fit:cover; border-radius:6px; cursor:pointer; border:1px solid var(--border-subtle);" onclick="document.getElementById('admInspectMainImg').src='${escapeAttr(src)}'" onerror="this.onerror=null;this.src=FALLBACK_PROPERTY_IMAGE;">
          `).join('')}
        </div>
      ` : ''}
    </div>

    <div style="margin-top:14px; font-size:13.5px; display:grid; gap:8px;">
      <div><strong>Description:</strong> ${escapeHtml(p.desc || p.description || '')}</div>
      <div><strong>Rent & Deposit:</strong> ₹${p.price.toLocaleString()}/mo · Deposit ₹${p.deposit.toLocaleString()} · Sharing: ${escapeHtml(p.sharing)} · Meals: ${escapeHtml(p.meals)} · Curfew: ${escapeHtml(p.curfew)}</div>
      <div><strong>Amenities:</strong> ${(p.amenities || []).length ? p.amenities.map(escapeHtml).join(', ') : 'None listed'}</div>
      <div><strong>Owner:</strong> ${escapeHtml(p.owner?.full_name || 'Unknown')} · ${escapeHtml(p.owner?.email || '—')} ${p.owner?.phone ? `· ${escapeHtml(p.owner.phone)}` : ''}</div>
      <div><strong>Completeness:</strong> ${comp.percentage}% ${comp.missingFields?.length ? `(Missing: ${comp.missingFields.map(escapeHtml).join(', ')})` : ''}</div>
    </div>

    <div class="movefit-disclaimer" style="margin-top:12px;">
      ℹ️ Verification Note: B4U Move does not yet have a formal verification checklist. Marking a listing Verified is an administrative attestation and is separate from Approval.
    </div>

    <div style="margin-top:14px; display:grid; gap:10px;">
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" class="p-detail-btn" onclick="submitAdminModeration('${pidAttr}', 'approved')">✅ Approve</button>
        <button type="button" class="back-btn" ${!isApproved ? 'disabled title="Approve property first"' : ''} onclick="submitAdminModeration('${pidAttr}', '${p.is_verified ? 'unverified' : 'verified'}')">
          ${p.is_verified ? 'Revoke Verification' : '🛡️ Mark Verified'}
        </button>
        <button type="button" class="back-btn" ${!isApproved ? 'disabled title="Approve property first"' : ''} onclick="submitAdminModeration('${pidAttr}', '${p.featured ? 'unfeatured' : 'featured'}')">
          ${p.featured ? 'Remove Featured' : '⭐ Mark Featured'}
        </button>
      </div>

      <div style="border-top:1px solid var(--border-subtle); padding-top:10px;">
        <label for="admRejectReason" style="font-size:12px; font-weight:700; text-transform:uppercase;">Reject Listing (Reason Required)</label>
        <textarea id="admRejectReason" rows="2" placeholder="Explain what the owner must fix (min 5 characters)..." style="width:100%; margin-top:6px; padding:10px; border-radius:8px; border:1px solid var(--border-subtle); background:var(--bg-main); color:var(--text-main); font-family:inherit;"></textarea>
        <button type="button" class="back-btn" style="margin-top:8px; color:var(--rose);" onclick="submitAdminReject('${pidAttr}')">❌ Reject with Reason</button>
      </div>
    </div>

    ${history.length ? `
      <div style="margin-top:14px; border-top:1px solid var(--border-subtle); padding-top:10px;">
        <strong style="font-size:13px;">Previous Moderation History (${history.length})</strong>
        <div class="seeker-activity-list" style="margin-top:8px;">
          ${history.map((h) => `
            <div class="seeker-activity-item" style="padding:10px;">
              <strong>${escapeHtml(h.action)}</strong> · <span class="muted" style="font-size:12px;">${formatSeekerDate(h.created_at)} by ${escapeHtml(h.admin?.full_name || h.admin?.email || 'Admin')}</span>
              ${h.reason ? `<div class="muted" style="font-size:12.5px; margin-top:2px;">Reason: ${escapeHtml(h.reason)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `);
}

async function submitAdminReject(propId) {
  const reason = document.getElementById('admRejectReason')?.value.trim() || '';
  if (reason.length < 5) {
    showToast('Please enter a meaningful rejection reason (at least 5 characters).', '⚠️');
    return;
  }
  await submitAdminModeration(propId, 'rejected', reason);
}

async function submitAdminModeration(propId, action, reason = null) {
  const actionLabels = {
    approved: 'Approve this property listing',
    rejected: 'Reject this property listing',
    verified: 'Mark this property as Verified',
    unverified: 'Revoke verification for this property',
    featured: 'Mark this property as Featured',
    unfeatured: 'Remove Featured status from this property',
  };
  if (!window.confirm(`${actionLabels[action] || action}?`)) return;

  try {
    const res = await fetch(`${API_BASE_URL}/admin/properties/${encodeURIComponent(propId)}/moderation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ action, reason }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Moderation action failed.', '❌');
      return;
    }
    closeModal();
    showToast(data.message || `Moderation "${action}" recorded.`, '✅');
    renderAdminTab(adminActiveTab);
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function renderAdminFeaturedTab(panel) {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/properties?approval_status=approved&limit=50`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load approved properties.', "renderAdminTab('featured')");
      return;
    }

    const approvedList = (data.properties || []).map((p) => ({
      ...normalizeProperty(p),
      owner: p.owner || null,
    }));
    adminPropertiesCache = approvedList;
    const featuredProps = approvedList.filter((p) => p.featured);
    const eligibleProps = approvedList.filter((p) => !p.featured);

    panel.innerHTML = `
      <div class="seeker-panel-card">
        <h3>Currently Featured Listings (${featuredProps.length})</h3>
        <p class="muted" style="font-size:13px; margin-bottom:14px;">Featured status is independent of approval and verification.</p>
        ${featuredProps.length ? `
          <div class="seeker-enquiry-list">
            ${featuredProps.map((p) => `
              <div class="seeker-enquiry-card">
                <div class="seeker-enquiry-head">
                  <div>
                    <strong>${escapeHtml(p.name)}</strong>
                    <div class="muted" style="font-size:12.5px;">${escapeHtml(p.location)}, ${escapeHtml(p.city)} · ₹${p.price.toLocaleString()}/mo ${p.is_verified ? '· ✓ Verified' : ''}</div>
                  </div>
                  <button class="back-btn" style="padding:6px 12px; font-size:12px;" onclick="submitAdminModeration('${escapeAttr(p.id)}', 'unfeatured')">Remove Featured</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `<div class="empty" style="padding:24px 16px;"><p class="muted">No properties are currently featured.</p></div>`}
      </div>

      <div class="seeker-panel-card">
        <h3 style="margin-bottom:12px;">Eligible Approved Listings (${eligibleProps.length})</h3>
        ${eligibleProps.length ? `
          <div class="seeker-enquiry-list">
            ${eligibleProps.map((p) => `
              <div class="seeker-enquiry-card">
                <div class="seeker-enquiry-head">
                  <div>
                    <strong>${escapeHtml(p.name)}</strong>
                    <div class="muted" style="font-size:12.5px;">${escapeHtml(p.location)}, ${escapeHtml(p.city)} · ₹${p.price.toLocaleString()}/mo</div>
                  </div>
                  <button class="p-detail-btn" style="padding:6px 12px; font-size:12px;" onclick="submitAdminModeration('${escapeAttr(p.id)}', 'featured')">⭐ Feature Listing</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `<div class="empty" style="padding:24px 16px;"><p class="muted">No other approved listings available to feature.</p></div>`}
      </div>`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load featured properties.', "renderAdminTab('featured')");
  }
}

async function renderAdminHistoryTab(panel) {
  try {
    const res = await fetch(
      `${API_BASE_URL}/admin/moderation-history?action=${encodeURIComponent(adminHistoryActionFilter)}&page=${adminHistoryPage}&limit=20`,
      { headers: { Authorization: `Bearer ${authToken}` } }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load moderation history.', "renderAdminTab('history')");
      return;
    }

    const history = Array.isArray(data.history) ? data.history : [];
    const resubmissions = Array.isArray(data.resubmissions) ? data.resubmissions : [];
    const pag = data.pagination || { page: 1, totalPages: 0, total: history.length };

    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head" style="margin-bottom:14px;">
          <div>
            <h3>Moderation Audit History (Read-only)</h3>
            <p class="muted" style="font-size:13px;">Append-only record from property_approvals.</p>
          </div>
          <select onchange="adminHistoryActionFilter=this.value; adminHistoryPage=1; renderAdminTab('history')" style="padding:8px 12px; border-radius:8px; border:1px solid var(--border-subtle); background:var(--bg-main); color:var(--text-main);">
            ${['all', 'approved', 'rejected', 'verified', 'unverified', 'featured', 'unfeatured'].map((a) => `<option value="${a}" ${adminHistoryActionFilter === a ? 'selected' : ''}>${a === 'all' ? 'All Actions' : a}</option>`).join('')}
          </select>
        </div>

        ${history.length ? `
          <div class="compare-table-wrapper">
            <table class="compare-table">
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Admin</th>
                  <th>Action</th>
                  <th>Reason</th>
                  <th>Date & Time</th>
                </tr>
              </thead>
              <tbody>
                ${history.map((h) => `
                  <tr>
                    <td><strong>${escapeHtml(h.property?.name || h.property_id)}</strong></td>
                    <td>${escapeHtml(h.admin?.full_name || h.admin?.email || 'Admin')}</td>
                    <td><span class="badge-type">${escapeHtml(h.action)}</span></td>
                    <td>${h.reason ? escapeHtml(h.reason) : '—'}</td>
                    <td>${formatSeekerDate(h.created_at)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          ${pag.totalPages > 1 ? `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:14px;">
              <button class="back-btn" ${pag.page <= 1 ? 'disabled' : ''} onclick="adminHistoryPage=${pag.page - 1}; renderAdminTab('history')">← Prev</button>
              <span class="muted" style="font-size:13px;">Page ${pag.page} of ${pag.totalPages}</span>
              <button class="back-btn" ${pag.page >= pag.totalPages ? 'disabled' : ''} onclick="adminHistoryPage=${pag.page + 1}; renderAdminTab('history')">Next →</button>
            </div>
          ` : ''}
        ` : `
          <div class="empty" style="padding:40px 16px;">
            <div style="font-size:40px; margin-bottom:8px;">📜</div>
            <h4>No moderation history yet</h4>
            <p class="muted" style="margin-top:4px;">Moderation actions will appear in this read-only audit log.</p>
          </div>
        `}
      </div>
      ${resubmissions.length ? `
        <div class="seeker-panel-card" style="margin-top:18px;">
          <h3>Owner Resubmission Audit Log (${resubmissions.length})</h3>
          <p class="muted" style="font-size:13px; margin-bottom:12px;">Append-only record from property_resubmissions.</p>
          <div class="compare-table-wrapper">
            <table class="compare-table">
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Owner</th>
                  <th>Note</th>
                  <th>Resubmitted At</th>
                </tr>
              </thead>
              <tbody>
                ${resubmissions.map((r) => `
                  <tr>
                    <td><strong>${escapeHtml(r.property?.name || r.property_id)}</strong></td>
                    <td>${escapeHtml(r.owner?.full_name || r.owner?.email || 'Owner')}</td>
                    <td>${r.note ? escapeHtml(r.note) : '—'}</td>
                    <td>${formatSeekerDate(r.created_at)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}`;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load moderation history.', "renderAdminTab('history')");
  }
}

function renderAdminProfileTab(panel) {
  const user = currentUser || {};
  panel.innerHTML = `
    <div class="seeker-panel-card">
      <div class="section-tag">Administrator Account</div>
      <h3 style="margin-top:4px;">Admin Profile</h3>
      ${renderProfileNoticeHtml()}
      <form onsubmit="saveAdminProfile(event)" style="display:grid; gap:14px; margin-top:16px;">
        <div class="form-grid-2">
          <div class="filter-control">
            <label for="admProfName">Full Name *</label>
            <input id="admProfName" required value="${escapeAttr(user.full_name || '')}">
          </div>
          <div class="filter-control">
            <label for="admProfPhone">Phone Number</label>
            <input id="admProfPhone" type="tel" value="${escapeAttr(user.phone || '')}">
          </div>
        </div>
        <div class="filter-control">
          <label for="admProfEmail">Email Address *</label>
          <input id="admProfEmail" type="email" required value="${escapeAttr(user.email || '')}">
        </div>
        <div class="form-grid-2">
          <div class="filter-control">
            <label>Account Role (Read-only)</label>
            <input value="${hasDeveloperAccess ? 'Developer (Owner)' : 'Property Admin'}" disabled>
          </div>
          <div class="filter-control">
            <label>Account ID (Read-only)</label>
            <input value="${escapeAttr(user.id || '')}" disabled>
          </div>
        </div>
        <button type="submit" class="action-btn-primary">Save Admin Profile</button>
      </form>
    </div>
    <div id="adminTrustedDevicesBox" style="margin-top:18px;"></div>`;
  loadTrustedDevices('adminTrustedDevicesBox');
}

async function saveAdminProfile(e) {
  e.preventDefault();
  const full_name = document.getElementById('admProfName')?.value.trim() || '';
  const phone = document.getElementById('admProfPhone')?.value.trim() || null;
  const email = document.getElementById('admProfEmail')?.value.trim() || '';
  profileNoticeError = '';
  try {
    const res = await fetch(`${API_BASE_URL}/auth/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ full_name, phone, email }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      profileNoticeError = data.error || 'Unable to update profile.';
      showToast(profileNoticeError, '❌');
      dashboardPage('profile');
      return;
    }
    if (data.user) currentUser = data.user;
    pendingProfileEmail = (data.emailVerificationPending || data.email_change_pending) ? (data.pendingEmail || email) : '';
    showToast(data.message || 'Admin profile updated.', '✅');
    dashboardPage('profile');
  } catch {
    profileNoticeError = 'Could not connect to server.';
    showToast(profileNoticeError, '⚠️');
    dashboardPage('profile');
  }
}

async function renderAdminSupportTab(panel, statusFilter = 'all') {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/support?status=${encodeURIComponent(statusFilter)}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      panel.innerHTML = seekerErrorCard(data.error || 'Failed to load support inbox.', "renderAdminTab('support')");
      return;
    }

    const tickets = Array.isArray(data.tickets) ? data.tickets : [];
    panel.innerHTML = `
      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head" style="margin-bottom:14px;">
          <div>
            <h3>Developer Support Inbox (${tickets.length})</h3>
            <p class="muted" style="font-size:13px;">Review and reply to support tickets from Property Seekers and Property Owners.</p>
          </div>
          <select onchange="renderAdminSupportTab(document.getElementById('adminMainPanel'), this.value)" style="padding:8px 12px; border-radius:8px; border:1px solid var(--border-subtle); background:var(--bg-main); color:var(--text-main);">
            <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>All Tickets</option>
            <option value="open" ${statusFilter === 'open' ? 'selected' : ''}>Open</option>
            <option value="replied" ${statusFilter === 'replied' ? 'selected' : ''}>Replied</option>
            <option value="resolved" ${statusFilter === 'resolved' ? 'selected' : ''}>Resolved</option>
          </select>
        </div>

        ${tickets.length ? `
          <div class="support-thread-list">
            ${tickets.map((t) => `
              <div class="seeker-enquiry-card">
                <div class="seeker-enquiry-head">
                  <div>
                    <strong>${escapeHtml(t.subject)}</strong>
                    <div class="muted" style="font-size:12.5px; margin-top:2px;">
                      ${escapeHtml(t.sender_name)} (${escapeHtml(t.sender_email)}) · Role: <strong>${escapeHtml(t.sender_role)}</strong>${t.sender_phone ? ` · 📞 ${escapeHtml(t.sender_phone)}` : ''} · ${formatSeekerDate(t.created_at)}
                    </div>
                  </div>
                  <div style="display:flex; align-items:center; gap:8px;">
                    <span class="status-pill ${t.status === 'resolved' || t.status === 'replied' ? 'replied' : 'pending'}">${escapeHtml(t.status || 'open')}</span>
                    <button type="button" class="p-detail-btn" style="padding:5px 10px; font-size:12px;" onclick="openSupportTicketModal('${escapeAttr(t.id)}', true)">Open Thread</button>
                  </div>
                </div>
                <p style="margin-top:8px; font-size:13.5px;">${escapeHtml(t.message)}</p>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="empty" style="padding:40px 16px;">
            <div style="font-size:40px; margin-bottom:8px;">🛟</div>
            <h4>No support tickets found</h4>
            <p class="muted" style="margin-top:4px;">Tickets submitted by Seekers and Owners will appear here.</p>
          </div>
        `}
      </div>
    `;
  } catch {
    panel.innerHTML = seekerErrorCard('Cannot reach server to load support inbox.', "renderAdminTab('support')");
  }
}

async function updateAdminTicketStatus(ticketId, status) {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/support/${encodeURIComponent(ticketId)}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ status }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to update ticket status.', '❌');
      return;
    }
    showToast(`Ticket marked ${status}.`, '✅');
    await openSupportTicketModal(ticketId, true);
    const adminPanel = document.getElementById('adminMainPanel');
    if (adminPanel && adminActiveTab === 'support') renderAdminSupportTab(adminPanel);
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

// --- Login & Registration Page ---
function loginPage() {
  document.getElementById("app").innerHTML = `
  <section class="section login-section-modern">
    <div class="login-wrapper-modern">
      <!-- Left Hero Showcase Card -->
      <div class="login-hero-card">
        <div class="login-hero-overlay"></div>
        <div class="login-hero-content">
          <div class="login-hero-badge" id="loginVerifiedHubsBadge" style="display:none;">
            <span class="pulse-dot"></span> 0 Verified Stays Live
          </div>
          <h2 class="login-hero-title">Find your dream student stay <span>before you move</span>.</h2>
          <p class="login-hero-subtitle">
            Zero brokerage, verified roommates, and direct owner connections near KIET, Delhi-NCR, Bangalore, and top colleges.
          </p>
          <div class="login-perks-list">
            <div class="login-perk-item">
              <span class="perk-icon">🛡️</span>
              <div>
                <strong>100% Zero Brokerage</strong>
                <p>Never pay unnecessary agent fees</p>
              </div>
            </div>
            <div class="login-perk-item">
              <span class="perk-icon">⚡</span>
              <div>
                <strong>Direct Owner Chat</strong>
                <p>Connect instantly with verified landlords</p>
              </div>
            </div>
            <div class="login-perk-item">
              <span class="perk-icon">🎓</span>
              <div>
                <strong>Campus Centric</strong>
                <p>Curated walks to universities & metros</p>
              </div>
            </div>
          </div>
          <div class="login-hero-trust">
            <div class="trust-avatars">
              <span>👨‍🎓</span>
              <span>👩‍🎓</span>
              <span>👨‍💻</span>
              <span>👩‍💻</span>
            </div>
            <span id="loginMonthlyUsersText">Loading community activity...</span>
          </div>
        </div>
      </div>

      <!-- Right Form Card -->
      <div class="login-form-card">
        <div class="login-card-header">
          <div class="login-brand-tag">
            <div class="logo-icon-wrap sm">
              <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.2" fill="none">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
                <polyline points="9 22 9 12 15 12 15 22"></polyline>
              </svg>
            </div>
            <span>B4Umove Auth</span>
          </div>
          <span class="secure-badge">
            <svg viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="2.5" fill="none"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
            Supabase Auth
          </span>
        </div>

        <div class="login-segmented-tabs" role="tablist">
          <button class="seg-tab active" id="tabCustomerBtn" onclick="switchTab('customer')" role="tab" aria-selected="true">
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
            Property Seeker
          </button>
          <button class="seg-tab" id="tabOwnerBtn" onclick="switchTab('owner')" role="tab" aria-selected="false">
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>
            Property Owner
          </button>
          <button class="seg-tab" id="tabAdminBtn" onclick="switchTab('admin')" role="tab" aria-selected="false">
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>
            Admin
          </button>
        </div>

        ${pendingAuthAction?.message ? `
          <div id="authContextBanner" style="margin-bottom:14px; background:var(--accent-soft, rgba(99,102,241,0.1)); color:var(--text-main); border:1px solid var(--accent); padding:10px 12px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;">
            🔒 ${escapeHtml(pendingAuthAction.message)}
          </div>
        ` : ''}

        <div id="authInfoBanner" style="display:${authCallbackNotice ? 'block' : 'none'}; margin-bottom:14px; background:${authCallbackNotice?.type === 'error' ? 'var(--rose-bg)' : 'var(--emerald-bg)'}; color:${authCallbackNotice?.type === 'error' ? 'var(--rose)' : 'var(--emerald)'}; border:1px solid ${authCallbackNotice?.type === 'error' ? 'var(--rose)' : 'var(--emerald)'}; padding:10px 12px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;">
          ${authCallbackNotice ? escapeHtml(authCallbackNotice.message) : ''}
        </div>

        <!-- Property Seeker Login Form -->
        <form id="customerForm" class="modern-auth-form" onsubmit="handleLogin(event, 'customer')">
          <div class="auth-form-title-wrap">
            <h3 class="auth-heading">Property Seeker Login</h3>
            <p class="auth-subheading">Log in to view saved properties, enquiries & MoveFit matches.</p>
          </div>

          <div id="custErrorBox" style="display:none; background:var(--rose-bg); color:var(--rose); border:1px solid var(--rose); padding:10px 12px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;"></div>

          <div class="auth-field-group">
            <label for="custEmail">Email address</label>
            <div class="input-with-icon">
              <span class="field-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>
              </span>
              <input type="email" id="custEmail" required placeholder="Enter your email address" autocomplete="email">
            </div>
          </div>

          <div class="auth-field-group">
            <div class="label-with-action">
              <label for="custPassword">Password</label>
              <a href="javascript:void(0)" onclick="switchTab('forgot')" style="font-size:12.5px; color:var(--accent); font-weight:600;">Forgot Password?</a>
            </div>
            <div class="input-with-icon">
              <span class="field-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
              </span>
              <input type="password" id="custPassword" required placeholder="Enter your password" autocomplete="current-password">
              <button type="button" class="eye-toggle-btn" onclick="togglePasswordVisibility('custPassword', this)" title="Show/Hide Password" aria-label="Toggle password visibility">
                <svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                <svg class="eye-closed" style="display:none;" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>
              </button>
            </div>
          </div>

          <button class="auth-submit-btn" id="custSubmitBtn" type="submit">
            <span>Log In as Property Seeker</span>
            <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.2" fill="none"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
          </button>

          <div class="google-oauth-wrap" style="display:none;">
            <div class="auth-divider"><span>or</span></div>
            <button type="button" class="google-oauth-btn" onclick="handleGoogleAuth('student', 'custErrorBox', this)">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24z"/><path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/></svg>
              <span>Continue with Google</span>
            </button>
          </div>

          <div id="custResendWrap" style="display:none; margin-top:4px;">
            <button type="button" class="back-btn" id="custResendBtn" style="width:100%; justify-content:center; font-size:12.5px;" onclick="handleResendVerification('custEmail', 'custResendBtn')">
              Resend Verification Email
            </button>
          </div>

          <div class="auth-footer-prompt">
            <span>New to B4U Move?</span>
            <a href="javascript:void(0)" onclick="switchTab('signup')">Create an account</a>
          </div>
        </form>

        <!-- Property Owner Login Form -->
        <form id="ownerForm" class="modern-auth-form" style="display:none;" onsubmit="handleLogin(event, 'owner')">
          <div class="auth-form-title-wrap">
            <h3 class="auth-heading">Property Owner Login</h3>
            <p class="auth-subheading">Manage your property listings, photos, availability & seeker enquiries.</p>
          </div>

          <div id="ownerErrorBox" style="display:none; background:var(--rose-bg); color:var(--rose); border:1px solid var(--rose); padding:10px 12px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;"></div>

          <div class="auth-field-group">
            <label for="ownerEmail">Email address</label>
            <div class="input-with-icon">
              <span class="field-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>
              </span>
              <input type="email" id="ownerEmail" required placeholder="Enter your email address" autocomplete="email">
            </div>
          </div>

          <div class="auth-field-group">
            <div class="label-with-action">
              <label for="ownerPassword">Password</label>
              <a href="javascript:void(0)" onclick="switchTab('forgot')" style="font-size:12.5px; color:var(--accent); font-weight:600;">Forgot Password?</a>
            </div>
            <div class="input-with-icon">
              <span class="field-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
              </span>
              <input type="password" id="ownerPassword" required placeholder="Enter your password" autocomplete="current-password">
              <button type="button" class="eye-toggle-btn" onclick="togglePasswordVisibility('ownerPassword', this)" title="Show/Hide Password" aria-label="Toggle password visibility">
                <svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                <svg class="eye-closed" style="display:none;" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>
              </button>
            </div>
          </div>

          <button class="auth-submit-btn" id="ownerSubmitBtn" type="submit">
            <span>Log In as Property Owner</span>
            <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.2" fill="none"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
          </button>

          <div class="google-oauth-wrap" style="display:none;">
            <div class="auth-divider"><span>or</span></div>
            <button type="button" class="google-oauth-btn" onclick="handleGoogleAuth('owner', 'ownerErrorBox', this)">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24z"/><path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/></svg>
              <span>Continue with Google</span>
            </button>
          </div>

          <div id="ownerResendWrap" style="display:none; margin-top:4px;">
            <button type="button" class="back-btn" id="ownerResendBtn" style="width:100%; justify-content:center; font-size:12.5px;" onclick="handleResendVerification('ownerEmail', 'ownerResendBtn')">
              Resend Verification Email
            </button>
          </div>

          <div class="auth-footer-prompt">
            <span>New to B4U Move?</span>
            <a href="javascript:void(0)" onclick="switchTab('signup'); setSignupRole('owner');">Register as Property Owner</a>
          </div>
        </form>

        <!-- Admin Form -->
        <form id="adminForm" class="modern-auth-form" style="display:none;" onsubmit="handleLogin(event, 'admin')">
          <div class="auth-form-title-wrap">
            <h3 class="auth-heading">Admin Portal</h3>
            <p class="auth-subheading">Access property listing control, verification desk & client inquiries.</p>
          </div>

          <div class="admin-notice-pill">
            <span>Authorized administrators only</span>
          </div>

          <div id="adminErrorBox" style="display:none; background:var(--rose-bg); color:var(--rose); border:1px solid var(--rose); padding:10px 12px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;"></div>

          <div class="auth-field-group">
            <label for="adminEmail">Email address</label>
            <div class="input-with-icon">
              <span class="field-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
              </span>
              <input type="email" id="adminEmail" required placeholder="Enter your email address" autocomplete="email">
            </div>
          </div>

          <div class="auth-field-group">
            <div class="label-with-action">
              <label for="adminPassword">Security Key / Password</label>
              <a href="javascript:void(0)" onclick="switchTab('forgot')" style="font-size:12.5px; color:var(--accent); font-weight:600;">Forgot Password?</a>
            </div>
            <div class="input-with-icon">
              <span class="field-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
              </span>
              <input type="password" id="adminPassword" required placeholder="Enter admin password" autocomplete="current-password">
              <button type="button" class="eye-toggle-btn" onclick="togglePasswordVisibility('adminPassword', this)" title="Show/Hide Password" aria-label="Toggle password visibility">
                <svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                <svg class="eye-closed" style="display:none;" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>
              </button>
            </div>
          </div>

          <button class="auth-submit-btn admin-theme-btn" id="adminSubmitBtn" type="submit">
            <span>Unlock Admin Dashboard</span>
            <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.2" fill="none"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </button>

          <div class="auth-footer-prompt">
            <span>Looking for Student or Owner login?</span>
            <a href="javascript:void(0)" onclick="switchTab('customer')">Switch to Student / Tenant</a>
          </div>
        </form>

        <!-- Sign Up Form (Student or Property Owner ONLY) -->
        <form id="signupForm" class="modern-auth-form" style="display:none;" onsubmit="handleSignup(event)">
          <div class="auth-form-title-wrap">
            <h3 class="auth-heading">Choose how you want to use B4U Move</h3>
            <p class="auth-subheading">Register as a Student looking for stays or a Property Owner listing rooms.</p>
          </div>

          <div id="signupErrorBox" style="display:none; background:var(--rose-bg); color:var(--rose); border:1px solid var(--rose); padding:10px 12px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;"></div>

          <div class="auth-field-group">
            <label>Account Type</label>
            <input type="hidden" id="signupRole" value="student">
            <div class="login-segmented-tabs" style="margin-bottom:0;" role="radiogroup" aria-label="Account Type">
              <button type="button" class="seg-tab active" id="roleStudentBtn" onclick="setSignupRole('student')">
                🎓 I'm a Student
              </button>
              <button type="button" class="seg-tab" id="roleOwnerBtn" onclick="setSignupRole('owner')">
                🏠 I'm a Property Owner
              </button>
            </div>
          </div>

          <div class="auth-field-group">
            <label for="signupName">Full Name</label>
            <div class="input-with-icon">
              <span class="field-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
              </span>
              <input type="text" id="signupName" required placeholder="e.g., Aryan Tomar" autocomplete="name">
            </div>
          </div>

          <div class="auth-field-group">
            <label for="signupPhone">Phone (Optional)</label>
            <div class="input-with-icon">
              <span class="field-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>
              </span>
              <input type="tel" id="signupPhone" placeholder="10-digit mobile number" autocomplete="tel">
            </div>
          </div>

          <div class="auth-field-group">
            <label for="signupEmail">Email address</label>
            <div class="input-with-icon">
              <span class="field-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>
              </span>
              <input type="email" id="signupEmail" required placeholder="Enter your email address" autocomplete="email">
            </div>
          </div>

          <div class="auth-field-group">
            <label for="signupPassword">Password (min 8 characters)</label>
            <div class="input-with-icon">
              <span class="field-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
              </span>
              <input type="password" id="signupPassword" required minlength="8" placeholder="Create a strong password (min 8 chars)" autocomplete="new-password">
              <button type="button" class="eye-toggle-btn" onclick="togglePasswordVisibility('signupPassword', this)" title="Show/Hide Password" aria-label="Toggle password visibility">
                <svg class="eye-open" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                <svg class="eye-closed" style="display:none;" viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>
              </button>
            </div>
          </div>

          <button class="auth-submit-btn" id="signupSubmitBtn" type="submit">
            <span>Create Account</span>
            <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.2" fill="none"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </button>

          <div class="google-oauth-wrap" style="display:none;">
            <div class="auth-divider"><span>or</span></div>
            <button type="button" class="google-oauth-btn" onclick="handleGoogleAuth(document.getElementById('signupRole')?.value || 'student', 'signupErrorBox', this)">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24z"/><path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/></svg>
              <span>Continue with Google</span>
            </button>
          </div>

          <div id="signupPendingBox" style="display:none; background:var(--emerald-bg); color:var(--emerald); border:1px solid var(--emerald); padding:12px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;">
            <div id="signupPendingText">Account created. Please check your email and click the verification link before logging in.</div>
            <button type="button" class="back-btn" id="signupResendBtn" style="margin-top:10px; width:100%; justify-content:center; font-size:12.5px;" onclick="handleResendVerification('signupEmail', 'signupResendBtn')">
              Resend Verification Email
            </button>
          </div>

          <div class="auth-footer-prompt">
            <span>Already have an account?</span>
            <a href="javascript:void(0)" onclick="switchTab('customer')">Sign In</a>
          </div>
        </form>

        <!-- Forgot Password Form -->
        <form id="forgotForm" class="modern-auth-form" style="display:none;" onsubmit="handleForgotPassword(event)">
          <div class="auth-form-title-wrap">
            <h3 class="auth-heading">Reset Your Password</h3>
            <p class="auth-subheading">Enter your email address to receive a Supabase password recovery link.</p>
          </div>

          <div id="forgotStatusBox" style="display:none; padding:10px 12px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;"></div>

          <div class="auth-field-group">
            <label for="forgotEmail">Email address</label>
            <div class="input-with-icon">
              <span class="field-icon">✉️</span>
              <input type="email" id="forgotEmail" required placeholder="Enter your registered email address" autocomplete="email">
            </div>
          </div>

          <button class="auth-submit-btn" id="forgotSubmitBtn" type="submit">
            <span>Send Password Reset Link</span>
          </button>

          <div class="auth-footer-prompt">
            <span>Remembered your password?</span>
            <a href="javascript:void(0)" onclick="switchTab('customer')">Back to Login</a>
          </div>
        </form>

        <!-- Complete Password Reset Form (from Supabase recovery link) -->
        <form id="resetForm" class="modern-auth-form" style="display:none;" onsubmit="handleResetPassword(event)">
          <div class="auth-form-title-wrap">
            <h3 class="auth-heading">Set New Password 🔒</h3>
            <p class="auth-subheading">Choose a strong new password (at least 8 characters).</p>
          </div>

          <div id="resetStatusBox" style="display:none; padding:10px 12px; border-radius:var(--radius-sm); font-size:13px; font-weight:600;"></div>

          <div class="auth-field-group">
            <label for="resetPasswordInput">New Password</label>
            <div class="input-with-icon">
              <span class="field-icon">🔒</span>
              <input type="password" id="resetPasswordInput" required minlength="8" placeholder="Minimum 8 characters" autocomplete="new-password">
            </div>
          </div>

          <div class="auth-field-group">
            <label for="resetConfirmInput">Confirm New Password</label>
            <div class="input-with-icon">
              <span class="field-icon">🔒</span>
              <input type="password" id="resetConfirmInput" required minlength="8" placeholder="Re-enter new password" autocomplete="new-password">
            </div>
          </div>

          <button class="auth-submit-btn" id="resetSubmitBtn" type="submit">
            <span>Update Password</span>
          </button>

          <div class="auth-footer-prompt">
            <span>Need a new link?</span>
            <a href="javascript:void(0)" onclick="switchTab('forgot')">Request Reset Link</a>
          </div>
        </form>
      </div>
    </div>
  </section>`;
  loadLoginPublicStats();
  syncGoogleOAuthVisibility();
  if (loadPendingDeviceChallenge()) {
    showDeviceVerificationView();
  }
}

async function syncGoogleOAuthVisibility() {
  const wraps = document.querySelectorAll('.google-oauth-wrap');
  if (!wraps.length) return;
  try {
    const res = await fetch(`${API_BASE_URL}/auth/providers`);
    const data = await res.json().catch(() => ({}));
    const show = Boolean(res.ok && data.google === true);
    wraps.forEach((el) => {
      el.style.display = show ? 'block' : 'none';
    });
  } catch {
    wraps.forEach((el) => {
      el.style.display = 'none';
    });
  }
}

async function loadLoginPublicStats() {
  const usersEl = document.getElementById('loginMonthlyUsersText');
  const hubsEl = document.getElementById('loginVerifiedHubsBadge');
  try {
    const res = await fetch(`${API_BASE_URL}/public-stats`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (usersEl) usersEl.textContent = 'Trusted by Property Seekers & Owners';
      return;
    }
    const monthly = Number(data.monthlyUsers ?? 0);
    const verified = Number(data.verifiedListings ?? 0);
    if (usersEl) {
      usersEl.textContent = `Joined by ${monthly} ${monthly === 1 ? 'user' : 'users'} (Seekers & Owners) in the last 30 days`;
    }
    if (hubsEl) {
      if (verified > 0) {
        hubsEl.innerHTML = `<span class="pulse-dot"></span> ${verified} Verified ${verified === 1 ? 'Stay' : 'Stays'} Live`;
        hubsEl.style.display = 'inline-flex';
      } else {
        hubsEl.style.display = 'none';
      }
    }
  } catch {
    if (usersEl) usersEl.textContent = 'Trusted by Property Seekers & Owners';
  }
}

let authCallbackNotice = null;
let recoveryTokens = { accessToken: null, refreshToken: null };
let resendCooldownUntil = 0;

function switchTab(type) {
  const custBtn = document.getElementById('tabCustomerBtn');
  const ownerBtn = document.getElementById('tabOwnerBtn');
  const admBtn = document.getElementById('tabAdminBtn');
  const custForm = document.getElementById('customerForm');
  const ownerForm = document.getElementById('ownerForm');
  const admForm = document.getElementById('adminForm');
  const signupForm = document.getElementById('signupForm');
  const forgotForm = document.getElementById('forgotForm');
  const resetForm = document.getElementById('resetForm');

  if (custForm) custForm.style.display = type === 'customer' ? 'flex' : 'none';
  if (ownerForm) ownerForm.style.display = type === 'owner' ? 'flex' : 'none';
  if (admForm) admForm.style.display = type === 'admin' ? 'flex' : 'none';
  if (signupForm) signupForm.style.display = type === 'signup' ? 'flex' : 'none';
  if (forgotForm) forgotForm.style.display = type === 'forgot' ? 'flex' : 'none';
  if (resetForm) resetForm.style.display = type === 'reset' ? 'flex' : 'none';

  if (custBtn) {
    const active = type === 'customer';
    custBtn.classList.toggle('active', active);
    custBtn.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  if (ownerBtn) {
    const active = type === 'owner';
    ownerBtn.classList.toggle('active', active);
    ownerBtn.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  if (admBtn) {
    const active = type === 'admin';
    admBtn.classList.toggle('active', active);
    admBtn.setAttribute('aria-selected', active ? 'true' : 'false');
  }
}

function setSignupRole(role) {
  const safeRole = role === 'owner' ? 'owner' : 'student';
  const roleInput = document.getElementById('signupRole');
  const studentBtn = document.getElementById('roleStudentBtn');
  const ownerBtn = document.getElementById('roleOwnerBtn');
  if (roleInput) roleInput.value = safeRole;
  if (studentBtn) studentBtn.classList.toggle('active', safeRole === 'student');
  if (ownerBtn) ownerBtn.classList.toggle('active', safeRole === 'owner');
}

function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const eyeOpen = btn.querySelector('.eye-open');
  const eyeClosed = btn.querySelector('.eye-closed');

  if (input.type === 'password') {
    input.type = 'text';
    if (eyeOpen) eyeOpen.style.display = 'none';
    if (eyeClosed) eyeClosed.style.display = 'block';
  } else {
    input.type = 'password';
    if (eyeOpen) eyeOpen.style.display = 'block';
    if (eyeClosed) eyeClosed.style.display = 'none';
  }
}

async function handleLogin(e, tabType = 'customer') {
  e.preventDefault();
  const isAdminTab = tabType === 'admin';
  const isOwnerTab = tabType === 'owner';
  const expectedRole = isAdminTab ? 'admin' : isOwnerTab ? 'owner' : 'student';

  const emailEl = document.getElementById(
    isAdminTab ? 'adminEmail' : isOwnerTab ? 'ownerEmail' : 'custEmail'
  );
  const pwdEl = document.getElementById(
    isAdminTab ? 'adminPassword' : isOwnerTab ? 'ownerPassword' : 'custPassword'
  );
  const errEl = document.getElementById(
    isAdminTab ? 'adminErrorBox' : isOwnerTab ? 'ownerErrorBox' : 'custErrorBox'
  );
  const btn = document.getElementById(
    isAdminTab ? 'adminSubmitBtn' : isOwnerTab ? 'ownerSubmitBtn' : 'custSubmitBtn'
  );

  const email = emailEl ? emailEl.value.trim() : '';
  const password = pwdEl ? pwdEl.value : '';

  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }

  if (isAdminTab && email.toLowerCase() !== 'tomararyan86627@gmail.com') {
    const msg = 'Administrator login is restricted to the authorized administrator account.';
    if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
    showToast(msg, "🔒");
    return;
  }

  if (btn) btn.disabled = true;

  try {
    const loginRes = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, expectedRole }),
    });
    const loginData = await loginRes.json().catch(() => ({}));

    if (loginRes.status === 202 && loginData.requiresDeviceVerification) {
      clearAuthSession();
      const cooldownSec = Number(loginData.resendCooldownSeconds || 30);
      const otpExpiresAt =
        loginData.otpExpiresAt ||
        new Date(Date.now() + Number(loginData.otpExpiresInSeconds || 900) * 1000).toISOString();
      savePendingDeviceChallenge({
        email: loginData.email || email,
        expectedRole,
        maskedEmail: loginData.maskedEmail || email,
        deviceLabel: loginData.deviceLabel || 'This Browser',
        otpExpiresAt,
        resendCooldownUntil: Date.now() + cooldownSec * 1000,
      });
      showDeviceVerificationView();
      showToast(loginData.message || 'Check your email for the 6-digit verification code.', '🔐');
      return;
    }

    if (!loginRes.ok || !loginData.access_token) {
      clearAuthSession();
      const msg = loginData.error || 'Invalid email or password.';
      if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
      const resendWrap = document.getElementById(isOwnerTab ? 'ownerResendWrap' : 'custResendWrap');
      if (resendWrap) {
        resendWrap.style.display = !isAdminTab && loginData.code === 'EMAIL_NOT_VERIFIED' ? 'block' : 'none';
      }
      showToast(msg, "❌");
      return;
    }

    // Fetch authoritative database role via GET /api/auth/me
    const meRes = await fetch(`${API_BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${loginData.access_token}` },
    });
    const meData = await meRes.json().catch(() => ({}));

    if (!meRes.ok || !meData.user) {
      clearAuthSession();
      const msg = meData.error || 'Unable to verify user profile.';
      if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
      showToast(msg, "❌");
      return;
    }

    const actualRole = meData.user.role;
    const roleMismatch = actualRole !== expectedRole;

    // Enforce strict 3x3 tab-to-role matching without revealing the account's registered role
    if (roleMismatch) {
      clearAuthSession();
      const msg =
        'Unable to sign in with the selected account type. Please check your credentials or login option.';
      if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
      showToast(msg, "🔒");
      return;
    }

    authToken = loginData.access_token;
    currentUser = meData.user;
    localStorage.setItem('b4u_access_token', authToken);
    if (isStudentUser()) {
      await syncSeekerFavorites();
    }
    if (isAdminUser()) {
      await syncDeveloperAccess();
    } else {
      hasDeveloperAccess = false;
    }
    updateNav();
    showToast(`Welcome back, ${currentUser.full_name || formatRoleLabel(currentUser.role)}!`, "🔐");

    executePendingAuthAction();
  } catch {
    clearAuthSession();
    const msg = 'Cannot reach authentication server. Ensure the backend is running.';
    if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
    showToast(msg, "⚠️");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function formatCountdownMMSS(remainingMs) {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function showDeviceVerificationView() {
  const card = document.querySelector('.login-form-card');
  const challenge = loadPendingDeviceChallenge();
  if (!card || !challenge) return;

  const { maskedEmail, deviceLabel } = challenge;
  card.innerHTML = `
    <div class="device-verify-card">
      <div class="device-verify-head">
        <div class="device-verify-icon" aria-hidden="true">${b4uIcon('shield')}</div>
        <div>
          <h3 style="margin:0; font-size:19px; font-weight:600; color:var(--text-main);">Verify This Browser</h3>
          <p class="muted" style="font-size:13px; margin-top:4px;">
            We sent a 6-digit verification code to <strong>${escapeHtml(maskedEmail)}</strong> for <strong>${escapeHtml(deviceLabel)}</strong>.
          </p>
        </div>
      </div>

      <div class="profile-notice-banner pending" style="margin-top:0;">
        Open the email on your laptop or phone and enter the 6-digit code below to trust this browser for 7 days.
      </div>

      <div id="deviceOtpCountdown" style="font-size:13px; font-weight:600; color:var(--accent); font-variant-numeric:tabular-nums;" aria-live="polite">
        OTP expires in --:--
      </div>

      <div id="deviceOtpExpiredNote" style="display:none; background:var(--rose-bg); color:var(--rose); border:1px solid var(--rose); padding:10px 12px; border-radius:8px; font-size:13px; font-weight:500;">
        This verification code has expired and is no longer valid. Please request a new code below.
      </div>

      <div id="deviceVerifyErrorBox" style="display:none; background:var(--rose-bg); color:var(--rose); border:1px solid var(--rose); padding:10px 12px; border-radius:8px; font-size:13px; font-weight:500;"></div>

      <form id="deviceOtpForm" onsubmit="handleDeviceOtpSubmit(event)" style="display:grid; gap:12px;">
        <div class="auth-field-group" style="margin:0;">
          <label for="deviceOtpInput">Verification Code</label>
          <input type="text" id="deviceOtpInput" inputmode="numeric" pattern="[0-9]{6,8}" maxlength="8" required autocomplete="one-time-code" placeholder="Enter 6-digit code" oninput="this.value=this.value.replace(/[^0-9]/g,'')" style="text-align:center; font-size:20px; font-weight:700; letter-spacing:0.35em; padding:12px; width:100%; border:1px solid var(--border-subtle); border-radius:var(--radius-sm); background:var(--bg-main); color:var(--text-main);">
        </div>
        <button type="submit" class="auth-submit-btn" id="deviceOtpSubmitBtn">
          <span>Verify &amp; Trust Browser</span>
          <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.2" fill="none"><polyline points="20 6 9 17 4 12"></polyline></svg>
        </button>
      </form>

      <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:space-between; align-items:center;">
        <button type="button" class="back-btn" id="deviceResendBtn" style="font-size:12.5px;" onclick="handleResendDeviceOtp('deviceResendBtn')">Resend Verification Code</button>
        <button type="button" class="back-btn" style="font-size:12.5px;" onclick="clearPendingDeviceChallenge(); loginPage();">Back to Login</button>
      </div>
    </div>
  `;
  startDeviceExpiryTimer();
  startDeviceResendTimer();
}

function startDeviceExpiryTimer() {
  if (deviceExpiryTimerId) {
    clearInterval(deviceExpiryTimerId);
    deviceExpiryTimerId = null;
  }

  const updateExpiry = () => {
    const countdownEl = document.getElementById('deviceOtpCountdown');
    const expiredNoteEl = document.getElementById('deviceOtpExpiredNote');
    const otpInput = document.getElementById('deviceOtpInput');
    const submitBtn = document.getElementById('deviceOtpSubmitBtn');
    const challenge = loadPendingDeviceChallenge();

    if (!countdownEl || !challenge) {
      if (deviceExpiryTimerId) {
        clearInterval(deviceExpiryTimerId);
        deviceExpiryTimerId = null;
      }
      return;
    }

    const expiresMs = Date.parse(challenge.otpExpiresAt || '');
    const remainingMs = Number.isFinite(expiresMs) ? expiresMs - Date.now() : 0;

    if (remainingMs <= 0) {
      countdownEl.textContent = 'OTP expired';
      countdownEl.style.color = 'var(--rose)';
      if (expiredNoteEl) expiredNoteEl.style.display = 'block';
      if (otpInput) otpInput.disabled = true;
      if (submitBtn) submitBtn.disabled = true;
      if (deviceExpiryTimerId) {
        clearInterval(deviceExpiryTimerId);
        deviceExpiryTimerId = null;
      }
      return;
    }

    countdownEl.textContent = `OTP expires in ${formatCountdownMMSS(remainingMs)}`;
    countdownEl.style.color = remainingMs <= 60000 ? 'var(--rose)' : 'var(--accent)';
    if (expiredNoteEl) expiredNoteEl.style.display = 'none';
    if (otpInput && otpInput.disabled) otpInput.disabled = false;
    if (submitBtn && !submitBtn.dataset.submitting) submitBtn.disabled = false;
  };

  updateExpiry();
  deviceExpiryTimerId = setInterval(updateExpiry, 1000);
}

function startDeviceResendTimer(seconds = null) {
  if (deviceResendTimerId) {
    clearInterval(deviceResendTimerId);
    deviceResendTimerId = null;
  }
  const challenge = loadPendingDeviceChallenge();
  if (typeof seconds === 'number' && seconds > 0) {
    deviceResendCooldownUntil = Date.now() + seconds * 1000;
    if (challenge) {
      savePendingDeviceChallenge({ ...challenge, resendCooldownUntil: deviceResendCooldownUntil });
    }
  } else if (challenge && Number(challenge.resendCooldownUntil || 0) > 0) {
    deviceResendCooldownUntil = Number(challenge.resendCooldownUntil);
  }

  const updateBtn = () => {
    const btn = document.getElementById('deviceResendBtn');
    if (!btn) {
      if (deviceResendTimerId) {
        clearInterval(deviceResendTimerId);
        deviceResendTimerId = null;
      }
      return;
    }
    const remaining = Math.ceil((deviceResendCooldownUntil - Date.now()) / 1000);
    if (remaining > 0) {
      btn.disabled = true;
      btn.textContent = `Resend in ${remaining}s`;
    } else {
      btn.disabled = false;
      btn.textContent = 'Resend Verification Code';
      if (deviceResendTimerId) {
        clearInterval(deviceResendTimerId);
        deviceResendTimerId = null;
      }
    }
  };

  updateBtn();
  deviceResendTimerId = setInterval(updateBtn, 1000);
}

async function handleDeviceOtpSubmit(e) {
  e.preventDefault();
  const challenge = loadPendingDeviceChallenge();
  if (!challenge) {
    loginPage();
    return;
  }

  const otpInput = document.getElementById('deviceOtpInput');
  const errEl = document.getElementById('deviceVerifyErrorBox');
  const btn = document.getElementById('deviceOtpSubmitBtn');
  const otp_code = otpInput ? otpInput.value.trim() : '';

  const expiresMs = Date.parse(challenge.otpExpiresAt || '');
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    const msg = 'This verification code has expired. Please request a new verification code.';
    if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
    showToast(msg, '⏳');
    return;
  }

  if (!/^\d{6,8}$/.test(otp_code)) {
    const msg = 'Please enter the 6-digit verification code from your email.';
    if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
    return;
  }

  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
  if (btn) {
    btn.disabled = true;
    btn.dataset.submitting = '1';
    btn.innerHTML = '<span>Verifying...</span>';
  }

  try {
    const res = await fetch(`${API_BASE_URL}/auth/verify-device`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: challenge.email,
        otp_code,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token || !data.user) {
      const msg = data.error || 'Verification failed. Please check your code or sign in again.';
      if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
      showToast(msg, '❌');
      return;
    }

    if (data.user.role !== challenge.expectedRole) {
      clearAuthSession();
      const msg = 'Unable to sign in with the selected account type.';
      if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
      return;
    }

    clearPendingDeviceChallenge();
    authToken = data.access_token;
    currentUser = data.user;
    localStorage.setItem('b4u_access_token', authToken);
    if (isStudentUser()) {
      await syncSeekerFavorites();
    }
    if (isAdminUser()) {
      await syncDeveloperAccess();
    } else {
      hasDeveloperAccess = false;
    }
    updateNav();
    showToast('Device verified and trusted for 7 days.', '✅');
    executePendingAuthAction();
  } catch {
    if (errEl) { errEl.textContent = 'Could not reach authentication server.'; errEl.style.display = 'block'; }
  } finally {
    if (btn) {
      delete btn.dataset.submitting;
      btn.disabled = false;
      btn.innerHTML = '<span>Verify &amp; Trust Browser</span><svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2.2" fill="none"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    }
  }
}

async function handleResendDeviceOtp(btnId) {
  const challenge = loadPendingDeviceChallenge();
  if (!challenge) return;
  const now = Date.now();
  if (now < deviceResendCooldownUntil) {
    const secs = Math.ceil((deviceResendCooldownUntil - now) / 1000);
    showToast(`Please wait ${secs}s before requesting another email.`, '⏳');
    return;
  }
  const btn = document.getElementById(btnId);
  const errEl = document.getElementById('deviceVerifyErrorBox');
  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
  if (btn) btn.disabled = true;

  try {
    const res = await fetch(`${API_BASE_URL}/auth/resend-device-otp`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: challenge.email,
        emailRedirectTo: window.location.origin + '/',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.error || 'Unable to resend verification code.';
      if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
      showToast(msg, '❌');
      if (btn) btn.disabled = false;
      return;
    }
    const nextExpiresAt =
      data.otpExpiresAt ||
      new Date(Date.now() + Number(data.otpExpiresInSeconds || 900) * 1000).toISOString();
    const cooldownSec = Number(data.resendCooldownSeconds || 30);
    savePendingDeviceChallenge({
      ...challenge,
      otpExpiresAt: nextExpiresAt,
      resendCooldownUntil: Date.now() + cooldownSec * 1000,
    });
    startDeviceExpiryTimer();
    startDeviceResendTimer(cooldownSec);
    showToast(data.message || 'A new verification code has been sent.', '✅');
  } catch {
    showToast('Could not reach authentication server.', '⚠️');
    if (btn) btn.disabled = false;
  }
}

async function loadTrustedDevices(boxId) {
  const box = document.getElementById(boxId);
  if (!box || !authToken) return;
  box.innerHTML = `<div class="seeker-panel-card"><p class="muted" style="font-size:13px;">Loading trusted devices...</p></div>`;

  try {
    const res = await fetch(`${API_BASE_URL}/auth/devices`, {
      credentials: 'include',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      box.innerHTML = `<div class="seeker-panel-card"><p class="muted" style="font-size:13px;">${escapeHtml(data.error || 'Unable to load trusted devices.')}</p></div>`;
      return;
    }

    const devices = Array.isArray(data.devices) ? data.devices : [];
    const activeCount = devices.filter(d => !d.revoked_at && new Date(d.expires_at).getTime() > Date.now()).length;

    box.innerHTML = `
      <div class="seeker-panel-card">
        <div class="seeker-enquiry-head">
          <div>
            <div class="section-tag">Security</div>
            <h3 style="margin-top:2px;">Trusted Devices (${activeCount} active)</h3>
            <p class="muted" style="font-size:13px;">Verified browsers remain trusted for 7 days. Revoking a device requires email verification on next login.</p>
          </div>
          ${activeCount > 0 ? `<button type="button" class="back-btn" style="color:var(--rose); font-size:12.5px;" onclick="revokeAllTrustedDevices('${escapeAttr(boxId)}')">Revoke All Devices</button>` : ''}
        </div>
        ${devices.length ? `
          <div class="device-list">
            ${devices.map((d) => {
              const isRevoked = Boolean(d.revoked_at);
              const isExpired = !isRevoked && new Date(d.expires_at).getTime() <= Date.now();
              const statusText = isRevoked ? 'Revoked' : isExpired ? 'Trust Expired' : 'Trusted';
              const statusCls = isRevoked || isExpired ? 'rejected' : 'accepted';
              return `
                <div class="device-row">
                  <div>
                    <strong>${escapeHtml(d.device_label || 'Browser')}</strong>
                    <div class="device-row-meta">
                      Added: ${formatSeekerDate(d.created_at)} · Last used: ${formatSeekerDate(d.last_used_at)} · Expires: ${formatSeekerDate(d.expires_at)}
                    </div>
                  </div>
                  <div style="display:flex; align-items:center; gap:8px;">
                    <span class="status-pill ${statusCls}">${statusText}</span>
                    ${!isRevoked && !isExpired ? `<button type="button" class="back-btn" style="padding:5px 10px; font-size:12px; color:var(--rose);" onclick="revokeTrustedDevice('${escapeAttr(d.id)}', '${escapeAttr(boxId)}')">Revoke</button>` : ''}
                  </div>
                </div>`;
            }).join('')}
          </div>
        ` : `<p class="muted" style="margin-top:12px; font-size:13px;">No trusted devices recorded yet.</p>`}
      </div>
    `;
  } catch {
    box.innerHTML = `<div class="seeker-panel-card"><p class="muted" style="font-size:13px;">Could not reach server to load trusted devices.</p></div>`;
  }
}

async function revokeTrustedDevice(deviceId, boxId) {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/devices/${encodeURIComponent(deviceId)}/revoke`, {
      method: 'POST',
      credentials: 'include',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to revoke device.', '❌');
      return;
    }
    showToast('Trusted device revoked.', '✅');
    await loadTrustedDevices(boxId);
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function revokeAllTrustedDevices(boxId) {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/devices/revoke-all`, {
      method: 'POST',
      credentials: 'include',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to revoke devices.', '❌');
      return;
    }
    showToast('All trusted devices revoked.', '✅');
    await loadTrustedDevices(boxId);
  } catch {
    showToast('Could not connect to server.', '⚠️');
  }
}

async function handleSignup(e) {
  e.preventDefault();
  const nameEl = document.getElementById('signupName');
  const phoneEl = document.getElementById('signupPhone');
  const emailEl = document.getElementById('signupEmail');
  const pwdEl = document.getElementById('signupPassword');
  const roleEl = document.getElementById('signupRole');
  const errEl = document.getElementById('signupErrorBox');
  const btn = document.getElementById('signupSubmitBtn');

  const full_name = nameEl ? nameEl.value.trim() : '';
  const phone = phoneEl ? phoneEl.value.trim() : '';
  const email = emailEl ? emailEl.value.trim() : '';
  const password = pwdEl ? pwdEl.value : '';
  const role = roleEl && roleEl.value === 'owner' ? 'owner' : 'student';

  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
  if (btn) btn.disabled = true;

  try {
    const res = await fetch(`${API_BASE_URL}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ full_name, phone, email, password, role }),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const msg = data.error || 'Unable to create account.';
      if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
      showToast(msg, "❌");
      return;
    }

    if (data.requiresEmailConfirmation || !data.access_token || !data.user) {
      clearAuthSession();
      const pendingBox = document.getElementById('signupPendingBox');
      const pendingText = document.getElementById('signupPendingText');
      if (pendingText) {
        pendingText.textContent = data.message || 'Account created. Please check your email and verify your address before logging in.';
      }
      if (pendingBox) pendingBox.style.display = 'block';
      showToast('Please verify your email address before logging in.', '📧');
      return;
    }

    authToken = data.access_token;
    currentUser = data.user;
    localStorage.setItem('b4u_access_token', authToken);
    if (isStudentUser()) {
      await syncSeekerFavorites();
    }
    updateNav();
    showToast(`Account created as ${formatRoleLabel(currentUser.role)}! Welcome to B4Umove.`, "🎉");
    executePendingAuthAction();
  } catch {
    const msg = 'Cannot reach authentication server. Ensure the backend is running.';
    if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
    showToast(msg, "⚠️");
  } finally {
    if (btn) btn.disabled = false;
  }
}

// --- Contact Page ---
function contactPage() {
  const canSubmitSupport = isLoggedIn() && (isStudentUser() || isOwnerUser());
  document.getElementById("app").innerHTML = `
  <section class="section" style="max-width:720px; margin:0 auto;">
    <div class="section-header-modern" style="text-align:center; display:block;">
      <div class="section-tag">Developer Support</div>
      <h2 class="section-title">Contact B4U Move Support</h2>
      <p class="section-subtitle">Need help with your stay search, property listing, or account?</p>
    </div>

    ${canSubmitSupport ? `
      <form class="filter-bar-modern" onsubmit="submitQuery(event)" style="display:grid; gap:16px;">
        <div class="form-grid-2">
          <div class="filter-control">
            <label for="querySubject">Subject *</label>
            <input id="querySubject" required maxlength="160" placeholder="e.g. Question about visit booking or listing">
          </div>
          <div class="filter-control">
            <label for="queryPhone">Phone Number (Optional)</label>
            <input id="queryPhone" type="tel" value="${escapeAttr(currentUser?.phone || '')}" placeholder="+91 98765 43210">
          </div>
        </div>
        <div class="filter-control">
          <label for="queryMessage">Your Message *</label>
          <textarea id="queryMessage" required maxlength="4000" placeholder="Describe your question or issue..." rows="4" style="width:100%; padding:12px; border:1px solid var(--border-subtle); border-radius:var(--radius-md); background:var(--bg-main); color:var(--text-main); font-family:inherit;"></textarea>
        </div>
        <button class="action-btn-primary" type="submit">Submit Support Ticket</button>
      </form>
    ` : `
      <div class="seeker-panel-card" style="text-align:center; padding:36px 24px;">
        <div style="font-size:38px; margin-bottom:10px;">🛟</div>
        <h3>Sign in to Contact Developer Support</h3>
        <p class="muted" style="font-size:14px; margin-top:6px;">Support tickets are linked to your verified Property Seeker or Property Owner account so you can track replies securely.</p>
        <div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap; margin-top:18px;">
          <button class="action-btn-primary" onclick="showPage('login')">Go to Login</button>
          ${isAdminUser() ? `<button class="p-detail-btn" onclick="adminActiveTab='support'; showPage('dashboard')">Open Support Inbox</button>` : ''}
        </div>
      </div>
    `}
  </section>`;
}

async function submitQuery(e) {
  e.preventDefault();
  if (!isLoggedIn() || (!isStudentUser() && !isOwnerUser()) || !authToken) {
    showToast("Please log in as a Property Seeker or Property Owner to submit a support ticket.", "🔒");
    showPage('login');
    return;
  }

  const subject = document.getElementById('querySubject')?.value.trim() || '';
  const sender_phone = document.getElementById('queryPhone')?.value.trim() || null;
  const message = document.getElementById('queryMessage')?.value.trim() || '';

  try {
    const res = await fetch(`${API_BASE_URL}/support`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ subject, sender_phone, message }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || "Unable to submit support ticket.", "❌");
      return;
    }
    showToast("Support ticket submitted! Track replies in your Dashboard Support tab.", "📩");
    e.target.reset();
  } catch {
    showToast("Could not reach server to submit support ticket.", "⚠️");
  }
}

function handleNewsletter(e) {
  e.preventDefault();
  const el = document.getElementById('newsletterEmail');
  if (el) {
    showToast(`Subscribed ${el.value} to student stay alerts!`, "🎉");
    el.value = "";
  }
}

// --- Toast Notification Engine ---
function showToast(msg, icon = "✨") {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast-msg';
  toast.innerHTML = `<span>${icon}</span><span>${msg}</span>`;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => toast.remove(), 350);
  }, 3200);
}

// --- Theme Management ---
function initTheme() {
  const savedTheme = localStorage.getItem('b4u_theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
}

function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute('data-theme');
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';

  // Trigger smooth transition class
  document.body.classList.add('theme-transitioning');

  // Trigger 360° spin on theme toggle buttons
  document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
    btn.classList.add('theme-switching');
  });

  document.documentElement.setAttribute('data-theme', newTheme);
  localStorage.setItem('b4u_theme', newTheme);
  showToast(`Switched to ${newTheme} mode`, newTheme === 'dark' ? '🌙' : '☀️');

  setTimeout(() => {
    document.body.classList.remove('theme-transitioning');
    document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
      btn.classList.remove('theme-switching');
    });
  }, 500);
}

// --- Live Animations Engine (Cursor Aura & Button Ripples) ---
function initLiveAnimations() {
  // 1. Dynamic Cursor Spotlight Glow
  const glow = document.getElementById('cursorGlow');
  if (glow && window.matchMedia('(pointer: fine)').matches) {
    let mouseX = window.innerWidth / 2;
    let mouseY = window.innerHeight / 2;
    let currentX = mouseX;
    let currentY = mouseY;
    let isMoving = false;

    window.addEventListener('pointermove', (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
      if (!isMoving) {
        glow.style.opacity = '1';
        isMoving = true;
      }
    });

    document.addEventListener('mouseleave', () => {
      glow.style.opacity = '0';
      isMoving = false;
    });

    // Smooth RAF interpolation for cursor aura
    function animateCursorAura() {
      currentX += (mouseX - currentX) * 0.15;
      currentY += (mouseY - currentY) * 0.15;
      glow.style.left = `${currentX}px`;
      glow.style.top = `${currentY}px`;
      requestAnimationFrame(animateCursorAura);
    }
    requestAnimationFrame(animateCursorAura);
  }

  // 2. Global Button Liquid Ripple Wave
  document.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest(
      'button, .cta-pill-btn, .action-btn-primary, .action-btn-outline, .action-btn-share, .p-detail-btn, .card-icon-btn, .icon-btn, .back-btn, .amenity-chip, .tab, .search-tab'
    );
    if (!btn) return;

    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const x = e.clientX - rect.left - size / 2;
    const y = e.clientY - rect.top - size / 2;

    const ripple = document.createElement('span');
    ripple.className = 'ripple-wave';
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;

    btn.appendChild(ripple);
    setTimeout(() => ripple.remove(), 650);
  });
}

// --- Scroll Utilities ---
function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Navbar scroll shadow
window.addEventListener('scroll', () => {
  const nav = document.getElementById('mainNavbar');
  if (nav) {
    if (window.scrollY > 30) nav.classList.add('scrolled');
    else nav.classList.remove('scrolled');
  }

  // Parallax on background particles
  const particles = document.querySelector('.bg-particles');
  if (particles) {
    particles.style.transform = `translateY(${window.scrollY * 0.2}px)`;
  }
});

// ==========================================================================
// B4U Accommodation Assistant — Backend-Enforced AI & Offline Fallback
// ==========================================================================

let isAiDrawerOpen = false;
let isAiGenerating = false;
let aiConversationHistory = [];
const AI_MAX_PROMPT_CHARS = 500;
const AI_MAX_CONTEXT_TURNS = 10;

function canUseAiAssistant() {
  return Boolean(isLoggedIn() && currentUser && currentUser.email_verified === true);
}

function updateAiCharCounter() {
  const input = document.getElementById('aiUserInput');
  const countEl = document.getElementById('aiCharCount');
  if (!input || !countEl) return;
  const len = input.value.length;
  countEl.textContent = `${len} / ${AI_MAX_PROMPT_CHARS}`;
  countEl.classList.toggle('near-limit', len >= 450);
}

function updateAiQuotaDisplay(usage) {
  const badge = document.getElementById('aiQuotaBadge');
  if (!badge || !usage) return;
  const remaining = Number(usage.remainingToday ?? 0);
  const limit = Number(usage.dailyLimit ?? 10);
  badge.textContent = `${remaining} / ${limit} requests left today`;
}

function showAiNotice(message, isError = true) {
  const banner = document.getElementById('aiNoticeBanner');
  if (!banner) return;
  if (!message) {
    banner.style.display = 'none';
    banner.textContent = '';
    return;
  }
  banner.className = `ai-notice-banner ${isError ? '' : 'info'}`;
  banner.textContent = message;
  banner.style.display = 'block';
}

async function refreshAiStatus() {
  if (!canUseAiAssistant() || !authToken) return;
  try {
    const res = await fetch(`${API_BASE_URL}/ai/status`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.usage) {
      updateAiQuotaDisplay(data.usage);
      if (data.usage.remainingToday <= 0) {
        showAiNotice(`Daily limit of ${data.usage.dailyLimit} requests reached. Your quota resets tomorrow (IST).`, true);
      }
    }
  } catch {
    // Keep existing UI state if status check fails
  }
}

function toggleAiDrawer() {
  if (!canUseAiAssistant()) {
    isAiDrawerOpen = false;
    const d = document.getElementById('aiDrawer');
    if (d) {
      d.classList.remove('open');
      d.setAttribute('aria-hidden', 'true');
    }
    requireAuthForAction({
      type: 'ai',
      message: 'Please log in with a verified account to use the B4U Accommodation Assistant.',
    });
    return;
  }

  const drawer = document.getElementById('aiDrawer');
  const fab = document.getElementById('aiFabBtn');
  if (!drawer) return;

  isAiDrawerOpen = !isAiDrawerOpen;
  if (isAiDrawerOpen) {
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    if (fab) fab.classList.add('active');
    updateAiCharCounter();
    refreshAiStatus();
    setTimeout(() => {
      const input = document.getElementById('aiUserInput');
      if (input) input.focus();
    }, 250);
  } else {
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    if (fab) fab.classList.remove('active');
  }
}

function resetAiChat() {
  aiConversationHistory = [];
  showAiNotice('');
  const container = document.getElementById('aiMessagesContainer');
  if (!container) return;
  container.innerHTML = `
    <div class="ai-empty-state" id="aiEmptyState">
      <p class="ai-empty-title">Ask about B4U Move stays and student relocation</p>
      <p class="ai-empty-desc">I can help you discover approved PGs, hostels, or flats, compare options, plan rent budgets, and prepare visit or moving checklists.</p>
      <div class="ai-quick-prompts">
        <button type="button" class="ai-prompt-chip" onclick="askAiPrompt('Find a PG under ₹8,000 in Ghaziabad.')">Find a PG under ₹8,000 in Ghaziabad</button>
        <button type="button" class="ai-prompt-chip" onclick="askAiPrompt('Compare two available properties.')">Compare two available properties</button>
        <button type="button" class="ai-prompt-chip" onclick="askAiPrompt('What should I check before booking a PG?')">What should I check before booking a PG?</button>
        <button type="button" class="ai-prompt-chip" onclick="askAiPrompt('Help me plan my monthly accommodation budget.')">Help me plan my monthly accommodation budget</button>
        <button type="button" class="ai-prompt-chip" onclick="askAiPrompt('PG vs shared flat: which is better?')">PG vs shared flat: which is better?</button>
        <button type="button" class="ai-prompt-chip" onclick="askAiPrompt('What should I carry when moving into a PG?')">What should I carry when moving into a PG?</button>
      </div>
    </div>`;
}

function askAiPrompt(promptText) {
  if (!canUseAiAssistant()) {
    requireAuthForAction({
      type: 'ai',
      message: 'Please log in with a verified account to use the B4U Accommodation Assistant.',
    });
    return;
  }
  const input = document.getElementById('aiUserInput');
  if (input) {
    input.value = String(promptText || '').slice(0, AI_MAX_PROMPT_CHARS);
    updateAiCharCounter();
    handleAiSubmit(new Event('submit'));
  }
}

async function handleAiSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (!canUseAiAssistant()) {
    requireAuthForAction({
      type: 'ai',
      message: 'Please log in with a verified account to use the B4U Accommodation Assistant.',
    });
    return;
  }
  if (isAiGenerating) return;

  const input = document.getElementById('aiUserInput');
  const sendBtn = document.getElementById('aiSendBtn');
  if (!input) return;

  const userText = input.value.trim();
  if (!userText) {
    showAiNotice('Please enter a question about student accommodation or B4U Move.', true);
    return;
  }
  if (userText.length > AI_MAX_PROMPT_CHARS) {
    showAiNotice(`Message must be ${AI_MAX_PROMPT_CHARS} characters or fewer (${userText.length}/${AI_MAX_PROMPT_CHARS}).`, true);
    return;
  }

  showAiNotice('');
  const emptyState = document.getElementById('aiEmptyState');
  if (emptyState) emptyState.remove();

  appendAiMessage(userText, 'user');
  input.value = '';
  updateAiCharCounter();

  isAiGenerating = true;
  if (sendBtn) sendBtn.disabled = true;
  const typingEl = showAiTypingIndicator();

  try {
    const res = await fetch(`${API_BASE_URL}/ai/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        prompt: userText,
        history: aiConversationHistory.slice(-AI_MAX_CONTEXT_TURNS),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (typingEl) typingEl.remove();

    if (data.usage) {
      updateAiQuotaDisplay(data.usage);
    }

    if (!res.ok) {
      const errMsg = data.error || 'Unable to process your request right now.';
      showAiNotice(errMsg, true);
      return;
    }

    const replyText = data.reply || 'No response received.';
    aiConversationHistory = [
      ...aiConversationHistory,
      { role: 'user', content: userText },
      { role: 'assistant', content: replyText },
    ].slice(-AI_MAX_CONTEXT_TURNS);

    appendAiMessage(replyText, 'bot', Array.isArray(data.matchedProperties) ? data.matchedProperties : []);
  } catch {
    if (typingEl) typingEl.remove();
    showAiNotice('Could not reach the B4U Move AI service. Please check your connection and try again.', true);
  } finally {
    isAiGenerating = false;
    if (sendBtn) sendBtn.disabled = false;
  }
}

function appendAiMessage(textContent, sender, matchedProperties = []) {
  const container = document.getElementById('aiMessagesContainer');
  if (!container) return;

  const msgDiv = document.createElement('div');
  msgDiv.className = `ai-msg ai-msg-${sender}`;

  if (sender === 'bot') {
    let cardsHtml = '';
    if (matchedProperties.length) {
      cardsHtml = `<div class="ai-recom-list" style="margin-top:10px;">` + matchedProperties.map((p) => {
        const badgeLabel = p.is_verified ? 'Verified' : 'Approved (unverified)';
        return `
          <div class="ai-stay-chip">
            <div class="ai-stay-info">
              <strong>${escapeHtml(p.name)}</strong>
              <span class="ai-stay-meta">${escapeHtml(p.location || p.city || '')} · <strong>₹${Number(p.price || 0).toLocaleString('en-IN')}/mo</strong></span>
              <span class="ai-stay-badges">${escapeHtml(p.type || '')} · ${escapeHtml(p.gender || 'Any')} · ${escapeHtml(badgeLabel)}</span>
              <button type="button" class="ai-view-btn" onclick="toggleAiDrawer(); showDetailModal('${escapeAttr(p.id)}');">View Details →</button>
            </div>
          </div>`;
      }).join('') + `</div>`;
    }

    msgDiv.innerHTML = `
      <div class="ai-msg-avatar" aria-hidden="true">${b4uIcon('home')}</div>
      <div class="ai-msg-bubble">${formatAiText(escapeHtml(textContent))}${cardsHtml}</div>
    `;
  } else {
    msgDiv.innerHTML = `
      <div class="ai-msg-bubble">${escapeHtml(textContent)}</div>
      <div class="ai-msg-avatar" aria-hidden="true">${b4uIcon('user')}</div>
    `;
  }

  container.appendChild(msgDiv);
  container.scrollTop = container.scrollHeight;
}

function showAiTypingIndicator() {
  const container = document.getElementById('aiMessagesContainer');
  if (!container) return null;

  const typingDiv = document.createElement('div');
  typingDiv.className = 'ai-msg ai-msg-bot ai-typing-indicator';
  typingDiv.innerHTML = `
    <div class="ai-msg-avatar" aria-hidden="true">${b4uIcon('home')}</div>
    <div class="ai-msg-bubble">
      <div class="typing-dots">
        <span></span><span></span><span></span>
      </div>
    </div>
  `;
  container.appendChild(typingDiv);
  container.scrollTop = container.scrollHeight;
  return typingDiv;
}

function escapeHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatAiText(escapedText) {
  return String(escapedText || '')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n\n/g, '<br><br>')
    .replace(/\n/g, '<br>');
}

// --- AI Listing Description Generator (Admin-Only, Backend-Enforced) ---
async function generateAiListingDesc(evt) {
  if (!isAdminUser()) {
    showToast('Listing description generation is restricted to Admin accounts.', '🔒');
    return;
  }

  const nameInput = document.getElementById("listingName");
  const typeInput = document.getElementById("listingType");
  const cityInput = document.getElementById("listingCity");
  const locInput = document.getElementById("listingLocation");
  const priceInput = document.getElementById("listingPrice");
  const genderInput = document.getElementById("listingGender");
  const descArea = document.getElementById("listingDesc");
  const amenInput = document.getElementById("listingAmenities");

  const name = nameInput ? nameInput.value.trim() : "";
  const type = typeInput ? typeInput.value : "PG";
  const city = cityInput ? cityInput.value.trim() : "Delhi-NCR";
  const location = locInput ? locInput.value.trim() : "Near Campus";
  const price = priceInput && priceInput.value ? priceInput.value : "7,000";
  const gender = genderInput ? genderInput.value : "Students";

  if (!descArea) return;

  const btn = evt?.currentTarget || document.querySelector('.ai-sparkle-pill-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Generating...';
  }

  try {
    const res = await fetch(`${API_BASE_URL}/ai/listing-description`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ name, type, city, location, price, gender }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to generate description.', '❌');
      return;
    }

    descArea.value = data.description || '';
    if (amenInput && !amenInput.value && data.suggestedAmenities) {
      amenInput.value = data.suggestedAmenities;
    }
    showToast('Listing description generated.', '✅');
  } catch {
    descArea.value = `Well-maintained ${type} situated at ${location}, ${city} for ${gender}. Includes essential student facilities and convenient access to nearby colleges and transit.`;
    showToast('Generated fallback description.', '✅');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Auto-Write with AI';
    }
  }
}

function showDetailModal(id) {
  details(id);
}

async function handleResendVerification(emailInputId, btnId) {
  const email = document.getElementById(emailInputId)?.value.trim() || '';
  const btn = document.getElementById(btnId);
  if (!email) {
    showToast('Please enter your email address first.', '⚠️');
    return;
  }
  const now = Date.now();
  if (now < resendCooldownUntil) {
    const secs = Math.ceil((resendCooldownUntil - now) / 1000);
    showToast(`Please wait ${secs}s before requesting another email.`, '⏳');
    return;
  }

  if (btn) btn.disabled = true;
  try {
    const res = await fetch(`${API_BASE_URL}/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, emailRedirectTo: window.location.origin + '/' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Unable to resend verification email.', '❌');
      return;
    }
    resendCooldownUntil = Date.now() + 45000;
    showToast(data.message || 'If an unverified account exists, a verification link has been sent.', '📧');
  } catch {
    showToast('Could not reach authentication server.', '⚠️');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleForgotPassword(e) {
  e.preventDefault();
  const email = document.getElementById('forgotEmail')?.value.trim() || '';
  const box = document.getElementById('forgotStatusBox');
  const btn = document.getElementById('forgotSubmitBtn');
  if (box) { box.style.display = 'none'; box.textContent = ''; }
  if (btn) btn.disabled = true;

  try {
    const res = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, redirectTo: window.location.origin + '/' }),
    });
    const data = await res.json().catch(() => ({}));
    if (box) {
      box.style.display = 'block';
      box.style.background = res.ok ? 'var(--emerald-bg)' : 'var(--rose-bg)';
      box.style.color = res.ok ? 'var(--emerald)' : 'var(--rose)';
      box.style.border = `1px solid ${res.ok ? 'var(--emerald)' : 'var(--rose)'}`;
      box.textContent = data.message || data.error || 'Request processed.';
    }
    showToast(data.message || data.error || 'Reset link requested.', res.ok ? '📧' : '❌');
  } catch {
    showToast('Could not reach authentication server.', '⚠️');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleResetPassword(e) {
  e.preventDefault();
  const password = document.getElementById('resetPasswordInput')?.value || '';
  const confirm_password = document.getElementById('resetConfirmInput')?.value || '';
  const box = document.getElementById('resetStatusBox');
  const btn = document.getElementById('resetSubmitBtn');
  if (box) { box.style.display = 'none'; box.textContent = ''; }

  if (password.length < 8) {
    if (box) {
      box.style.display = 'block';
      box.style.background = 'var(--rose-bg)';
      box.style.color = 'var(--rose)';
      box.style.border = '1px solid var(--rose)';
      box.textContent = 'Password must be at least 8 characters long.';
    }
    return;
  }
  if (password !== confirm_password) {
    if (box) {
      box.style.display = 'block';
      box.style.background = 'var(--rose-bg)';
      box.style.color = 'var(--rose)';
      box.style.border = '1px solid var(--rose)';
      box.textContent = 'Passwords do not match.';
    }
    return;
  }

  if (btn) btn.disabled = true;
  try {
    const res = await fetch(`${API_BASE_URL}/auth/reset-password`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        access_token: recoveryTokens.accessToken,
        refresh_token: recoveryTokens.refreshToken,
        password,
        confirm_password,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (box) {
        box.style.display = 'block';
        box.style.background = 'var(--rose-bg)';
        box.style.color = 'var(--rose)';
        box.style.border = '1px solid var(--rose)';
        box.textContent = data.error || 'Unable to reset password.';
      }
      showToast(data.error || 'Unable to reset password.', '❌');
      return;
    }
    recoveryTokens = { accessToken: null, refreshToken: null };
    authCallbackNotice = {
      type: 'success',
      message: data.message || 'Password updated! Please sign in with your new password.',
    };
    showToast('Password updated! Please sign in.', '✅');
    loginPage();
    switchTab('customer');
  } catch {
    showToast('Could not reach authentication server.', '⚠️');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// Initial boot - Handle Supabase auth callbacks (#access_token / #error) & restore session
async function handleGoogleAuth(intendedRole, errBoxId, btnEl) {
  const errEl = document.getElementById(errBoxId || 'custErrorBox');
  if (errEl) {
    errEl.style.display = 'none';
    errEl.innerText = '';
  }

  const normalizedRole = intendedRole === 'owner' ? 'owner' : 'student';
  const originalHtml = btnEl ? btnEl.innerHTML : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.innerHTML = '<span>Connecting to Google...</span>';
  }

  try {
    const redirectTo = window.location.origin + window.location.pathname;
    const res = await fetch(`${API_BASE_URL}/auth/oauth/google`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: normalizedRole, redirectTo }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) {
      if (errEl) {
        errEl.innerText =
          data.error ||
          'Google Sign-In is not enabled yet in Supabase Auth. Please use email and password or enable the Google provider.';
        errEl.style.display = 'block';
      }
      return;
    }
    try {
      sessionStorage.setItem(
        'b4u_oauth_pending',
        JSON.stringify({ flow: 'google', intendedRole: normalizedRole, ts: Date.now() })
      );
    } catch {
      // Ignore storage errors
    }
    window.location.href = data.url;
  } catch {
    if (errEl) {
      errEl.innerText = 'Cannot reach auth server. Please ensure the backend server is running.';
      errEl.style.display = 'block';
    }
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.innerHTML = originalHtml;
    }
  }
}

async function restoreSession() {
  let pendingOAuth = null;
  try {
    const rawPendingOAuth = sessionStorage.getItem('b4u_oauth_pending');
    if (rawPendingOAuth) {
      const parsedOAuth = JSON.parse(rawPendingOAuth);
      if (parsedOAuth && Date.now() - Number(parsedOAuth.ts || 0) < 15 * 60 * 1000) {
        pendingOAuth = parsedOAuth;
      }
      sessionStorage.removeItem('b4u_oauth_pending');
    }
  } catch {
    pendingOAuth = null;
  }

  const sp = new URLSearchParams(window.location.search || '');
  const rawHash = window.location.hash || '';
  const hpPreview = rawHash.length > 1 ? new URLSearchParams(rawHash.slice(1)) : null;
  const oauthFlow =
    sp.get('oauth_flow') ||
    pendingOAuth?.flow ||
    (hpPreview?.get('provider_token') ? 'google' : '');
  const intendedRole = sp.get('intended_role') || pendingOAuth?.intendedRole || 'student';
  const queryError = sp.get('error') || sp.get('error_code');
  const queryErrorDesc = sp.get('error_description');

  if (queryError && rawHash.length <= 1) {
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch {
      // Ignore history API restrictions
    }
    clearAuthSession();
    authCallbackNotice = {
      type: 'error',
      message:
        (queryErrorDesc && queryErrorDesc.replace(/\+/g, ' ')) ||
        'Google Sign-In could not be completed. Please try again.',
    };
    loginPage();
    return;
  }

  if (rawHash.length > 1) {
    const hp = new URLSearchParams(rawHash.slice(1));
    const cbError = hp.get('error') || hp.get('error_code');
    const cbToken = hp.get('access_token');
    const cbRefresh = hp.get('refresh_token') || '';
    const cbType = hp.get('type') || '';

    if (cbError || cbToken) {
      try {
        window.history.replaceState(
          null,
          '',
          window.location.pathname + (oauthFlow ? '' : window.location.search)
        );
      } catch {
        // Ignore history API restrictions
      }
    }

    if (cbError) {
      clearAuthSession();
      authCallbackNotice = {
        type: 'error',
        message:
          hp.get('error_description')?.replace(/\+/g, ' ') ||
          'This verification or recovery link is invalid or has expired. Please request a new one.',
      };
      loginPage();
      return;
    }

    if (cbToken && cbType === 'recovery') {
      clearAuthSession();
      recoveryTokens = { accessToken: cbToken, refreshToken: cbRefresh };
      authCallbackNotice = null;
      loginPage();
      switchTab('reset');
      return;
    }

    if (cbToken && oauthFlow === 'google') {
      clearAuthSession();
      try {
        const gRes = await fetch(`${API_BASE_URL}/auth/oauth/complete`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            access_token: cbToken,
            refresh_token: cbRefresh || null,
            intended_role: intendedRole,
          }),
        });
        const gData = await gRes.json().catch(() => ({}));

        if (gRes.status === 202 && gData.requiresDeviceVerification) {
          const cooldownSec = Number(gData.resendCooldownSeconds || 30);
          const otpExpiresAt =
            gData.otpExpiresAt ||
            new Date(Date.now() + Number(gData.otpExpiresInSeconds || 900) * 1000).toISOString();
          savePendingDeviceChallenge({
            email: gData.email || '',
            expectedRole: gData.role || intendedRole,
            maskedEmail: gData.maskedEmail || 'your email',
            deviceLabel: gData.deviceLabel || 'This Browser',
            otpExpiresAt,
            resendCooldownUntil: Date.now() + cooldownSec * 1000,
          });
          loginPage();
          showDeviceVerificationView();
          return;
        }

        if (!gRes.ok || !gData.access_token || !gData.user) {
          authCallbackNotice = {
            type: 'error',
            message: gData.error || 'Google Sign-In could not be completed. Please try again.',
          };
          loginPage();
          return;
        }

        authToken = gData.access_token;
        currentUser = gData.user;
        localStorage.setItem('b4u_access_token', authToken);
        authCallbackNotice = {
          type: 'success',
          message: gData.message || 'Signed in with Google on this trusted device.',
        };
      } catch {
        authCallbackNotice = {
          type: 'error',
          message: 'Could not reach auth server to complete Google Sign-In.',
        };
        loginPage();
        return;
      }
    } else if (cbToken && (cbType === 'magiclink' || rawHash.includes('device_verify=1'))) {
      clearAuthSession();
      try {
        const dvRes = await fetch(`${API_BASE_URL}/auth/verify-device`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ otp_access_token: cbToken }),
        });
        const dvData = await dvRes.json().catch(() => ({}));
        if (!dvRes.ok || !dvData.access_token || !dvData.user) {
          authCallbackNotice = {
            type: 'error',
            message: dvData.error || 'Device verification link is invalid or has expired. Please sign in again.',
          };
          loginPage();
          return;
        }
        authToken = dvData.access_token;
        currentUser = dvData.user;
        localStorage.setItem('b4u_access_token', authToken);
        authCallbackNotice = {
          type: 'success',
          message: dvData.message || 'Device verified and trusted for 7 days.',
        };
      } catch {
        authCallbackNotice = {
          type: 'error',
          message: 'Could not verify this device with the server. Please sign in again.',
        };
        loginPage();
        return;
      }
    } else if (cbToken) {
      authToken = cbToken;
      localStorage.setItem('b4u_access_token', cbToken);
      authCallbackNotice = {
        type: 'success',
        message:
          cbType === 'email_change'
            ? 'Email address updated and verified successfully!'
            : 'Email verified successfully!',
      };
    }
  }

  updateNav();
  if (!authToken) {
    const hashPage = resolveHashPage(rawHash);
    if (hashPage) {
      showPage(hashPage);
      return;
    }
    homePage();
    return;
  }

  const hasPendingCallbackNotice = authCallbackNotice?.type === 'success';
  try {
    const res = await fetch(`${API_BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.user) {
      clearAuthSession();
      if (data.code === 'EMAIL_NOT_VERIFIED' || hasPendingCallbackNotice) {
        authCallbackNotice = {
          type: 'error',
          message:
            data.error ||
            'This verification link is invalid or has expired. Please request a new one.',
        };
        loginPage();
        return;
      }
      showToast("Session expired. Browsing as guest.", "🔒");
      homePage();
      return;
    }

    currentUser = data.user;
    if (isStudentUser()) {
      await syncSeekerFavorites();
    }
    if (isAdminUser()) {
      await syncDeveloperAccess();
    }
    updateNav();
    if (authCallbackNotice?.type === 'success') {
      showToast(authCallbackNotice.message, '✅');
      authCallbackNotice = null;
    }
    if (rawHash === '#developer') {
      showPage('developer');
    } else if (isAdminUser()) {
      dashboardPage();
    } else {
      homePage();
    }
  } catch {
    authToken = null;
    currentUser = null;
    updateNav();
    homePage();
  }
}

// --- Private Developer Control Center (Read-Only, Backend-Enforced) ---
let devUsersSearch = '';
let devUsersRole = 'all';

function renderDeveloperUserRows(users) {
  if (!Array.isArray(users) || users.length === 0) {
    return `<tr><td colspan="6" style="text-align:center; padding:24px; color:var(--text-muted);">No matching users found.</td></tr>`;
  }
  return users
    .map((u) => {
      const roleLabel =
        u.role === 'admin'
          ? (hasDeveloperAccess && u.id === currentUser?.id ? 'Developer (Owner)' : 'Property Admin')
          : u.role === 'owner'
            ? 'Property Owner'
            : 'Property Seeker';
      const verifiedBadge =
        u.email_verified === true
          ? `<span class="dev-email-badge verified">Email Verified</span>`
          : u.email_verified === false
            ? `<span class="dev-email-badge unverified">Email Not Verified</span>`
            : `<span class="dev-email-badge unavailable">Unavailable</span>`;
      const regDate = u.created_at ? new Date(u.created_at).toLocaleString() : '—';
      return `
        <tr>
          <td><span class="dev-uuid">${escapeHtml(u.id)}</span></td>
          <td><strong>${escapeHtml(u.full_name || '—')}</strong></td>
          <td>${escapeHtml(u.email || '—')}</td>
          <td>${escapeHtml(roleLabel)}</td>
          <td>${verifiedBadge}</td>
          <td>${escapeHtml(regDate)}</td>
        </tr>`;
    })
    .join('');
}

function setDeveloperRoleFilter(role) {
  devUsersRole = role || 'all';
  document.querySelectorAll('.dev-role-pills .amenity-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.devRole === devUsersRole);
  });
  refreshDeveloperUsersTable();
}

async function refreshDeveloperUsersTable() {
  const tbody = document.getElementById('devUsersTableBody');
  const statusEl = document.getElementById('devUsersStatus');
  if (!tbody) return;

  if (statusEl) statusEl.textContent = 'Loading users...';
  try {
    const qs = new URLSearchParams();
    if (devUsersRole && devUsersRole !== 'all') qs.set('role', devUsersRole);
    if (devUsersSearch) qs.set('search', devUsersSearch);
    const res = await fetch(`${API_BASE_URL}/developer/users?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (statusEl) statusEl.textContent = data.error || 'Failed to load users.';
      return;
    }
    tbody.innerHTML = renderDeveloperUserRows(data.users || []);
    if (statusEl) {
      statusEl.textContent = `Showing ${(data.users || []).length} of ${data.counts?.total ?? 0} users`;
    }
  } catch {
    if (statusEl) statusEl.textContent = 'Unable to reach developer users API.';
  }
}

async function developerControlCenterPage() {
  const appEl = document.getElementById('app');
  if (!authToken) {
    requireAuthForAction({
      type: 'page',
      page: 'developer',
      message: 'Please log in with the authorized application owner account to access the Developer Control Center.',
    });
    return;
  }

  if (appEl) {
    appEl.innerHTML = `<section class="section" style="text-align:center; padding:60px 20px;"><p style="color:var(--text-muted); font-weight:600;">Verifying Developer Control Center access...</p></section>`;
  }

  try {
    const [overviewRes, usersRes] = await Promise.all([
      fetch(`${API_BASE_URL}/developer/overview`, {
        headers: { Authorization: `Bearer ${authToken}` },
      }),
      fetch(`${API_BASE_URL}/developer/users`, {
        headers: { Authorization: `Bearer ${authToken}` },
      }),
    ]);

    if (overviewRes.status === 401 || usersRes.status === 401) {
      clearAuthSession();
      loginPage();
      return;
    }

    if (overviewRes.status === 403 || usersRes.status === 403) {
      hasDeveloperAccess = false;
      updateNav();
      showToast('403 — Developer Control Center access is restricted.', '🔒');
      homePage();
      return;
    }

    const overviewData = await overviewRes.json().catch(() => ({}));
    const usersData = await usersRes.json().catch(() => ({}));

    if (!overviewRes.ok || !usersRes.ok) {
      if (appEl) {
        appEl.innerHTML = `<section class="section" style="text-align:center; padding:60px 20px;"><p style="color:var(--rose); font-weight:600;">${escapeHtml(overviewData.error || usersData.error || 'Unable to load Developer Control Center.')}</p></section>`;
      }
      return;
    }

    hasDeveloperAccess = true;
    updateNav();
    devUsersSearch = '';
    devUsersRole = 'all';

    const ov = overviewData.applicationOverview || {};
    const sys = overviewData.systemHealth || {};
    const counts = usersData.counts || {};
    const verificationNote =
      usersData.verificationSource === 'supabase_auth_admin' ||
      usersData.verificationSource === 'supabase_auth_rpc'
        ? '<p style="font-size:12px; color:var(--text-muted); margin-top:8px;">Email verification reflects genuine Supabase Auth email confirmation status (email_confirmed_at) only — not owner identity or property verification.</p>'
        : '<p style="font-size:12px; color:var(--text-muted); margin-top:8px;">Email verification reflects Supabase Auth email confirmation only (not owner identity or property verification). Cross-user confirmation status shows "Unavailable" when backend admin credentials are not configured.</p>';

    if (!appEl) return;
    appEl.innerHTML = `
    <section class="section dash-shell">
      <div class="dash-hero">
        <div>
          <div class="section-tag">Private Owner Console</div>
          <h2 class="section-title" style="margin-bottom:6px;">Developer Control Center</h2>
          <p class="section-subtitle" style="margin:0;">Platform diagnostics, application metrics, and user directory.</p>
        </div>
        <div class="dev-hero-actions">
          <button type="button" class="action-btn-outline" onclick="developerControlCenterPage()">↻ Refresh</button>
          <button type="button" class="action-btn-primary" onclick="showPage('dashboard')">Admin Moderation</button>
        </div>
      </div>

      <div class="dash-card" style="margin-bottom:20px;">
        <h3 style="margin:0 0 14px;">System Health</h3>
        <div class="dev-health-grid">
          <div class="calc-result-box">
            <small>Backend Health</small>
            <strong style="color:var(--emerald);">${escapeHtml((sys.backendStatus || 'ok').toUpperCase())}</strong>
            <span class="muted" style="font-size:12px;">Express Server</span>
          </div>
          <div class="calc-result-box">
            <small>Supabase Connectivity</small>
            <strong style="color:${sys.supabaseConnectivity === 'connected' ? 'var(--emerald)' : 'var(--rose)'};">${escapeHtml(sys.supabaseConnectivity === 'connected' ? 'Connected' : 'Error')}</strong>
            <span class="muted" style="font-size:12px;">Latency: ${escapeHtml(String(sys.dbLatencyMs ?? '—'))} ms</span>
          </div>
          <div class="calc-result-box">
            <small>API Status</small>
            <strong style="color:var(--emerald);">${escapeHtml((sys.apiStatus || 'ok').toUpperCase())}</strong>
            <span class="muted" style="font-size:12px;">Authenticated & RLS Active</span>
          </div>
          <div class="calc-result-box">
            <small>Application Version</small>
            <strong>v${escapeHtml(sys.applicationVersion || '2.0.0')}</strong>
            <span class="muted" style="font-size:12px;">Branch: ese-fullstack</span>
          </div>
        </div>
      </div>

      <div class="dash-card" style="margin-bottom:20px;">
        <h3 style="margin:0 0 14px;">Application Overview</h3>
        <div class="dev-health-grid">
          <div class="calc-result-box"><small>Total Properties</small><strong>${escapeHtml(String(ov.totalProperties ?? 0))}</strong></div>
          <div class="calc-result-box"><small>Pending Properties</small><strong>${escapeHtml(String(ov.pendingProperties ?? 0))}</strong></div>
          <div class="calc-result-box"><small>Approved Properties</small><strong>${escapeHtml(String(ov.approvedProperties ?? 0))}</strong></div>
          <div class="calc-result-box"><small>Rejected Properties</small><strong>${escapeHtml(String(ov.rejectedProperties ?? 0))}</strong></div>
          <div class="calc-result-box"><small>Total Enquiries</small><strong>${escapeHtml(String(ov.totalEnquiries ?? 0))}</strong></div>
          <div class="calc-result-box"><small>Total Favourites</small><strong>${escapeHtml(String(ov.totalFavorites ?? 0))}</strong></div>
        </div>
      </div>

      <div class="dash-card">
        <div class="dev-users-toolbar">
          <div>
            <h3 style="margin:0 0 14px;">User Management</h3>
            <div class="dev-health-grid">
              <div class="calc-result-box dev-stat-btn" role="button" tabindex="0" onclick="setDeveloperRoleFilter('all')">
                <small>Total Users</small>
                <strong style="color:var(--accent);">${escapeHtml(String(counts.total ?? 0))}</strong>
                <span class="muted" style="font-size:12px;">All Registered Accounts</span>
              </div>
              <div class="calc-result-box dev-stat-btn" role="button" tabindex="0" onclick="setDeveloperRoleFilter('admin')">
                <small>Developer / Admin</small>
                <strong>${escapeHtml(String(counts.admin ?? 0))}</strong>
                <span class="muted" style="font-size:12px;">Platform Owner</span>
              </div>
              <div class="calc-result-box dev-stat-btn" role="button" tabindex="0" onclick="setDeveloperRoleFilter('owner')">
                <small>Property Owners</small>
                <strong style="color:var(--emerald);">${escapeHtml(String(counts.owner ?? 0))}</strong>
                <span class="muted" style="font-size:12px;">Listing Providers</span>
              </div>
              <div class="calc-result-box dev-stat-btn" role="button" tabindex="0" onclick="setDeveloperRoleFilter('student')">
                <small>Property Seekers</small>
                <strong>${escapeHtml(String(counts.student ?? 0))}</strong>
                <span class="muted" style="font-size:12px;">Accommodation Searchers</span>
              </div>
            </div>
          </div>
          <div class="dev-users-controls">
            <div class="filter-control dev-users-search">
              <label for="devUserSearchInput">Search Users</label>
              <input
                id="devUserSearchInput"
                type="search"
                placeholder="Name, email, or UUID..."
                value=""
                oninput="devUsersSearch = this.value.trim().toLowerCase(); refreshDeveloperUsersTable();"
              />
            </div>
            <div class="filter-control">
              <label>Filter by Role</label>
              <div class="dev-role-pills" role="group" aria-label="Filter users by role">
                <button type="button" class="amenity-chip active" data-dev-role="all" onclick="setDeveloperRoleFilter('all')">All Roles</button>
                <button type="button" class="amenity-chip" data-dev-role="admin" onclick="setDeveloperRoleFilter('admin')">Developer / Admin</button>
                <button type="button" class="amenity-chip" data-dev-role="owner" onclick="setDeveloperRoleFilter('owner')">Property Owner</button>
                <button type="button" class="amenity-chip" data-dev-role="student" onclick="setDeveloperRoleFilter('student')">Property Seeker</button>
              </div>
            </div>
          </div>
        </div>

        <div class="dev-table-wrap">
          <table class="dev-table">
            <thead>
              <tr>
                <th>User ID</th>
                <th>Full Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Email Verification</th>
                <th>Registered</th>
              </tr>
            </thead>
            <tbody id="devUsersTableBody">
              ${renderDeveloperUserRows(usersData.users || [])}
            </tbody>
          </table>
        </div>
        <div id="devUsersStatus" style="font-size:12px; color:var(--text-muted); margin-top:10px;">
          Showing ${(usersData.users || []).length} of ${counts.total ?? 0} users
        </div>
        ${verificationNote}
      </div>
    </section>`;
  } catch {
    if (appEl) {
      appEl.innerHTML = `<section class="section" style="text-align:center; padding:60px 20px;"><p style="color:var(--rose); font-weight:600;">Could not reach Developer Control Center API.</p></section>`;
    }
  }
}

function resolveHashPage(rawHash) {
  const h = String(rawHash || '').toLowerCase();
  if (h === '#seeker-dashboard' || h === '#seekerdashboard') return 'seekerDashboard';
  if (h === '#owner-dashboard' || h === '#ownerdashboard') return 'ownerDashboard';
  if (h === '#dashboard') return 'dashboard';
  if (h === '#developer' || h === '#developer-center') return 'developer';
  if (h === '#login') return 'login';
  if (h === '#explore') return 'explore';
  if (h === '#about') return 'about';
  if (h === '#contact') return 'contact';
  if (h === '#compare') return 'compare';
  if (h === '#calculator') return 'calculator';
  if (h === '#wishlist') return 'wishlist';
  return null;
}

window.addEventListener('hashchange', () => {
  const hashPage = resolveHashPage(window.location.hash);
  if (hashPage) {
    showPage(hashPage);
  }
});

restoreSession();
