// Production Next.js UI with synthetic browser responses. Never connect to a Supabase project.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const base = 'http://127.0.0.1:31764';
const profile = { id:'00000000-0000-4000-8000-000000000112', role:'user_client',
  account_status:'active', full_name:'Example Client', email:'client@example.test' };
const row = { id:'00000000-0000-4000-8000-000000000123', number:'#123', company:'Sample Industries',
  position:'Developer', status:'Interview Scheduled', location:'Detroit', appliedAt:new Date().toISOString(),
  resumeName:'Test.pdf', jobDetails:[], clientApprovalStatus:'pending' };
const page = await browser.newPage({ viewport:{ width:1280, height:880 } });
page.setDefaultTimeout(7000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
let decision;
let reportUnavailable = false;
let outage = false;
await page.route('**/*', route => {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;
  const json = (value, status=200) => route.fulfill({ status, json:value });
  if (url.origin === 'http://127.0.0.1:54321') {
    if (path.endsWith('/token')) return json({ user:profile, access_token:'test-only', refresh_token:'sample', expires_in:3600, token_type:'bearer' });
    return json(profile);
  }
  if (url.origin !== base) return route.abort();
  if (!path.startsWith('/api/')) return route.continue();
  if (path === '/api/audits/analytics') {
    assert.equal(url.searchParams.get('days'), '7');
    if (reportUnavailable) return json({error:'Report unavailable'},503);
    return json({refreshedAt:new Date().toISOString(),summary:{totalAudits:0,passed:0,revisionRequested:0,escalated:0},
      reviews:[],teamQualityScores:[],historyGaps:0});
  }
  if (path === '/api/audits') return json({audits:[]});
  if (path === '/api/applications') {
    if (outage) return json({error:'Search unavailable.'},503);
    const matches = url.searchParams.get('search') !== 'absent';
    return json({ applications:matches ? [row] : [], summary:{ completed:4, limit:12, matching:matches ? 1 : 0,
      totalApplications:1, persistedApplications:1, counts:{'Interview Scheduled':1},pending:[row] } });
  }
  if (path.endsWith('/approve')) {
    decision = request.postDataJSON();
    return json({ approval:{ status:'approved', approvedAt:new Date().toISOString(),message:'Client approved' } });
  }
  if (path.endsWith('/resume-pdf')) return json({error:'Missing'},404);
  if (path.endsWith(row.id)) return json({ application:row, messages:[] });
  return json({});
});
try {
  await page.goto(base + '/auth/login');
  await page.getByLabel('Email address').fill(profile.email);
  await page.getByLabel('Password', {exact:true}).fill('Synthetic-test-only');
  await page.getByRole('button',{name:'Sign in'}).click();
  await page.getByText('8 remaining').waitFor();
  await page.setViewportSize({width:390,height:844});
  const launch = page.getByRole('button',{name:'Open navigation'});
  await launch.waitFor();
  assert.equal(await page.locator('#client-navigation').isVisible(),false);
  await launch.click();
  await page.getByRole('button',{name:'Close navigation'}).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label')==='Open navigation');
  await page.getByRole('link',{name:'Open Developer at Sample Industries'}).waitFor();
  assert.equal(await page.locator('table').first().isVisible(),false);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  outage = true;
  await page.getByLabel('Search applications').fill('attempt');
  await page.getByText(/last confirmed totals/).waitFor();
  await page.getByText('8 remaining').waitFor();
  await page.getByRole('button',{name:'Try again',exact:true}).waitFor();
  outage = false;
  await page.getByRole('button',{name:'Retry',exact:true}).click();
  await page.getByText(/last confirmed totals/).waitFor({state:'hidden'});
  await page.setViewportSize({width:1280,height:880});
  await page.getByLabel('Search applications').fill('absent');
  await page.getByText(/No applications match/).waitFor();
  await page.getByText('Review documents →').click();
  await page.getByText('Test.pdf').click();
  await page.getByText(/Submitted resume unavailable/).waitFor();
  const opener = page.getByRole('button',{name:'Review application'});
  await opener.click();
  const dialog = page.getByRole('dialog',{name:'Developer at Sample Industries'});
  await dialog.waitFor();
  for (let i=0;i<5;i++) {
    await page.keyboard.press('Tab');
    assert.ok(await dialog.evaluate(node => node.contains(document.activeElement)));
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.ok(await opener.evaluate(node => node === document.activeElement));
  await page.setViewportSize({width:390,height:844});
  await opener.click();
  await dialog.getByText('Request changes').click();
  await dialog.getByRole('textbox').fill('Correct the job title');
  await dialog.getByText('Back',{exact:true}).click();
  await dialog.getByText('Approve application').click();
  await page.getByRole('button',{ name:'Approved', exact:true }).waitFor();
  assert.deepEqual(decision, {action:'approve_client',notes:'',round:0});
  assert.deepEqual(errors,[]);
  console.log('Client dashboard, search, download error, dialog keyboard navigation and mobile approval passed.');
  profile.role = 'team_auditor';
  await page.setViewportSize({width:1280,height:880});
  await page.goto(base + '/team-auditor');
  await page.getByText('No reviews assigned in the last seven days.').waitFor();
  reportUnavailable = true;
  await page.getByRole('button',{name:'Refresh metrics'}).click();
  await page.getByText('Report unavailable').waitFor();
  assert.equal(await page.getByText('No reviews assigned in the last seven days.').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Auditor dashboard distinguishes no activity from report failure.');
} catch(error) {
  console.error(errors, (await page.locator('body').innerText()).slice(-600));
  throw error;
} finally { await browser.close(); }
