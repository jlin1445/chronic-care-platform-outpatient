export interface CarePlanDraft {
  title: string;
  goals: string[];
  monitoring: string[];
  lifestyle: string[];
  education: string[];
  followUp?: string;
  escalation?: string;
  notes?: string;
  requiresReview: boolean;
  generatedAt: string;
  sourceVersion: string;
  knowledgeRefs: Array<{
    diseaseId: string;
    sectionKey: string;
    version: string;
    reviewDue: string;
  }>;
}

export const CARE_PLAN_PREFILL_EVENT = 'care-plan:prefill';

export const NUTRITION_PREFILL_EVENT = 'care-plan:nutrition-prefill';

export interface NutritionPrefill {
  lifestyle: string[];
  notes?: string;
  dietPlan?: Record<string, unknown>;
}
