import { createHash } from 'node:crypto';

/** Sentinel stored in User.passwordResetHash while an admin approval is pending. */
export const PATIENT_PASSWORD_RESET_PENDING = createHash('sha256')
  .update('patient-admin-approval-pending')
  .digest('hex');

export const PATIENT_DEFAULT_PASSWORD = '12345678';
