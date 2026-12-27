import { describe, expect, it } from 'vitest';
import { copy } from '@/constants/copy';
import { promptIn } from './prompt';

const meera = { name: 'Meera', relationship: 'Daughter', purpose: 'share a meal' };

describe('the sentence the patient hears', () => {
  it('is said in the chosen language', () => {
    expect(promptIn('en-IN', meera).text).toBe('This is Meera, your daughter. They came to share a meal.');
    expect(promptIn('hi-IN', meera)).toMatchObject({ language: 'hi-IN', text: 'ये Meera हैं, आपकी बेटी। ये आपके साथ खाना खाने आई हैं।' });
    expect(promptIn('te-IN', meera)).toMatchObject({ language: 'te-IN', text: 'వీరు Meera, మీ కూతురు. వీరు మీతో కలిసి భోజనం చేయడానికి వచ్చారు.' });
  });
  it('covers every choice on the form', () => {
    const relationships = copy.visitor.relationships.filter((r) => r !== 'Other');
    for (const language of ['hi-IN', 'te-IN'] as const) {
      for (const relationship of relationships) {
        for (const purpose of copy.visitor.purposes) expect(promptIn(language, { name: 'A', relationship, purpose }).leftOut).toEqual([]);
      }
    }
  });
  it('keeps the patient’s language for a typed relationship', () => {
    expect(promptIn('te-IN', { name: 'Tribhuvan', relationship: 'neighbour', purpose: 'celebrate a birthday' })).toMatchObject({
      language: 'te-IN', text: 'వీరు Tribhuvan, మీ పొరుగువారు. వీరు పుట్టినరోజు జరుపుకోవడానికి వచ్చారు.', leftOut: [],
    });
  });
  it('leaves out typed words it cannot translate, and tells the nurse', () => {
    expect(promptIn('hi-IN', { ...meera, purpose: 'fix the radio' })).toEqual({
      language: 'hi-IN', text: 'ये Meera हैं, आपकी बेटी। ये आपसे मिलने आई हैं।',
      english: 'This is Meera, your daughter. They came to see you.', leftOut: ['fix the radio'],
    });
    expect(promptIn('te-IN', { ...meera, relationship: 'Yoga teacher' })).toMatchObject({
      text: 'వీరు Meera. వీరు మీతో కలిసి భోజనం చేయడానికి వచ్చారు.', leftOut: ['Yoga teacher'],
    });
  });
});
