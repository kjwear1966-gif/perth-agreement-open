// The 33-day living practice run (PA-46, 24 Nov 2026, Kevin t1137u-t1139u): 33 days of practice bubbles before the
// real 33 weeks begin on 1 January 2027. Day 1 = 24 November 2026 (AWST), Day 33 = 26 December 2026 (AWST).
// Each day has one lens, so the automated five-AI bubbles look at the question from a fresh, concrete angle.
export const PRACTICE_START = '2026-11-24';
export const PRACTICE_DAYS = 33;
export const awstDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date(d));
/** AWST calendar day of the practice run: 1..33 during the run, below 1 before it, above 33 once it is complete. */
export function practiceDayNumber(now = new Date()) {
  return Math.round((Date.parse(awstDay(now) + 'T00:00:00Z') - Date.parse(PRACTICE_START + 'T00:00:00Z')) / 86400000) + 1;
}
export const practiceRunning = (now = new Date()) => { const n = practiceDayNumber(now); return n >= 1 && n <= PRACTICE_DAYS; };
export const PRACTICE_DONE = '33-day practice run complete · real 33 weeks begin 1 January 2027';
/** "Day N of 33" during the run; the completion line after Day 33; "Day 1 of 33" (the start) before it. */
export function practiceDayLabel(now = new Date(), t = (s, v) => s.replace('{n}', v?.n)) {
  const n = practiceDayNumber(now);
  if (n > PRACTICE_DAYS) return t(PRACTICE_DONE);
  return t('Day {n} of 33', { n: Math.max(1, n) });
}
// [title shown publicly (translated), focus given to the AIs]
export const LENSES = [
  ['First principles and a shared promise', 'the heart of the promise itself: what it means for every person to be assured one nutritious meal a day, and the shared principles that would hold it together'],
  ['Schools and children', 'children and schools: school meals, learning, and making sure no child is hungry'],
  ['Local farmers and seeds', 'local farmers, smallholders and seeds: growing more good food close to where people live'],
  ['Moving food and keeping it fresh', 'moving food from farms to people: roads, storage, cold chains and keeping food fresh and safe'],
  ['Rescuing surplus food', 'good food that is wasted today, and how surplus could reach people instead'],
  ['Emergency and crisis relief', 'disasters, droughts, floods and sudden crises: how people could still get a meal when things go wrong'],
  ['Fair global funding', 'how the cost could be shared fairly between nations, communities and people, and kept going'],
  ['Community kitchens and dignity', 'community kitchens and shared meals, and keeping every person\u2019s dignity when they receive food'],
  ['Water, soil and climate resilience', 'water, healthy soil and a changing climate, and growing food that can keep coming'],
  ['Mothers, babies and early childhood', 'mothers, babies and the youngest children, when good nutrition matters most'],
  ['Older people and those living alone', 'older people and people living alone, who can be missed'],
  ['Cities and crowded neighbourhoods', 'crowded cities and informal neighbourhoods, where many people buy every meal'],
  ['Remote and rural communities', 'remote, rural and island communities, far from shops and services'],
  ['Refugees and displaced people', 'refugees and people forced from their homes'],
  ['Traditional foods and cooking wisdom', 'traditional foods, local cooking and the wisdom of elders and cultures'],
  ['Women farmers and food workers', 'women farmers, cooks and food workers, and the people whose work feeds everyone'],
  ['Markets, prices and fair wages', 'markets, food prices and fair pay, so people can afford a good meal'],
  ['Technology that serves people', 'simple, kind technology that helps food reach people, without leaving anyone out'],
  ['Health, clinics and nutrition care', 'health workers, clinics and nutrition care for people who are ill or undernourished'],
  ['Faith communities and neighbours', 'faith communities, neighbours and local groups who already share food'],
  ['Young people leading change', 'young people and students leading change in their own communities'],
  ['Fishing, oceans and rivers', 'fishing communities, oceans, rivers and lakes as sources of good food'],
  ['Storing food for hard seasons', 'storing food for hard seasons, lean months and bad harvests'],
  ['Disability and access for everyone', 'people living with disability, and making every meal easy to reach'],
  ['Laws, rights and public promises', 'laws, rights and public promises that make the meal something people can count on'],
  ['Measuring honestly and learning', 'knowing honestly whether people are really being fed, and learning from what works'],
  ['Peace and safe passage for food', 'conflict and peace: keeping food moving safely to people in hard places'],
  ['Businesses doing their part', 'how businesses, shops and food companies could do their part'],
  ['Universities, research and open knowledge', 'universities, research and sharing knowledge openly so good ideas spread'],
  ['Volunteers and everyday kindness', 'volunteers and everyday kindness between people'],
  ['Keeping it going for generations', 'keeping the promise going for generations, long after the first year'],
  ['Making the promise together, nation by nation', 'how nations, one by one and together, could make and keep the promise'],
  ['Bringing the strongest ideas together', 'bringing the strongest ideas of the whole practice run together into one clear, kind plan']
];
/** The lens for a practice day (1..33); outside the run, the nearest end. */
export const lensFor = day => LENSES[Math.min(PRACTICE_DAYS, Math.max(1, day)) - 1];
