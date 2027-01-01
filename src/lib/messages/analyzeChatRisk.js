/**
 * Zero-cost conversation risk & flag analyzer for Client <-> Applicant chats.
 * Automatically surfaces threads needing leadership/audit attention across:
 * - Off-platform payment or contact bypass attempts (WhatsApp, Telegram, Zelle, CashApp, Venmo, PayPal, direct pay)
 * - Client dissatisfaction, frustration, refund, or cancellation threats
 * - Unanswered client messages (> 24 hours without an applicant reply)
 * - Resume / job quality complaints inside chat
 * - Manager / escalation requests
 */

const RISK_RULES = [
  {
    code: 'OFF_PLATFORM_RISK',
    label: 'Off-Platform / Policy Risk',
    severity: 'critical',
    pattern:
      /\b(whatsapp|telegram|signal|zelle|venmo|cashapp|cash app|paypal|wire transfer|pay me directly|outside applyloop|outside the app|off the platform|my personal bank|crypto|usdt)\b/i,
    recommendation: 'Review immediately for potential off-platform solicitation or policy breach.',
  },
  {
    code: 'CLIENT_FRUSTRATION',
    label: 'Client Frustration / Churn Risk',
    severity: 'critical',
    pattern:
      /\b(refund|cancel|cancelling|canceling|unhappy|disappointed|frustrated|terrible|worst|scam|waste of money|complaint|complain|stop applying|pause my account|not working|why haven'?t|no updates|taking too long)\b/i,
    recommendation: 'Escalate to Chief Applicant / Operations and check in with client promptly.',
  },
  {
    code: 'RESUME_QUALITY_CHAT',
    label: 'Resume / Role Mismatch',
    severity: 'warning',
    pattern:
      /\b(wrong resume|wrong role|wrong job|bad resume|generic resume|not my skills|typo|mistake on resume|duplicate|wrong company|didn'?t ask for)\b/i,
    recommendation: 'Audit recent tailored resumes for this client and align preferences.',
  },
  {
    code: 'ESCALATION_REQUEST',
    label: 'Needs Manager Attention',
    severity: 'warning',
    pattern:
      /\b((speak|talk) (to|with) (a |the |your )?manager|supervisor|admin|owner|escalate|need to talk|urgent|asap|call me)\b/i,
    recommendation: 'Flag for Chief Applicant or Operations follow-up.',
  },
];

export function analyzeChatThreadRisk(thread, nowOrOptions = Date.now()) {
  const now =
    typeof nowOrOptions === 'number'
      ? nowOrOptions
      : typeof nowOrOptions?.now === 'number'
        ? nowOrOptions.now
        : Date.now();

  const messages = Array.isArray(thread?.messages) ? thread.messages : [];
  if (messages.length === 0) {
    return {
      isFlagged: false,
      flagCount: 0,
      highestSeverity: 'clean',
      flags: [],
      flaggedMessageIds: [],
      messageFlagMap: {},
      needsApplicantReply: false,
      hoursSinceClientMessage: 0,
      unansweredHours: null,
    };
  }

  const flagsByCode = new Map();
  const flaggedMessageIds = new Set();
  const messageFlagMap = {};

  for (const msg of messages) {
    const body = String(msg?.body || '');
    for (const rule of RISK_RULES) {
      if (rule.pattern.test(body)) {
        const flagEntry = {
          code: rule.code,
          label: rule.label,
          severity: rule.severity,
          reason: rule.recommendation,
          recommendation: rule.recommendation,
          sampleText: body.slice(0, 140),
          messageId: msg.id,
        };
        flaggedMessageIds.add(msg.id);
        if (!messageFlagMap[msg.id]) messageFlagMap[msg.id] = [];
        if (!messageFlagMap[msg.id].some((f) => f.code === rule.code)) {
          messageFlagMap[msg.id].push(flagEntry);
        }
        if (!flagsByCode.has(rule.code)) {
          flagsByCode.set(rule.code, flagEntry);
        }
      }
    }
  }

  // Check if client sent the last message and applicant hasn't replied in >= 24h
  const lastMsg = messages[messages.length - 1];
  let needsApplicantReply = false;
  let hoursSinceClientMessage = 0;
  let unansweredHours = null;

  if (lastMsg && lastMsg.senderRole === 'user_client' && lastMsg.createdAt) {
    const ageMs = now - new Date(lastMsg.createdAt).getTime();
    hoursSinceClientMessage = Math.max(0, Math.round(ageMs / 3600000));
    if (hoursSinceClientMessage >= 24) {
      needsApplicantReply = true;
      unansweredHours = hoursSinceClientMessage;
      flaggedMessageIds.add(lastMsg.id);
      const unansweredFlag = {
        code: 'UNANSWERED_24H',
        label: `Unanswered ${hoursSinceClientMessage}h`,
        severity: hoursSinceClientMessage >= 48 ? 'critical' : 'warning',
        reason: `Client message has waited ${hoursSinceClientMessage}h without an Applicant reply.`,
        recommendation: 'Follow up with assigned Applicant to respond to the Client immediately.',
        sampleText: String(lastMsg.body || '').slice(0, 140),
        messageId: lastMsg.id,
      };
      flagsByCode.set('UNANSWERED_24H', unansweredFlag);
      if (!messageFlagMap[lastMsg.id]) messageFlagMap[lastMsg.id] = [];
      if (!messageFlagMap[lastMsg.id].some((f) => f.code === 'UNANSWERED_24H')) {
        messageFlagMap[lastMsg.id].push(unansweredFlag);
      }
    }
  }

  const flags = Array.from(flagsByCode.values());
  const severities = flags.map((f) => f.severity);
  const highestSeverity = severities.includes('critical')
    ? 'critical'
    : severities.includes('warning')
      ? 'warning'
      : 'clean';

  return {
    isFlagged: flags.length > 0,
    flagCount: flags.length,
    highestSeverity,
    flags,
    flaggedMessageIds: Array.from(flaggedMessageIds),
    messageFlagMap,
    needsApplicantReply,
    hoursSinceClientMessage,
    unansweredHours,
  };
}
