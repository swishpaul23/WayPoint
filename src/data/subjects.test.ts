import { describe, expect, it } from 'vitest'
import demo from '../demo/courses.json'
import { subjectName } from './subjects'

// Every subject in the live catalog on 2026-12-31.
const LIVE = 'ACMA APSC ARAB ARCH BISC BPK BUS CA CAT CENV CHEM CHIN CMNS CMPT COGS CRIM DATA DIAL EASC ECON EDUC ENGL ENSC ENV EVSC FAL FAN FASS FREN GA GEOG GERM GERO GRK GSWS HIST HSCI HUM IAT INDG INLG IS ITAL JAPN LANG LBST LING MACM MASC MATH MBB MEDS MHSS MSE NUSC PERS PHIL PHYS PLAN PLCY POL PORT PSYC PUB PUNJ REM RISK SA SCI SD SDA SEE SPAN STAT TEKX URB WL'

describe('subject names', () => {
  it('names every subject in the catalog', () => {
    const codes = [...LIVE.split(' '), ...Object.keys(demo).map((c) => c.split(' ')[0]!)]
    expect(codes.filter((c) => !subjectName(c))).toEqual([])
  })
  it('leaves an unknown code without a name', () => expect(subjectName('ZZZ')).toBe(''))
})
