export interface SignLanguage {
  code: string;
  name: string;
  abbreviation: string;
  region: string;
  initials: string;
  resourceUrl: string;
  resourceName: string;
  resourceType:
    'Community dictionary' | 'University corpus' | 'Government dictionary' | 'Learning platform';
}

// This is a discovery list, not a ranking: sign languages are distinct natural languages,
// and there is no single global popularity ranking or universal sign vocabulary.
export const SIGN_LANGUAGES: SignLanguage[] = [
  {
    code: 'asl',
    name: 'American Sign Language',
    abbreviation: 'ASL',
    region: 'AQSH · Kanada qismlari',
    initials: 'AS',
    resourceUrl: 'https://aslsignbank.haskins.yale.edu/',
    resourceName: 'ASL Signbank · Yale / UConn',
    resourceType: 'University corpus',
  },
  {
    code: 'bsl',
    name: 'British Sign Language',
    abbreviation: 'BSL',
    region: 'Buyuk Britaniya',
    initials: 'BS',
    resourceUrl: 'https://bslsignbank.ucl.ac.uk/dictionary/search/',
    resourceName: 'BSL SignBank · UCL',
    resourceType: 'University corpus',
  },
  {
    code: 'auslan',
    name: 'Australian Sign Language',
    abbreviation: 'Auslan',
    region: 'Avstraliya',
    initials: 'AU',
    resourceUrl: 'https://auslan.org.au/dictionary/search/',
    resourceName: 'Auslan Signbank',
    resourceType: 'Community dictionary',
  },
  {
    code: 'nzsl',
    name: 'New Zealand Sign Language',
    abbreviation: 'NZSL',
    region: 'Yangi Zelandiya',
    initials: 'NZ',
    resourceUrl: 'https://www.nzsl.nz/',
    resourceName: 'NZSL Online · Victoria University of Wellington',
    resourceType: 'University corpus',
  },
  {
    code: 'ins',
    name: 'Indian Sign Language',
    abbreviation: 'ISL',
    region: 'Hindiston',
    initials: 'IN',
    resourceUrl: 'https://islrtc.nic.in/isl-dictionary/',
    resourceName: 'ISL Dictionary · Government of India',
    resourceType: 'Government dictionary',
  },
  {
    code: 'lsf',
    name: 'French Sign Language',
    abbreviation: 'LSF',
    region: 'Fransiya',
    initials: 'FR',
    resourceUrl: 'https://lsfdico.injs-metz.fr/',
    resourceName: 'LSF DICO · INJS Metz',
    resourceType: 'Learning platform',
  },
  {
    code: 'dgs',
    name: 'German Sign Language',
    abbreviation: 'DGS',
    region: 'Germaniya',
    initials: 'DE',
    resourceUrl: 'https://www.sign-lang.uni-hamburg.de/dgs-korpus/dictionary-dw-dgs.html',
    resourceName: 'DGS-Korpus · University of Hamburg',
    resourceType: 'University corpus',
  },
  {
    code: 'jsl',
    name: 'Japanese Sign Language',
    abbreviation: 'JSL',
    region: 'Yaponiya',
    initials: 'JP',
    resourceUrl: 'https://signs.io/en/',
    resourceName: 'Signs I/O · Deaf native JSL instructors',
    resourceType: 'Learning platform',
  },
  {
    code: 'csl',
    name: 'Chinese Sign Language',
    abbreviation: 'CSL · ZGS',
    region: 'Xitoy',
    initials: 'CN',
    resourceUrl: 'https://www.spreadthesign.com/en.us/search/',
    resourceName: 'SpreadTheSign · CSL video dictionary',
    resourceType: 'Community dictionary',
  },
  {
    code: 'bzs',
    name: 'Brazilian Sign Language',
    abbreviation: 'Libras',
    region: 'Braziliya',
    initials: 'BR',
    resourceUrl: 'https://dicionario.ines.gov.br/',
    resourceName: 'Dicionário Libras · INES',
    resourceType: 'Government dictionary',
  },
  {
    code: 'uzsl',
    name: 'Uzbek Sign Language',
    abbreviation: 'UzSL',
    region: 'O‘zbekiston',
    initials: 'UZ',
    resourceUrl: 'https://www.surdoway.uz/en/dictionary',
    resourceName: 'SurdoWay · imo va daktilologiya lug‘ati',
    resourceType: 'Community dictionary',
  },
];

export const PERSONAL_LANGUAGE_CODE = 'personal';
export const getSignLanguage = (code?: string) =>
  SIGN_LANGUAGES.find((language) => language.code === code);

// Conversation mode only. The language stored on a personal sign stays "uzsl".
export const PERSONAL_UZSL_MODE = 'uzsl-personal';

export function personalLanguageForMode(mode: string): string {
  return mode === PERSONAL_UZSL_MODE ? 'uzsl' : mode;
}

export function personalSignsForMode<T extends { languageCode?: string }>(signs: T[], mode: string): T[] {
  if (mode === 'uzsl') return [];
  if (mode === 'all') return signs;
  const language = personalLanguageForMode(mode);
  return signs.filter(sign => (sign.languageCode || PERSONAL_LANGUAGE_CODE) === language);
}
