import { Medication } from '../store/store.types';

function normalize(value: string): string {
  return value.toLowerCase().replace(/[\s·\-（）()]/g, '');
}

/**
 * Very conservative, name-only allergy warning. It intentionally does not
 * claim pharmacological cross-reactivity; clinicians must verify ingredients.
 */
export function withAllergyWarnings(
  medications: Medication[],
  allergies: string[],
): Array<Medication & { allergyWarning?: string }> {
  const normalizedAllergies = allergies
    .map((item) => ({ label: item, key: normalize(item) }))
    .filter((item) => item.key.length >= 2);

  return medications.map((medication) => {
    const name = normalize(medication.name);
    const match = normalizedAllergies.find(
      (allergy) =>
        name.includes(allergy.key) || allergy.key.includes(name),
    );
    return {
      ...medication,
      allergyWarning: match
        ? `可能与过敏史「${match.label}」相关；请核对药品成分并咨询医生。`
        : undefined,
    };
  });
}
