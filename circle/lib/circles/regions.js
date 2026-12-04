// Broad regions for the optional "Show my region" (23 Nov 2026). Based on the UN M49 subregions (with the
// intermediate regions for Africa and the Americas). The four Oceania subregions (Australia and New Zealand,
// Melanesia, Micronesia, Polynesia) are shown together as the UN region "Oceania", so no region name is or
// contains a country's name.
// Never finer than a subregion: a bubble may see a region, never a country, city or name.
const R = {
  'North Africa': 'DZ EG LY MA SD TN EH',
  'East Africa': 'BI KM DJ ER ET KE MG MW MU YT MZ RE RW SC SO SS UG TZ ZM ZW IO TF',
  'Central Africa': 'AO CM CF TD CG CD GQ GA ST',
  'Southern Africa': 'BW SZ LS NA ZA',
  'West Africa': 'BJ BF CV CI GM GH GN GW LR ML MR NE NG SH SN SL TG',
  'The Caribbean': 'AI AG AW BS BB VG KY CU DM DO GD GP HT JM MQ MS PR KN LC VC TT TC VI AN',
  'Central America': 'BZ CR SV GT HN MX NI PA',
  'South America': 'AR BO BR CL CO EC FK GF GY PY PE SR UY VE GS BV',
  'North America': 'BM CA GL PM US',
  'Central Asia': 'KZ KG TJ TM UZ',
  'East Asia': 'CN HK MO KP JP MN KR TW',
  'Southeast Asia': 'BN KH ID LA MY MM PH SG TH TL VN',
  'South Asia': 'AF BD BT IN IR MV NP PK LK',
  'Western Asia': 'AM AZ BH CY GE IQ IL JO KW LB OM QA SA PS SY TR AE YE GZ',
  'Eastern Europe': 'BY BG CZ HU PL MD RO RU SK UA',
  'Northern Europe': 'DK EE FO FI GG IS IE IM JE LV LT NO SJ SE GB',
  'Southern Europe': 'AL AD BA HR GI GR VA IT MT ME MK PT SM RS SI ES XK',
  'Western Europe': 'AT BE FR DE LI LU MC NL CH',
  'Oceania': 'AU NZ NF CC CX HM FJ NC PG SB VU GU KI MH FM NR MP PW AS CK PF NU PN WS TK TO TV WF'
};
export const REGIONS = Object.keys(R);
const BY = new Map();
for (const [name, codes] of Object.entries(R)) for (const c of codes.split(' ')) BY.set(c, name);
/** The broad region (English key, translated on the page) for a country code, or null (e.g. Antarctica). */
export function regionOf(country) { return BY.get(String(country || '').toUpperCase()) || null; }
