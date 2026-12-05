/* Shared by browser validation and the date regression tests. */
(function (root) {
  'use strict';
  function isOptionalDate(value) {
    if (value == null || value === '') return true;
    if (typeof value !== 'string') return false;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    if (year < 1 || month < 1 || month > 12 || day < 1) return false;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  }
  if (typeof module === 'object' && module.exports) module.exports = { isOptionalDate };
  else root.FamilyDates = { isOptionalDate };
})(typeof window === 'object' ? window : globalThis);
