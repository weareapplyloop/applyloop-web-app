export function formatApplicantWelcomeMessage({
  fullName = '',
  email = '',
  temporaryPassword = '',
  loginUrl = '',
  dailyTarget = 10,
  lineManagerName = '',
}) {
  const firstName =
    String(fullName || '')
      .trim()
      .split(/\s+/)[0] || 'there';

  const lines = [
    `Hi ${firstName},`,
    '',
    'Welcome to the ApplyLoop Operations Team! Your Applicant workspace is now active and ready for you to start supporting clients.',
    '',
    'Your ApplyLoop Applicant Login Credentials:',
    ...(loginUrl ? [`Portal URL: ${loginUrl}`] : []),
    `Username / Email: ${email || '[Applicant Email]'}`,
    `Temporary Password: ${temporaryPassword || '[Temporary Password]'}`,
    '',
    'Workspace Setup Summary:',
    `• Daily Application Target: ${dailyTarget} applications/day`,
    ...(lineManagerName ? [`• Line Manager (Chief Applicant): ${lineManagerName}`] : []),
    '',
    'Next Steps:',
    '1. Sign in with the credentials above and update your password under Profile & Settings.',
    '2. Review your assigned clients under My Clients and check Job Links / Workshop.',
    '3. Use Feedback & Messages → Client Chat to stay in direct communication with your matched clients.',
    '4. Watch for amber Client Update Alerts whenever a client updates their resume or preferences.',
    '',
    'Welcome aboard — let us know if you have any questions!',
  ];

  return lines.join('\n');
}
