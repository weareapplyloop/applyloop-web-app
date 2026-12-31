function formatToday() {
  return new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function generateApplicantDocument(docType, applicant = {}) {
  const dateStr = formatToday();
  const fullName = applicant.fullName || applicant.name || '[Applicant Full Name]';
  const email = applicant.email || '[Applicant Email]';
  const dailyTarget = Number(applicant.dailyTarget || 10);
  const lineManager = applicant.lineManagerName || 'ApplyLoop Operations Leadership';
  const rateText = applicant.rateText || '$2.00 per completed application (subject to quality audit)';

  if (docType === 'nda') {
    return {
      title: 'Non-Disclosure Agreement (NDA)',
      filename: `${fullName.replace(/\s+/g, '_')}_ApplyLoop_NDA.txt`,
      content: [
        'APPLYLOOP MUTUAL NON-DISCLOSURE & CONFIDENTIALITY AGREEMENT',
        `Effective Date: ${dateStr}`,
        '',
        `This Non-Disclosure Agreement ("Agreement") is entered into between ApplyLoop ("Company") and ${fullName} (${email}) ("Applicant / Contractor").`,
        '',
        '1. CONFIDENTIAL INFORMATION',
        'During your engagement with ApplyLoop, you will have access to strictly confidential Client data including resumes, personal contact details, work authorization status, salary expectations, Google Drive folders, Application Tracking Sheets, proprietary AI prompts, and internal operational workflows.',
        '',
        '2. NON-DISCLOSURE & DATA PROTECTION OBLIGATIONS',
        'You agree to:',
        '  a) Use Client information solely for preparing and submitting authorized job applications on behalf of assigned ApplyLoop Clients.',
        '  b) Never share, copy, export, sell, or store Client resumes, credentials, or personal data outside approved ApplyLoop workspaces.',
        '  c) Immediately report any suspected unauthorized disclosure or security incident to ApplyLoop Administration.',
        '',
        '3. TERM & SURVIVAL',
        'These confidentiality obligations remain in effect throughout your engagement and for three (3) years following termination.',
        '',
        '4. ACKNOWLEDGMENT & SIGNATURES',
        `Applicant Name: ${fullName}`,
        `Applicant Email: ${email}`,
        'Applicant Signature: ___________________________    Date: _______________',
        '',
        `Authorized Representative (ApplyLoop): ${lineManager}`,
        'Company Signature: _____________________________    Date: _______________',
      ].join('\n'),
    };
  }

  if (docType === 'engagement') {
    return {
      title: 'Independent Contractor Engagement Letter',
      filename: `${fullName.replace(/\s+/g, '_')}_ApplyLoop_Engagement_Letter.txt`,
      content: [
        'APPLYLOOP APPLICANT ENGAGEMENT LETTER',
        `Date: ${dateStr}`,
        '',
        `Dear ${fullName},`,
        '',
        'We are pleased to confirm your engagement with ApplyLoop as a Job Application Specialist ("Applicant").',
        '',
        '1. SCOPE OF SERVICES',
        '  • Prepare tailored resumes and submit high-quality job applications for Clients assigned to your workspace.',
        '  • Review Client preferences, work authorization details, and any Client Profile/Resume update flags prior to applying.',
        '  • Maintain responsive, professional communication with matched Clients through the ApplyLoop Client Chat.',
        '  • Accurately log every application, job link, and tailored resume inside ApplyLoop.',
        '',
        '2. PERFORMANCE TARGETS & SUPERVISION',
        `  • Daily Application Target: ${dailyTarget} completed applications per active workday.`,
        `  • Reporting Line Manager: ${lineManager}.`,
        '  • Quality Audits: Submitted applications are periodically audited for ATS compliance, factual accuracy, and preference alignment.',
        '',
        '3. COMPENSATION',
        `  • Standard Rate: ${rateText}.`,
        '  • Payouts are calculated from verified completed work and reviewed per payroll period.',
        '',
        '4. INDEPENDENT CONTRACTOR STATUS & CONFIDENTIALITY',
        'This engagement is governed by your signed ApplyLoop Non-Disclosure Agreement and platform compliance rules.',
        '',
        'ACCEPTED AND AGREED:',
        `Applicant Name: ${fullName} (${email})`,
        'Signature: _____________________________________    Date: _______________',
      ].join('\n'),
    };
  }

  return {
    title: 'Offer Letter',
    filename: `${fullName.replace(/\s+/g, '_')}_ApplyLoop_Offer_Letter.txt`,
    content: [
      'APPLYLOOP OFFICIAL OFFER LETTER',
      `Date: ${dateStr}`,
      '',
      `Dear ${fullName},`,
      '',
      'Congratulations! ApplyLoop is excited to extend this formal offer for the position of Job Application Specialist (Applicant).',
      '',
      'OFFER SUMMARY',
      '  • Role: Job Application Specialist (Applicant)',
      `  • Start Date: ${dateStr} (Immediate / Upon Onboarding)`,
      `  • Line Manager: ${lineManager}`,
      `  • Daily Target: ${dailyTarget} tailored applications per active workday`,
      `  • Compensation: ${rateText}`,
      '  • Work Mode: 100% Remote via ApplyLoop Web Workspace',
      '',
      'CONDITIONS OF OFFER',
      'This offer is contingent upon reviewing and acknowledging the ApplyLoop Non-Disclosure Agreement (NDA) and Engagement Letter.',
      '',
      'We are thrilled to welcome you to ApplyLoop and look forward to achieving outstanding interview outcomes for our clients together.',
      '',
      'Sincerely,',
      'ApplyLoop Administration',
      '',
      'OFFER ACCEPTANCE',
      `I, ${fullName}, accept this offer under the terms outlined above.`,
      'Signature: _____________________________________    Date: _______________',
    ].join('\n'),
  };
}
