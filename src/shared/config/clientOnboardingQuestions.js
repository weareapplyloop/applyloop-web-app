export const CLIENT_PRIMARY_MARKETS = [
  'United States',
  'United Kingdom',
  'Canada',
  'Australia',
];

export const CLIENT_COUNTRY_OPTIONS = [
  ...CLIENT_PRIMARY_MARKETS,
  'Germany',
  'Ireland',
  'Netherlands',
  'France',
  'Spain',
  'Italy',
  'Sweden',
  'Switzerland',
  'United Arab Emirates',
  'Singapore',
  'New Zealand',
  'Nigeria',
  'South Africa',
  'Ghana',
  'Kenya',
  'India',
  'Philippines',
  'Brazil',
  'Mexico',
  'Remote / Global',
  'Other',
];

export const CLIENT_TARGET_MARKETS = CLIENT_COUNTRY_OPTIONS;

const COUNTRY_SPECIFIC_QUESTIONS = {
  'United States': [
    {
      id: 'usWorkAuthorization',
      title: 'What is your U.S. work authorization status?',
      description: 'Select the category that applies to U.S. employer job applications.',
      type: 'select',
      placeholder: 'Select your U.S. work authorization',
      options: [
        'U.S. Citizen',
        'Permanent Resident (Green Card)',
        'F-1 OPT / STEM OPT / CPT',
        'H-1B Visa (Transfer)',
        'EAD (Employment Authorization Document)',
        'TN / L-1 / O-1 Visa',
        'Requires U.S. Visa Sponsorship',
      ],
      required: true,
      country: 'United States',
    },
    {
      id: 'usPreferredStates',
      title: 'Which U.S. states or metro areas do you prefer?',
      description: 'List preferred states, cities, or indicate Remote / Open to U.S. relocation.',
      type: 'textarea',
      placeholder: 'New York, Texas, California, Remote across U.S.',
      required: false,
      country: 'United States',
    },
    {
      id: 'usEeoVeteran',
      title: 'U.S. EEO Voluntary Disclosure: Veteran Status',
      description: 'Used to pre-fill standard U.S. job application forms accurately. You may choose not to answer.',
      type: 'select',
      placeholder: 'Select veteran status',
      options: [
        'I am not a protected veteran',
        'I identify as a protected veteran',
        'I do not wish to answer',
      ],
      required: false,
      country: 'United States',
    },
    {
      id: 'usEeoDisability',
      title: 'U.S. EEO Voluntary Disclosure: Disability Status',
      description: 'Used to pre-fill standard U.S. job application forms accurately. You may choose not to answer.',
      type: 'select',
      placeholder: 'Select disability status',
      options: [
        'No, I do not have a disability',
        'Yes, I have a disability (or previously had one)',
        'I do not wish to answer',
      ],
      required: false,
      country: 'United States',
    },
  ],
  'United Kingdom': [
    {
      id: 'ukRightToWork',
      title: 'What is your UK Right to Work status?',
      description: 'Select the category that applies to UK employer applications.',
      type: 'select',
      placeholder: 'Select your UK Right to Work status',
      options: [
        'British or Irish Citizen',
        'Indefinite Leave to Remain (ILR) / Settled Status',
        'Pre-Settled Status / Dependant Visa',
        'Graduate Route Visa',
        'Skilled Worker Visa (Current)',
        'Global Talent / High Potential Individual Visa',
        'Requires UK Skilled Worker Sponsorship',
      ],
      required: true,
      country: 'United Kingdom',
    },
    {
      id: 'ukNoticePeriod',
      title: 'What is your current UK notice period?',
      description: 'UK recruiters frequently ask for your notice period on initial applications.',
      type: 'select',
      placeholder: 'Select your notice period',
      options: [
        'Immediate',
        '1 - 2 weeks',
        '1 month',
        '2 months',
        '3 months or more',
      ],
      required: true,
      country: 'United Kingdom',
    },
    {
      id: 'ukPreferredRegions',
      title: 'Which UK cities or regions do you prefer?',
      description: 'List preferred UK locations or indicate Remote / Hybrid across the UK.',
      type: 'textarea',
      placeholder: 'London, Manchester, Birmingham, Edinburgh, Remote UK',
      required: false,
      country: 'United Kingdom',
    },
  ],
  Canada: [
    {
      id: 'caWorkAuthorization',
      title: 'What is your Canadian work authorization status?',
      description: 'Select the category that applies to Canadian employer applications.',
      type: 'select',
      placeholder: 'Select your Canadian work authorization',
      options: [
        'Canadian Citizen',
        'Permanent Resident (PR)',
        'Post-Graduation Work Permit (PGWP)',
        'Open Work Permit',
        'Employer-Specific Work Permit (LMIA)',
        'Requires LMIA / Canadian Sponsorship',
      ],
      required: true,
      country: 'Canada',
    },
    {
      id: 'caBilingualFrench',
      title: 'What is your English / French language proficiency?',
      description: 'Many Canadian roles ask about bilingual proficiency.',
      type: 'select',
      placeholder: 'Select language proficiency',
      options: [
        'English only',
        'Bilingual (English & French)',
        'French primary / Working English',
        'English primary / Basic French',
      ],
      required: true,
      country: 'Canada',
    },
    {
      id: 'caPreferredProvinces',
      title: 'Which Canadian provinces or cities do you prefer?',
      description: 'List preferred provinces, cities, or indicate Remote across Canada.',
      type: 'textarea',
      placeholder: 'Ontario (Toronto/Ottawa), British Columbia (Vancouver), Alberta, Remote Canada',
      required: false,
      country: 'Canada',
    },
  ],
  Australia: [
    {
      id: 'auWorkRights',
      title: 'What are your Australian working rights?',
      description: 'Australian employers require working rights confirmation on nearly every application.',
      type: 'select',
      placeholder: 'Select your Australian working rights',
      options: [
        'Australian or New Zealand Citizen',
        'Australian Permanent Resident',
        'Temporary Graduate Visa (Subclass 485)',
        'Skills in Demand / TSS Visa (Subclass 482)',
        'Working Holiday Visa (417 / 462)',
        'Student Visa (Limited Hours)',
        'Requires Australian Employer Sponsorship',
      ],
      required: true,
      country: 'Australia',
    },
    {
      id: 'auNoticePeriod',
      title: 'What is your notice period / availability to start?',
      description: 'Used when answering recruiter availability questions in Australia.',
      type: 'select',
      placeholder: 'Select your availability',
      options: [
        'Immediate',
        '2 weeks',
        '4 weeks',
        'More than 4 weeks',
      ],
      required: true,
      country: 'Australia',
    },
    {
      id: 'auPreferredStates',
      title: 'Which Australian states or cities do you prefer?',
      description: 'List preferred Australian locations or indicate Remote across Australia.',
      type: 'textarea',
      placeholder: 'Sydney (NSW), Melbourne (VIC), Brisbane (QLD), Perth (WA), Remote Australia',
      required: false,
      country: 'Australia',
    },
  ],
};

