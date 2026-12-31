export function formatClientWelcomeMessage({
  fullName = '',
  email = '',
  temporaryPassword = '',
  loginUrl = '',
  mainFolderUrl = '',
  resumeFolderUrl = '',
  trackingSheetUrl = '',
}) {
  const firstName =
    String(fullName || '')
      .trim()
      .split(/\s+/)[0] || 'there';

  const lines = [
    `Hi ${firstName},`,
    '',
    'Welcome to ApplyLoop! It was great connecting with you. We have received your payment, and we are officially ready to get started on your job search.',
    '',
    'To keep everything organized and transparent, we have set up your personal workspace. We recommend bookmarking the links below so you can easily access them at any time:',
    `📁 Main Client Folder: ${mainFolderUrl || '[Add Main Client Folder link]'} – The central hub for your general documents and resources.`,
    `📄 Resume Folder: ${resumeFolderUrl || '[Add Resume Folder link]'} – Where we will store and manage all versions of your tailored resumes.`,
    `📊 Application Tracking Sheet: ${trackingSheetUrl || '[Add Application Tracking Sheet link]'} – Your live Google Sheet to monitor every application we submit on your behalf.`,
  ];

  if (email || temporaryPassword) {
    lines.push(
      '',
      'Your ApplyLoop Dashboard Login Credentials:',
      ...(loginUrl ? [`Portal URL: ${loginUrl}`] : []),
      ...(email ? [`Username / Email: ${email}`] : []),
      ...(temporaryPassword ? [`Temporary Password: ${temporaryPassword}`] : []),
      'Once you sign in, you can update your email/username and password anytime in Settings.'
    );
  }

  lines.push(
    '',
    'Our team is already reviewing your details to begin the next steps. You can check your Tracking Sheet and ApplyLoop dashboard at any point to see our progress.',
    'If you have any questions along the way, please feel free to reach out. We are excited to work with you!'
  );

  return lines.join('\n');
}
