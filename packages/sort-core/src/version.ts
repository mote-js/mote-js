/**
 * Package identity, written down once and reused by every rule `meta`.
 * `src/tests/version.test.ts` fails the build if these literals drift from `package.json`.
 */
const SORT_CORE_NAME = '@mote-js/sort-core';

const SORT_CORE_VERSION = '0.2.1';

export { SORT_CORE_NAME, SORT_CORE_VERSION };
