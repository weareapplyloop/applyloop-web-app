const normalizeHistoryScore = (
  value
) => {
  if (
    value === null ||
    value === undefined ||
    value === ''
  ) {
    return null;
  }

  const score =
    Number(value);

  if (
    !Number.isFinite(score)
  ) {
    return null;
  }

  return Math.max(
    0,
    Math.min(
      100,
      Math.round(score)
    )
  );
};

const normalizeHistoryEntry = (
  entry
) => {
  const score =
    normalizeHistoryScore(
      entry?.score
    );

  if (score === null) {
    return null;
  }

  return {
    score,

    auditedAt:
      entry?.auditedAt ||
      null,
  };
};

export function preserveAtsAuditHistory({
  atsAudit,
  atsScore,
}) {
  const audit =
    atsAudit &&
    typeof atsAudit === 'object' &&
    !Array.isArray(atsAudit)
      ? atsAudit
      : {};

  const history =
    Array.isArray(audit.history)
      ? audit.history
          .map(
            normalizeHistoryEntry
          )
          .filter(Boolean)
      : [];

  const currentScore =
    normalizeHistoryScore(
      atsScore
    );

  if (currentScore !== null) {
    const currentEntry = {
      score:
        currentScore,

      auditedAt:
        audit.auditedAt ||
        null,
    };

    const previous =
      history[
        history.length - 1
      ];

    if (
      !previous ||
      previous.score !==
        currentEntry.score ||
      previous.auditedAt !==
        currentEntry.auditedAt
    ) {
      history.push(
        currentEntry
      );
    }
  }

  return {
    history:
      history.slice(-10),
  };
}

export function appendAtsAuditHistory({
  atsAudit,
  atsScore,
  auditedAt,
}) {
  const preserved =
    preserveAtsAuditHistory({
      atsAudit,
      atsScore:
        null,
    });

  const score =
    normalizeHistoryScore(
      atsScore
    );

  if (score === null) {
    return preserved.history;
  }

  const nextEntry = {
    score,

    auditedAt:
      auditedAt ||
      null,
  };

  const previous =
    preserved.history[
      preserved.history.length -
        1
    ];

  if (
    !previous ||
    previous.score !==
      nextEntry.score ||
    previous.auditedAt !==
      nextEntry.auditedAt
  ) {
    preserved.history.push(
      nextEntry
    );
  }

  return preserved.history
    .slice(-10);
}
