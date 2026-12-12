const APPROVED_VISIT_SLOTS = [
  '10:00 AM - 12:00 PM',
  '12:00 PM - 02:00 PM',
  '02:00 PM - 04:00 PM',
  '04:00 PM - 06:00 PM',
];

const SLOT_START_MINUTES_IST = {
  '10:00 AM - 12:00 PM': 10 * 60,
  '12:00 PM - 02:00 PM': 12 * 60,
  '02:00 PM - 04:00 PM': 14 * 60,
  '04:00 PM - 06:00 PM': 16 * 60,
};

/**
 * Returns current IST (Asia/Kolkata) date string (YYYY-MM-DD) and minutes since midnight.
 */
function getCurrentIstDateTime() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = Number.parseInt(map.hour, 10) % 24;
  const minute = Number.parseInt(map.minute, 10);
  return {
    istDate: `${map.year}-${map.month}-${map.day}`,
    istMinutes: hour * 60 + minute,
  };
}

/**
 * Validates visit date (YYYY-MM-DD) and slot against IST current date & slot start time.
 */
function validateVisitSchedule(visitDate, visitTime) {
  const rawDate = typeof visitDate === 'string' ? visitDate.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return { error: 'A valid preferred visit date (YYYY-MM-DD) is required.' };
  }

  const rawTime = typeof visitTime === 'string' ? visitTime.trim() : '';
  if (!APPROVED_VISIT_SLOTS.includes(rawTime)) {
    return {
      error: `Please select a valid time slot (${APPROVED_VISIT_SLOTS.join(', ')}).`,
    };
  }

  const { istDate, istMinutes } = getCurrentIstDateTime();
  if (rawDate < istDate) {
    return { error: 'Preferred visit date cannot be in the past.' };
  }

  if (rawDate === istDate && istMinutes >= SLOT_START_MINUTES_IST[rawTime]) {
    return { error: 'Selected visit time slot has already started or passed for today.' };
  }

  return { visitDate: rawDate, visitTime: rawTime };
}

module.exports = {
  APPROVED_VISIT_SLOTS,
  getCurrentIstDateTime,
  validateVisitSchedule,
};
