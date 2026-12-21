import {
  classifyPartnerServiceCategory,
} from './partner.service';

describe('classifyPartnerServiceCategory', () => {
  it('classifies psychological care without diagnosing', () => {
    expect(classifyPartnerServiceCategory('心理关怀：最近情绪低落、睡眠差')).toBe(
      'psych',
    );
    expect(classifyPartnerServiceCategory('PHQ-2 筛查随访')).toBe('psych');
  });

  it('classifies education and lifestyle content', () => {
    expect(classifyPartnerServiceCategory('健康教育：低盐饮食')).toBe(
      'education',
    );
    expect(classifyPartnerServiceCategory('运动处方复评')).toBe('education');
  });

  it('defaults routine contacts to follow-up', () => {
    expect(classifyPartnerServiceCategory('电话联系患者了解近况')).toBe(
      'follow_up',
    );
    expect(classifyPartnerServiceCategory('')).toBe('follow_up');
  });
});
