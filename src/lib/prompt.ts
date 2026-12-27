import type { Language } from '@/data/types';

type Person = { name: string; relationship: string; purpose: string };

export const promptInEnglish = ({ name, relationship, purpose }: Person) =>
  [`This is ${name}${relationship ? `, your ${relationship.toLowerCase()}` : ''}.`, purpose && `They came to ${purpose}.`].filter(Boolean).join(' ');

// Fixed words for the choices on the visitor form and a few relationships nurses type, keyed by the English. Nothing here is machine translated.
// Both use the respectful plural. Hindi changes the verb for a daughter or wife; the other choices do not say, so none is guessed.
const hindi = {
  relationships: {
    Daughter: 'आपकी बेटी', Son: 'आपके बेटे', Spouse: 'आपके जीवनसाथी', Sibling: 'आपके भाई-बहनों में से एक', Friend: 'आपके दोस्त',
    Neighbour: 'आपके पड़ोसी', Neighbor: 'आपके पड़ोसी', Husband: 'आपके पति', Wife: 'आपकी पत्नी',
  } as Record<string, string>,
  purposes: {
    'spend time together': 'आपके साथ समय बिताने', 'share a meal': 'आपके साथ खाना खाने',
    'bring family photographs': 'परिवार की तस्वीरें लेकर', 'celebrate a birthday': 'जन्मदिन मनाने',
  } as Record<string, string>,
};
const telugu = {
  relationships: {
    Daughter: 'మీ కూతురు', Son: 'మీ కొడుకు', Spouse: 'మీ జీవిత భాగస్వామి', Sibling: 'మీ తోబుట్టువు', Friend: 'మీ ఫ్రెండ్',
    Neighbour: 'మీ పొరుగువారు', Neighbor: 'మీ పొరుగువారు', Husband: 'మీ భర్త', Wife: 'మీ భార్య',
  } as Record<string, string>,
  purposes: {
    'spend time together': 'మీతో సమయం గడపడానికి', 'share a meal': 'మీతో కలిసి భోజనం చేయడానికి',
    'bring family photographs': 'కుటుంబ ఫోటోలు తీసుకుని', 'celebrate a birthday': 'పుట్టినరోజు జరుపుకోవడానికి',
  } as Record<string, string>,
};

// Said in place of a reason the nurse typed.
const VISIT = 'see you';

type Said = {
  text: string; language: Language;
  english: string; // what `text` says, for a nurse who does not read the language
  leftOut: string[]; // typed words with no translation
};

// The sentence the patient hears, always in their language. Typed words without a translation are left out
// and listed for the nurse, so nothing is guessed.
export function promptIn(language: Language, person: Person): Said {
  const words = language === 'hi-IN' ? hindi : language === 'te-IN' ? telugu : null;
  if (!words) return { text: promptInEnglish(person), language: 'en-IN', english: promptInEnglish(person), leftOut: [] };
  const { name } = person;
  // A typed "neighbour" finds the same words as "Neighbour".
  const key = person.relationship.charAt(0).toUpperCase() + person.relationship.slice(1).toLowerCase();
  const relationship = words.relationships[key];
  const purpose = words.purposes[person.purpose];
  const leftOut = [relationship ? '' : person.relationship, purpose ? '' : person.purpose].filter(Boolean);
  const english = promptInEnglish({ name, relationship: relationship ? person.relationship : '', purpose: purpose ? person.purpose : VISIT });
  if (language === 'te-IN') {
    return { text: `వీరు ${name}${relationship ? `, ${relationship}` : ''}. వీరు ${purpose ?? 'మిమ్మల్ని కలవడానికి'} వచ్చారు.`, language, english, leftOut };
  }
  const came = key === 'Daughter' || key === 'Wife' ? 'आई' : 'आए';
  return { text: `ये ${name} हैं${relationship ? `, ${relationship}` : ''}। ये ${purpose ?? 'आपसे मिलने'} ${came} हैं।`, language, english, leftOut };
}
