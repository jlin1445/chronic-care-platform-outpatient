import { Injectable, NotFoundException } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { StoreService } from '../store/store.service';

@Injectable()
export class FhirService {
  constructor(
    private readonly store: StoreService,
    private readonly config: AppConfigService,
  ) {}

  capabilityStatement() {
    return {
      resourceType: 'CapabilityStatement',
      status: 'active',
      date: new Date().toISOString(),
      kind: 'instance',
      software: { name: '顺心健康慢病协同管理平台' },
      implementation: { description: 'Read-only patient index endpoint' },
      fhirVersion: '4.0.1',
      format: ['json'],
      rest: [
        {
          mode: 'server',
          resource: [
            {
              type: 'Patient',
              interaction: [{ code: 'read' }],
              operation: [{ name: 'everything', definition: 'Patient/$everything' }],
            },
            { type: 'Condition', interaction: [{ code: 'read' }] },
            { type: 'Observation', interaction: [{ code: 'read' }] },
            { type: 'CarePlan', interaction: [{ code: 'read' }] },
          ],
        },
      ],
    };
  }

  async patient(id: string) {
    const patient =
      (await this.store.getPatient(id)) ??
      (await this.store.getPatientById(id));
    if (!patient) throw new NotFoundException('Patient not found');
    const organization = patient.organizationId
      ? this.config.getOrg(patient.organizationId)
      : undefined;
    return {
      resourceType: 'Patient',
      id: patient.id,
      meta: { lastUpdated: patient.createdAt },
      identifier: [{ system: 'urn:shunxin:patient-id', value: patient.id }],
      active: true,
      name: [{ text: patient.name }],
      gender:
        {
          male: 'male',
          female: 'female',
          other: 'other',
        }[String(patient.sex)] ?? 'unknown',
      birthDate: patient.birthDate ?? undefined,
      managingOrganization: patient.organizationId
        ? {
            identifier: {
              system: 'urn:shunxin:organization-id',
              value: patient.organizationId,
            },
            display: organization?.name ?? patient.organizationId,
          }
        : undefined,
    };
  }

  async patientEverything(id: string) {
    const patient =
      (await this.store.getPatient(id)) ??
      (await this.store.getPatientById(id));
    if (!patient) throw new NotFoundException('Patient not found');
    const [patientResource, measurements, plans] = await Promise.all([
      this.patient(id),
      this.store.listMeasurements(patient.id),
      this.store.listCarePlans(patient.id),
    ]);
    const conditions = (patient.diseases ?? []).map((disease) => ({
      resourceType: 'Condition',
      id: `condition-${patient.id}-${disease}`,
      clinicalStatus: {
        coding: [
          {
            system: 'http://terminology.hl7.org/CodeSystem/condition-clinical',
            code: 'active',
          },
        ],
      },
      code: { text: disease },
      subject: { reference: `Patient/${patient.id}` },
    }));
    const observations = measurements.flatMap((measurement) => {
      const components = Object.entries(measurement.values ?? {})
        .filter(([, value]) => typeof value === 'number')
        .map(([code, value]) => ({
          code: { text: code },
          valueQuantity: {
            value: value as number,
            unit: measurement.unit ?? undefined,
          },
        }));
      return [
        {
          resourceType: 'Observation',
          id: measurement.id,
          status: 'final',
          category: [
            {
              coding: [
                {
                  system:
                    'http://terminology.hl7.org/CodeSystem/observation-category',
                  code: 'vital-signs',
                },
              ],
            },
          ],
          code: { text: measurement.type },
          subject: { reference: `Patient/${patient.id}` },
          effectiveDateTime: measurement.measuredAt,
          valueQuantity:
            components.length === 1
              ? components[0].valueQuantity
              : undefined,
          component: components.length > 1 ? components : undefined,
        },
      ];
    });
    const carePlans = plans.map((plan) => ({
      resourceType: 'CarePlan',
      id: plan.id,
      status:
        plan.status === 'active'
          ? 'active'
          : plan.status === 'closed'
            ? 'completed'
            : 'draft',
      intent: 'plan',
      title: plan.title,
      subject: { reference: `Patient/${patient.id}` },
      period: { start: plan.startAt ?? undefined },
      description: plan.goals?.join('；') || undefined,
      created: plan.createdAt,
      meta: { lastUpdated: plan.updatedAt },
    }));
    return {
      resourceType: 'Bundle',
      type: 'collection',
      timestamp: new Date().toISOString(),
      entry: [
        { resource: patientResource },
        ...conditions.map((resource) => ({ resource })),
        ...observations.map((resource) => ({ resource })),
        ...carePlans.map((resource) => ({ resource })),
      ],
    };
  }
}
