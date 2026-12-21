import { FhirService } from './fhir.service';

function makeService() {
  const patient = {
    id: 'pat-test',
    userId: 'usr-test',
    tenantId: 'tenant',
    organizationId: 'org-1',
    residentOrgId: 'org-1',
    name: '测试患者',
    sex: 'female',
    birthDate: '1960-01-01',
    diseases: ['hypertension', 'type_2_diabetes'],
    consents: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const store = {
    getPatient: async () => patient,
    getPatientById: async () => patient,
    listMeasurements: async () => [
      {
        id: 'meas-1',
        patientId: 'pat-test',
        type: 'blood_pressure',
        measuredAt: '2026-01-02T00:00:00.000Z',
        source: 'home',
        values: { systolic: 130, diastolic: 80 },
        unit: 'mmHg',
        evaluation: { status: 'above_target', message: '', nextAction: 'recheck' },
        createdAt: '2026-01-02T00:00:00.000Z',
      },
    ],
    listCarePlans: async () => [
      {
        id: 'plan-1',
        patientId: 'pat-test',
        title: '高血压管理计划',
        version: 1,
        status: 'active',
        createdBy: 'usr-gp',
        goals: ['血压 < 130/80'],
        monitoring: ['每周测血压'],
        lifestyle: [],
        education: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-03T00:00:00.000Z',
        startAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  };
  const config = { getOrg: () => ({ id: 'org-1', name: '测试机构' }) };
  return new FhirService(store as any, config as any);
}

describe('FhirService', () => {
  it('maps a patient to FHIR Patient', async () => {
    const resource = await makeService().patient('pat-test');
    expect(resource.resourceType).toBe('Patient');
    expect(resource.identifier?.[0].value).toBe('pat-test');
    expect(resource.gender).toBe('female');
    expect(resource.managingOrganization?.display).toBe('测试机构');
  });

  it('builds $everything with Condition, Observation and CarePlan', async () => {
    const bundle = await makeService().patientEverything('pat-test');
    expect(bundle.resourceType).toBe('Bundle');
    const types = bundle.entry.map((entry) => entry.resource.resourceType);
    expect(types).toContain('Patient');
    expect(types).toContain('Condition');
    expect(types).toContain('Observation');
    expect(types).toContain('CarePlan');
    const observation = bundle.entry.find(
      (entry) => entry.resource.resourceType === 'Observation',
    )?.resource as any;
    expect(observation.component).toHaveLength(2);
    expect(observation.subject.reference).toBe('Patient/pat-test');
  });

  it('declares the supported resources', () => {
    const statement = makeService().capabilityStatement();
    expect(statement.resourceType).toBe('CapabilityStatement');
    const resources = statement.rest[0].resource.map((item) => item.type);
    expect(resources).toEqual(
      expect.arrayContaining(['Patient', 'Condition', 'Observation', 'CarePlan']),
    );
  });
});
