/**
 * ApplyLoop Onboarding Auto-Scheduler, Google Calendar Link & .ICS / Email Invite Builder.
 */

export const ONBOARDING_CALL_CADENCE = [
  { stepKey: 'initial_consultation', label: 'Initial Consultation', offsetDays: 1, hourUtc: 15, durationMin: 30, isCall: true },
  { stepKey: 'resume_alignment', label: 'Resume Alignment', offsetDays: 3, hourUtc: 16, durationMin: 30, isCall: true },
  { stepKey: 'preference_alignment', label: 'Preference Alignment', offsetDays: 4, hourUtc: 16, durationMin: 30, isCall: true },
  { stepKey: 'analyst_onboarding', label: 'Applicant Onboarding', offsetDays: 5, hourUtc: 15, durationMin: 30, isCall: false },
  { stepKey: 'application_commencement', label: 'Application Commencement', offsetDays: 6, hourUtc: 14, durationMin: 15, isCall: false },
  { stepKey: 'touch_call_1', label: 'Touch Call 1', offsetDays: 14, hourUtc: 18, durationMin: 30, isCall: true },
  { stepKey: 'touch_call_2', label: 'Touch Call 2', offsetDays: 28, hourUtc: 18, durationMin: 30, isCall: true },
  { stepKey: 'touch_call_3', label: 'Touch Call 3', offsetDays: 42, hourUtc: 18, durationMin: 30, isCall: true },
  { stepKey: 'resubscription', label: 'Re-subscription Review', offsetDays: 25, hourUtc: 16, durationMin: 20, isCall: true },
];

export function addBusinessDays(baseDate, offsetDays, hourUtc = 15) {
  const d = new Date(baseDate || Date.now());
  if (Number.isNaN(d.getTime())) return new Date();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + Number(offsetDays || 0), hourUtc, 0, 0));
  const day = target.getUTCDay();
  if (day === 6) target.setUTCDate(target.getUTCDate() + 2); // Sat -> Mon
  if (day === 0) target.setUTCDate(target.getUTCDate() + 1); // Sun -> Mon
  return target;
}

export function buildAutoSchedulePlan(startDate = new Date()) {
  return ONBOARDING_CALL_CADENCE.map((item) => ({
    ...item,
    scheduledAt: addBusinessDays(startDate, item.offsetDays, item.hourUtc).toISOString(),
  }));
}

function toIcsTimestamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildGoogleCalendarUrl({
  title,
  startIso,
  durationMin = 30,
  details = '',
  location = '',
  guestEmail = '',
}) {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return '';
  const end = new Date(start.getTime() + durationMin * 60000);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title || 'ApplyLoop Onboarding Call',
    dates: `${toIcsTimestamp(start.toISOString())}/${toIcsTimestamp(end.toISOString())}`,
    details: details || 'ApplyLoop Client Onboarding & Check-in Call',
  });
  if (location) params.set('location', location);
  if (guestEmail) params.set('add', guestEmail);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildIcsInvite({
  uid,
  title,
  startIso,
  durationMin = 30,
  description = '',
  location = '',
  attendeeEmail = '',
  attendeeName = '',
}) {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return '';
  const end = new Date(start.getTime() + durationMin * 60000);
  const esc = (s) => String(s || '').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ApplyLoop//Onboarding Scheduler//EN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${uid || `applyloop-${Date.now()}@applyloop.com`}`,
    `DTSTAMP:${toIcsTimestamp(new Date().toISOString())}`,
    `DTSTART:${toIcsTimestamp(start.toISOString())}`,
    `DTEND:${toIcsTimestamp(end.toISOString())}`,
    `SUMMARY:${esc(title || 'ApplyLoop Onboarding Call')}`,
    `DESCRIPTION:${esc(description)}`,
    ...(location ? [`LOCATION:${esc(location)}`] : []),
    ...(attendeeEmail
      ? [`ATTENDEE;CN=${esc(attendeeName || attendeeEmail)};RSVP=TRUE:mailto:${attendeeEmail}`]
      : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n');
}

export function buildOnboardingCallEmail({
  clientName = 'Client',
  stepLabel = 'Onboarding Call',
  scheduledAt = '',
  meetingUrl = '',
}) {
  const formattedDate = scheduledAt
    ? new Date(scheduledAt).toLocaleString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      })
    : 'To be confirmed';

  const subject = `ApplyLoop: ${stepLabel} Scheduled — ${clientName}`;
  const body = [
    `Hi ${clientName},`,
    '',
    `Your ApplyLoop ${stepLabel} has been scheduled:`,
    `• Date & Time: ${formattedDate}`,
    ...(meetingUrl ? [`• Meeting Link: ${meetingUrl}`] : []),
    '',
    'Please reply if you need to reschedule. We look forward to speaking with you!',
    '',
    'Best regards,',
    'ApplyLoop Onboarding',
  ].join('\n');

  return {
    subject,
    body,
    mailtoUrl: `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
  };
}
