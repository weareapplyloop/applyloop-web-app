import test from 'node:test';
import assert from 'node:assert/strict';

import { parseClientSheetInput } from '../src/lib/clients/parseClientSheetRow.js';

test('parses real pasted ApplyLoop Google Sheet TSV row with artifacts, plan, and profile data', () => {
  const realRow =
    '12/27/2026 18:55:41\tolatifede@gmail.com\tDavid Olatifede\tMale\tIT security analyst, junior SOC analyst, junior cyber defense analyst \tInformation Technology\tCybersecurity, IT, Networking\t+13373267729\t1008 ivy meadow ln. Pinehurst, TX. 77362\tYes\tBlack or African American\tNo\tNo\tYes\tNone\tN/A\tNo\tNo\tN/A\tAny company\tAny\tMinimum 50k annually\tRemote, Hybrid\tContract, Full time\tHouston TX\t3 Months\tYes\t\t\thttps://drive.google.com/open?id=1s5Ycroo2uT96qVs8jqOE43nF943Hsoa2\tAccept\tNone\t4+ years\t1 - Go all out and over elaborate/exaggerate my skills to match job description\t12/18/1995\tGreen Card or Permanent Resident\tUnsure what is needed\tSOC analyst, cyber defense analyst\tRemote, hybrid (houston TX)\tJunior\t\t\thttps://drive.google.com/drive/folders/1sos-iU1zQL4Web5S2-qaw_IfAGIg_NLt\thttps://docs.google.com/spreadsheets/d/1xVMoCD04S86qIMBK9t9xYv94vsUtMugEtC3tZJGuv2U/edit?usp=drivesdk\thttps://drive.google.com/drive/folders/1w4Ot8Bn6XYpPZRq4lx8-_oJzsVP3BFuH\t\t\t\tNot Paid\tSelect Pricing\t\t1\t#VALUE!';

  const parsed = parseClientSheetInput(realRow);
  assert.equal(parsed.length, 1);

  const client = parsed[0];
  assert.equal(client.email, 'olatifede@gmail.com');
  assert.equal(client.fullName, 'David Olatifede');
  assert.equal(client.gender, 'Male');
  assert.equal(client.phone, '+13373267729');
  assert.equal(client.plan, 'quarterly');
  assert.equal(client.portfolioUrl, '');
  assert.equal(client.linkedinUrl, '');
  assert.equal(
    client.mainFolderUrl,
    'https://drive.google.com/drive/folders/1sos-iU1zQL4Web5S2-qaw_IfAGIg_NLt'
  );
  assert.equal(
    client.trackingSheetUrl,
    'https://docs.google.com/spreadsheets/d/1xVMoCD04S86qIMBK9t9xYv94vsUtMugEtC3tZJGuv2U/edit?usp=drivesdk'
  );
  assert.equal(
    client.resumeFolderUrl,
    'https://drive.google.com/drive/folders/1w4Ot8Bn6XYpPZRq4lx8-_oJzsVP3BFuH'
  );
  assert.equal(client.onboardingAnswers.workAuthorization, 'Green Card or Permanent Resident');
  assert.equal(client.onboardingAnswers.salaryExpectation, 'Minimum 50k annually');
  assert.equal(client.onboardingAnswers.yearsExperience, '4+ years');
});