const INTERNATIONAL_FALLBACK_QUESTIONS = [
  {
    id: 'intlRelocationReadiness',
    title: 'Are you open to international relocation or remote roles?',
    description: 'Help ApplyLoop match opportunities in your chosen country and globally.',
    type: 'select',
    placeholder: 'Select relocation preference',
    options: [
      'Open to relocation with sponsorship',
      'Open to self-funded relocation',
      'Remote roles only',
      'Local market roles only',
    ],
    required: true,
    country: 'International',
  },
];

const BASE_PRE_COUNTRY_QUESTIONS = [
  {
    id: 'fullName',
    title: 'What is your full name?',
    description: 'Enter your name exactly as you want it used during your job search.',
    type: 'text',
    placeholder: 'Your full name',
    required: true,
  },
  {
    id: 'phone',
    title: 'What is your preferred phone number?',
    description: 'Use the number where you can be reached for important application updates.',
    type: 'tel',
    placeholder: '+1 555 000 0000',
    required: true,
  },
  {
    id: 'currentLocation',
    title: 'Where are you currently located?',
    description: 'Enter your city, state or region, and country.',
    type: 'text',
    placeholder: 'City, State, Country',
    required: true,
  },
  {
    id: 'primaryCountry',
    title: 'Which primary country are you applying for jobs in?',
    description: 'Your country selection customizes the work authorization, compliance, and location questions below.',
    type: 'select',
    placeholder: 'Select your primary target country',
    options: CLIENT_COUNTRY_OPTIONS,
    required: true,
  },
  {
    id: 'targetMarkets',
    title: 'Which job markets should we apply in for you?',
    description: 'Select every country where you want ApplyLoop to search for opportunities.',
    type: 'multi-select',
    options: CLIENT_PRIMARY_MARKETS,
    allowCountryDropdown: true,
    required: true,
  },
];

