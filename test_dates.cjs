const test = require('node:test');
const assert = require('node:assert/strict');
const { isOptionalDate } = require('./assets/date-utils.js');

test('optional dates and valid calendar dates are accepted', () => {
  for (const value of [undefined, null, '', '2000-02-29', '2024-02-29', '1956-06-12', '0001-01-01']) {
    assert.equal(isOptionalDate(value), true, String(value));
  }
});

test('impossible dates, wrong formats and non-string values are rejected', () => {
  for (const value of ['1900-02-29', '2023-02-29', '2024-04-31', '2024-13-01', '2024-01-00', '0000-01-01', '20241225', '2024-2-01', '2024-01-01T00:00:00Z', '\\dddd-\\dd-\\dd', 2024, false]) {
    assert.equal(isOptionalDate(value), false, String(value));
  }
});
