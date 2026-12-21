import { createHash } from 'node:crypto';
import { StoreService } from '../store/store.service';
import { PatientHandover } from '../store/store.types';

function userUuid(id: string): string {
  const bytes = createHash('sha256').update(`user:${id}`).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sameUser(value: string, userId: string): boolean {
  return value === userId || value === userUuid(userId);
}

function acceptedAt(item: PatientHandover): number {
  return new Date(item.acceptedAt ?? item.createdAt).getTime();
}

/**
 * A clinician who handed a patient away keeps record-level access only via
 * break-glass. Being a target of an older handover does not restore access
 * after they later hand the patient to someone else.
 */
export async function handedOffPatientIds(
  store: StoreService,
  userId: string,
): Promise<Set<string>> {
  if (!userId) return new Set();
  const accepted = (await store.listPatientHandovers()).filter(
    (item) => item.status === 'accepted',
  );
  const latest = new Map<string, PatientHandover>();
  const fromByPatient = new Map<string, Set<string>>();
  for (const item of accepted) {
    const previous = latest.get(item.patientId);
    if (!previous || acceptedAt(item) > acceptedAt(previous)) {
      latest.set(item.patientId, item);
    }
    const froms = fromByPatient.get(item.patientId) ?? new Set<string>();
    froms.add(item.fromUserId);
    fromByPatient.set(item.patientId, froms);
  }
  const excluded = new Set<string>();
  for (const [patientId, handover] of latest) {
    if (
      !sameUser(handover.toUserId, userId) &&
      [...(fromByPatient.get(patientId) ?? [])].some((value) =>
        sameUser(value, userId),
      )
    ) {
      excluded.add(patientId);
    }
  }
  return excluded;
}

export async function isHandedOffFrom(
  store: StoreService,
  userId: string,
  patientId: string,
): Promise<boolean> {
  return (await handedOffPatientIds(store, userId)).has(patientId);
}

export async function isPrimaryClinicianFor(
  store: StoreService,
  userId: string,
  patientId: string,
): Promise<boolean> {
  if (!userId) return false;
  const accepted = (await store.listPatientHandovers(patientId))
    .filter((item) => item.status === 'accepted')
    .sort((a, b) => acceptedAt(b) - acceptedAt(a));
  const latest = accepted[0];
  return Boolean(latest && sameUser(latest.toUserId, userId));
}