const BASE_POST_COUNTRY_QUESTIONS = [
  {
    id: 'targetRoles',
    title: 'What roles are you targeting?',
    description: 'Enter up to 10 job titles separated by commas.',
    type: 'textarea',
    placeholder: 'Financial Analyst, FP&A Analyst, Budget Analyst',
    maxItems: 10,
    required: true,
  },
  {
    id: 'targetIndustries',
    title: 'Which industries are you interested in?',
    description: 'Tell us which industries you would most like to work in.',
    type: 'textarea',
    placeholder: 'Banking, Technology, Healthcare',
    required: true,
  },
  {
    id: 'specialization',
    title: 'What is your specialization?',
    description: 'Enter the area or areas you want ApplyLoop to prioritize.',
    type: 'text',
    placeholder: 'FinTech, Machine Learning, Healthcare Analytics',
    required: false,
  },
  {
    id: 'preferredLocations',
    title: 'Where would you like to work?',
    description: 'List your preferred cities, states, provinces, regions, or indicate that you are open.',
    type: 'textarea',
    placeholder: 'New York, Texas, Ontario, London, Sydney, Open to relocation',
    required: true,
  },
  {
    id: 'workArrangement',
    title: 'What work arrangement do you prefer?',
    description: 'Choose the working arrangement that best matches your preference.',
    type: 'select',
    placeholder: 'Select a work arrangement',
    options: [
      'Remote',
      'Hybrid',
      'On-site',
      'Remote or Hybrid',
      'Hybrid or On-site',
      'Open to all',
    ],
    required: true,
  },
  {
    id: 'employmentType',
    title: 'What type of employment are you looking for?',
    description: 'Choose your preferred employment type.',
    type: 'select',
    placeholder: 'Select an employment type',
    options: [
      'Full-time',
      'Part-time',
      'Contract',
      'Internship',
      'Graduate Program',
      'Open to multiple types',
    ],
    required: true,
  },
  {
    id: 'salaryExpectation',
    title: 'What is your expected salary range?',
    description: 'Enter your preferred salary range and currency (e.g., USD, GBP, CAD, AUD).',
    type: 'text',
    placeholder: '$60,000 - $80,000 per year',
    required: true,
  },
  {
    id: 'workAuthorization',
    title: 'Summarize your work authorization across all selected markets',
    description: 'Provide any extra visa, permit, or work eligibility details our Applicants should know.',
    type: 'textarea',
    placeholder: 'United States: authorized without restriction; Canada: sponsorship required',
    required: true,
  },
  {
    id: 'sponsorship',
    title: 'Will you require employment sponsorship?',
    description: 'Select the option that best describes your situation.',
    type: 'select',
    placeholder: 'Select an option',
    options: [
      'No',
      'Yes',
      'Not currently, but may require it in the future',
      'Not sure',
    ],
    required: true,
  },
  {
    id: 'yearsExperience',
    title: 'How many years of relevant experience do you have?',
    description: 'An estimate is fine.',
    type: 'select',
    placeholder: 'Select experience level',
    options: [
      'Less than 1 year',
      '1-2 years',
      '3-4 years',
      '5-7 years',
      '8-10 years',
      'More than 10 years',
    ],
    required: true,
  },
  {
    id: 'linkedinUrl',
    title: 'What is your LinkedIn profile URL?',
    description: 'This helps us review how your professional profile aligns with your applications.',
    type: 'url',
    placeholder: 'https://www.linkedin.com/in/your-profile',
    required: false,
  },
  {
    id: 'portfolioUrl',
    title: 'Do you have a portfolio or professional website?',
    description: 'Add the link if one is relevant to your job search.',
    type: 'url',
    placeholder: 'https://yourportfolio.com',
    required: false,
  },
  {
    id: 'additionalPreferences',
    title: 'Is there anything else we should know about your job search?',
    description: 'Add any preferences, restrictions, priorities, or information that will help us apply more accurately.',
    type: 'textarea',
    placeholder: 'Share any additional information here...',
    required: false,
  },
  {
    id: 'resume',
    title: 'Upload your current resume',
    description:
      'Your resume is required so ApplyLoop can understand your experience and tailor applications accurately. Upload a PDF, DOC, or DOCX file up to 10 MB. You can replace it later in Settings.',
    type: 'file',
    accept: '.pdf,.doc,.docx',
    required: true,
  },
];

export function resolveOnboardingCountry(answers = {}) {
  const primary = String(answers?.primaryCountry || '').trim();
  if (primary) {
    return primary;
  }

  if (Array.isArray(answers?.targetMarkets) && answers.targetMarkets.length > 0) {
    return String(answers.targetMarkets[0] || '').trim();
  }

  return '';
}

export function getCountrySpecificQuestions(country) {
  const normalized = String(country || '').trim();
  if (!normalized) {
    return [];
  }

  if (COUNTRY_SPECIFIC_QUESTIONS[normalized]) {
    return COUNTRY_SPECIFIC_QUESTIONS[normalized];
  }

  return INTERNATIONAL_FALLBACK_QUESTIONS;
}

export function getOnboardingQuestionsForAnswers(answers = {}) {
  const country = resolveOnboardingCountry(answers);
  const countryQuestions = getCountrySpecificQuestions(country);

  return [
    ...BASE_PRE_COUNTRY_QUESTIONS,
    ...countryQuestions,
    ...BASE_POST_COUNTRY_QUESTIONS,
  ];
}

export const CLIENT_ONBOARDING_QUESTIONS = [
  ...BASE_PRE_COUNTRY_QUESTIONS,
  ...BASE_POST_COUNTRY_QUESTIONS,
];

export const CLIENT_ONBOARDING_MAX_TOTAL =
  BASE_PRE_COUNTRY_QUESTIONS.length +
  Math.max(
    ...Object.values(COUNTRY_SPECIFIC_QUESTIONS).map((list) => list.length),
    INTERNATIONAL_FALLBACK_QUESTIONS.length
  ) +
  BASE_POST_COUNTRY_QUESTIONS.length;

export const CLIENT_ONBOARDING_TOTAL = CLIENT_ONBOARDING_QUESTIONS.length;
