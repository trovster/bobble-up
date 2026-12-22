/** Who you can play as. They differ in looks only, so bests can be compared. */
export const HEADS = [
  { id: 'bob', name: 'Bob', line: 'Knows he has a big head', buttons: 0 },
  { id: 'nod', name: 'Nod', line: 'Agrees with everything', buttons: 60 },
  { id: 'dot', name: 'Dot', line: 'Always lands on her feet', buttons: 180 },
  { id: 'flop', name: 'Flop', line: 'All ears', buttons: 400 },
] as const
export type HeadId = (typeof HEADS)[number]['id']
