import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractGoogleDriveFolderId,
  extractGoogleSpreadsheetId,
} from '../src/lib/integrations/googleWorkspaceSync.js';

test('extractGoogleDriveFolderId extracts folder IDs from Drive URLs', () => {
  assert.equal(
    extractGoogleDriveFolderId('https://drive.google.com/drive/folders/1w4Ot8Bn6XYpPZRq4lx8-_oJzsVP3BFuH'),
    '1w4Ot8Bn6XYpPZRq4lx8-_oJzsVP3BFuH'
  );
  assert.equal(
    extractGoogleDriveFolderId('https://drive.google.com/open?id=1sos-iU1zQL4Web5S2-qaw_IfAGIg_NLt'),
    '1sos-iU1zQL4Web5S2-qaw_IfAGIg_NLt'
  );
  assert.equal(extractGoogleDriveFolderId(''), null);
});

test('extractGoogleSpreadsheetId extracts spreadsheet IDs from Google Sheets URLs', () => {
  assert.equal(
    extractGoogleSpreadsheetId(
      'https://docs.google.com/spreadsheets/d/1xVMoCD04S86qIMBK9t9xYv94vsUtMugEtC3tZJGuv2U/edit?usp=drivesdk'
    ),
    '1xVMoCD04S86qIMBK9t9xYv94vsUtMugEtC3tZJGuv2U'
  );
  assert.equal(extractGoogleSpreadsheetId('not-a-sheet'), null);
});
