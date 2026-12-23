/** Who you can play as. They differ in looks only, so bests can be compared. */
export const HEADS = [
  { id: 'bob', name: 'Bob', line: 'Knows he has a big head', buttons: 0 },
  { id: 'denim', name: 'Denim', line: 'Goes with everything', buttons: 0 },
  { id: 'needle', name: 'Needle', line: 'Always to the point', buttons: 60 },
  { id: 'pom', name: 'Pom', line: 'Mostly fluff', buttons: 120 },
  { id: 'tuft', name: 'Tuft', line: 'All ears', buttons: 200 },
  { id: 'mitten', name: 'Mitten', line: 'Always lands feet first', buttons: 300 },
  { id: 'cross', name: 'Cross', line: 'Stitched, not grumpy', buttons: 400 },
] as const
export type HeadId = (typeof HEADS)[number]['id']