test('parses second real ApplyLoop Google Sheet TSV row with Paid + Professional - Standard trailing columns', () => {
  const row2 =
    "6/25/2026 5:02:34\tshayotaiwo@gmail.com\tOluwasayo Taiwo\tMale\tSenior Product Manager\tRetail Advertising, Software Engineering\tRecommendations Systems, Data and Analytics Products, User Facing Experiences\t734-945-5770\t2318 SW Expedition St. House 1. Bentonville, Arkansas. 72713\tNo\tBlack or African American\tNo\tNo\tYes\tNo\tN/A\tNo\tNo\tN/A\tAll of em. I'm super open. Walmart, Anthropic, Gemini, Anthropic\tall of em haha. jobs.80000hours.org, google jobs, linkedin, builtin. I can find more sites and share later if you'd like\t$250k for base salary. $350k for total compensation. I'm happy to compromise for the right situation.\tRemote, Hybrid, On-site\tFull time\tFor Onsite- EST and CST timezones. Open to remote at all locations\tI'll take what I get\tYes\t\t\thttps://drive.google.com/open?id=1vYRmXfgAYI2oVGoHo7qremUO-_zdKjjp\tAccept\tN/A\t12 years\t0.5 - Limited Exaggeration  (Few modifications needed for resume)\t5/25/1991\tGreen Card or Permanent Resident\tGod\tStaff Product Manager, Principal Product Manager, Forward Deployed Engineer, AI Models/Safety/Policy\tLocation: EST or CST timezone. Open to everything remote. Open to startups or big corporate. I will like to get a job helping shape experiences at the edge of the ML/AI technological landscape. The more challenging the problem, the more exciting it is for me\t\t\t\thttps://drive.google.com/drive/folders/1gkv01hii4Oe_SmDUQfPL0Db3nD7Df1h5\thttps://docs.google.com/spreadsheets/d/1PVAnXdn8QqBk-i9wEaAA2isq2HmRlIpH4SndvANC3RE/edit?usp=drivesdk\thttps://drive.google.com/drive/folders/1IwXQo2IIwHJPZQtM9oEnLQ3iY0Q-S-2Z\tPricing 1\tPaid\tProfessional - Standard\t200\t$200\t3\t1157\t1.926666667\t\t\t\t";

  const parsed = parseClientSheetInput(row2);
  assert.equal(parsed.length, 1);

  const client = parsed[0];
  assert.equal(client.email, 'shayotaiwo@gmail.com');
  assert.equal(client.fullName, 'Oluwasayo Taiwo');
  assert.equal(client.gender, 'Male');
  assert.equal(client.phone, '734-945-5770');
  assert.equal(client.plan, 'standard');
  assert.equal(client.paymentStatus, 'Paid');
  assert.equal(
    client.mainFolderUrl,
    'https://drive.google.com/drive/folders/1gkv01hii4Oe_SmDUQfPL0Db3nD7Df1h5'
  );
  assert.equal(
    client.trackingSheetUrl,
    'https://docs.google.com/spreadsheets/d/1PVAnXdn8QqBk-i9wEaAA2isq2HmRlIpH4SndvANC3RE/edit?usp=drivesdk'
  );
  assert.equal(
    client.resumeFolderUrl,
    'https://drive.google.com/drive/folders/1IwXQo2IIwHJPZQtM9oEnLQ3iY0Q-S-2Z'
  );
  assert.equal(client.onboardingAnswers.yearsExperience, '12 years');
  assert.equal(client.onboardingAnswers.workAuthorization, 'Green Card or Permanent Resident');
});

test('parses headered CSV sheet with multiple rows', () => {
  const csv = [
    'Email,Full Name,Phone,Plan,Main Client Folder,Resume Folder,Application Tracking Sheet',
    'jane@example.com,Jane Doe,+15551112222,Premium,https://drive.google.com/drive/folders/main1,https://drive.google.com/drive/folders/res1,https://docs.google.com/spreadsheets/d/sheet1/edit',
    'bob@example.com,Bob Smith,+447700900123,Basic,https://drive.google.com/drive/folders/main2,https://drive.google.com/drive/folders/res2,https://docs.google.com/spreadsheets/d/sheet2/edit',
  ].join('\n');

  const parsed = parseClientSheetInput(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].plan, 'premium');
  assert.equal(parsed[0].mainFolderUrl, 'https://drive.google.com/drive/folders/main1');
  assert.equal(parsed[1].email, 'bob@example.com');
  assert.equal(parsed[1].plan, 'basic');
});
