/** What SFU calls each subject code, from "Courses by Subject" in the Spring 2027 calendar. ACMA is from an older one, since RISK replaced it. */
const NAMES: Record<string, string> = {
  ACMA: 'Actuarial Mathematics', ALS: 'Applied Legal Studies', APMA: 'Applied Mathematics', APSC: 'Applied Sciences', ARAB: 'Arabic', ARCH: 'Archaeology',
  BISC: 'Biological Sciences', BPK: 'Biomedical Physiology and Kinesiology', BUS: 'Business Administration',
  CA: 'Contemporary Arts', CAT: 'Communication, Art and Technology Co-op', CENV: 'Environment Co-op', CHEM: 'Chemistry', CHIN: 'Chinese', CMNS: 'Communication', CMPT: 'Computing Science', COGS: 'Cognitive Science', CRIM: 'Criminology',
  DATA: 'Data Science', DIAL: 'Dialogue', DMED: 'Digital Media',
  EASC: 'Earth Sciences', ECON: 'Economics', EDPR: 'Education Professional', EDUC: 'Education', ENGL: 'English', ENSC: 'Engineering Science', ENV: 'Environment', ETEC: 'Educational Technology and Learning', EVSC: 'Environmental Science',
  FAL: 'Foundations of Academic Literacy', FAN: 'Foundations of Analytical and Quantitative Reasoning', FASS: 'Faculty of Arts and Social Sciences', FREN: 'French',
  GA: 'Global Asia', GEOG: 'Geography', GERM: 'German', GERO: 'Gerontology', GRAD: 'Graduate Studies', GRK: 'Greek', GS: 'General Studies', GSWS: 'Gender, Sexuality, and Women’s Studies',
  HIST: 'History', HSCI: 'Health Sciences', HUM: 'Global Humanities',
  IAT: 'Interactive Arts and Technology', INDG: 'Indigenous Studies', INLG: 'Indigenous Languages', INS: 'Individualized Interdisciplinary Studies', IS: 'International Studies', ITAL: 'Italian',
  JAPN: 'Japanese',
  LANG: 'Language', LBRL: 'Liberal Arts', LBST: 'Labour Studies', LING: 'Linguistics', LS: 'Liberal Studies',
  MACM: 'Mathematics and Computing Science', MASC: 'Marine Science', MATH: 'Mathematics', MBB: 'Molecular Biology and Biochemistry', MEDS: 'Medicine', MHSS: 'Medical Humanities and Social Sciences', MSE: 'Mechatronic Systems Engineering', MTEC: 'Management and Technology',
  NEUR: 'Neuroscience', NUSC: 'Nuclear Science', ONC: 'Oncology',
  PERS: 'Persian', PHIL: 'Philosophy', PHYS: 'Physics', PLAN: 'Planning', PLCY: 'Public Policy', POL: 'Political Science', PSYC: 'Psychology', PUB: 'Publishing', PUNJ: 'Punjabi',
  PORT: 'Portuguese', REM: 'Resource and Environmental Management', RISK: 'Actuarial and Risk Sciences',
  SA: 'Sociology and Anthropology', SCI: 'Science', SD: 'Sustainable Development', SDA: 'Social Data Analytics', SEE: 'Sustainable Energy Engineering', SPAN: 'Spanish', STAT: 'Statistics',
  TEKX: 'Technology', URB: 'Urban Studies', WL: 'World Literature',
}

/** Empty for a code SFU adds later, so the page shows the code alone. */
export const subjectName = (code: string): string => NAMES[code] ?? ''
