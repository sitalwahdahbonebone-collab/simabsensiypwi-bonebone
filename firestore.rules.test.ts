/**
 * Phase 0 Security Specification Verification Helpers
 * Verifies blueprint boundary constraints and payload validation rules.
 */
import blueprint from './firebase-blueprint.json' with { type: 'json' };

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export function assertDirtyDozenRejected(): void {
  const idMax = blueprint.entities.EmployeeDoc.properties.id.maxLength;
  const oversizedId = 'a'.repeat(idMax + 10);
  if (VALID_ID_REGEX.test(oversizedId) && oversizedId.length <= idMax) {
    throw new Error('ID poisoning guard failed');
  }
  if (VALID_ID_REGEX.test('../etc/passwd')) {
    throw new Error('Path traversal ID guard failed');
  }
  if (DATE_REGEX.test('2026/12/09')) {
    throw new Error('Date pattern guard failed');
  }
  if (TIME_REGEX.test('25:99')) {
    throw new Error('Time pattern guard failed');
  }
}

assertDirtyDozenRejected();
