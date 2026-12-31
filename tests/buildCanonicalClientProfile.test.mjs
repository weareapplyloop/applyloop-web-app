import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveCanonicalClientProfile,
  inferStateFromAddress,
  parseFlexibleList,
} from '../src/lib/clients/buildCanonicalClientProfile.js';

test('resolves full client info with live profile taking precedence over onboarding answers', () => {
  const result = resolveCanonicalClientProfile({
    profile: {
      full_name: 'Tolulope Odetola (Updated)',
      email: 'client@applyloop.local',
      phone: '+19312819041',
      country: 'United States',
      updated_at: '2026-12-31T12:00:00Z',
    },
    client: {
      address: '2704 Lakeshore Dr. Saint Joseph MI USA 49085',
      state_province: null,
      gender: null,
      disability: null,
      veteran: null,
      resume_path: 'user/resume.pdf',
    },
    onboarding: {
      status: 'submitted',
      answers: {
        fullName: 'Old Name',
        usEeoDisability: 'No, I do not have a disability',
        usEeoVeteran: 'I am not a protected veteran',
        usWorkAuthorization: 'Permanent Resident (Green Card)',
        workAuthorization: 'No sponsorship needed',
        sponsorship: 'No',
        employmentType: 'Full-time',
        workArrangement: 'Remote',
        targetRoles: 'Machine Learning',
        targetIndustries: 'Healthcare',
        specialization: 'AI Engineer',
        salaryExpectation: '130000',
        preferredLocations: 'Anywhere',
      },
    },
  });

  assert.equal(result.fullName, 'Tolulope Odetola (Updated)');
  assert.equal(result.state, 'MI');
  assert.equal(result.disability, 'No, I do not have a disability');
  assert.equal(result.veteran, 'I am not a protected veteran');
  assert.equal(result.workAuthorization, 'Permanent Resident (Green Card)');
  assert.equal(result.schedule, 'Full-time');
  assert.deepEqual(result.preferredLocations, ['Anywhere']);
  assert.equal(result.lastUpdatedAt, '2026-12-31T12:00:00Z');
});

test('resolves sheet-imported client with bulleted roles, ethnicity, DOB, and Drive artifacts', () => {
  const result = resolveCanonicalClientProfile({
    profile: {
      full_name: 'Cassey Paula',
      email: 'casseypaula2@gmail.com',
      phone: '+1(917)6157103',
      country: null,
    },
    client: {
      gender: 'female',
      address: null,
      main_folder_url: 'https://drive.google.com/drive/folders/1FiuR4k9',
      resume_folder_url: 'https://drive.google.com/drive/folders/1CsWhlwZ',
      tracking_sheet_url: 'https://docs.google.com/spreadsheets/d/15wMf5FX',
    },
    onboarding: {
      status: 'submitted',
      answers: {
        primaryCountry: 'United States',
        currentLocation: '69 Estrada Rd Central Valley, NY 10917',
        ethnicity: 'Black or African American',
        dateOfBirth: '11/14/1994',
        usEeoDisability: 'No',
        usEeoVeteran: 'Yes',
        seniorityLevel: 'I am open. Depending on pay.',
        resumeTailoringStyle: '0.5 - Limited Exaggeration',
        targetRoles: '- Corporate Compliance Specialist - Senior Compliance Analyst -- GRC Analyst',
        excludedCompanies: 'No',
        priorityCompanies: 'Don’t have priority',
      },
    },
  });

  assert.equal(result.country, 'United States');
  assert.equal(result.currentLocation, '69 Estrada Rd Central Valley, NY 10917');
  assert.equal(result.state, 'NY');
  assert.equal(result.disability, 'No');
  assert.equal(result.veteran, 'Yes');
  assert.equal(result.ethnicity, 'Black or African American');
  assert.equal(result.dateOfBirth, '11/14/1994');
  assert.deepEqual(result.targetRoles, [
    'Corporate Compliance Specialist',
    'Senior Compliance Analyst',
    'GRC Analyst',
  ]);
  assert.equal(result.mainFolderUrl, 'https://drive.google.com/drive/folders/1FiuR4k9');
});

test('inferStateFromAddress extracts US states cleanly', () => {
  assert.equal(inferStateFromAddress('1008 ivy meadow ln. Pinehurst, TX. 77362'), 'TX');
  assert.equal(inferStateFromAddress('2318 SW Expedition St. Bentonville, Arkansas. 72713'), 'Arkansas');
  assert.deepEqual(parseFlexibleList('Remote, Hybrid; On-site'), ['Remote', 'Hybrid', 'On-site']);
});
