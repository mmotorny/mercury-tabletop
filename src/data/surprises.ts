import type { SurpriseEventDef } from '../types/map';

export const SURPRISE_EVENTS: ReadonlyArray<SurpriseEventDef> = [
  {
    number: 1,
    title: 'Storm damage — ship requires repairs',
    description:
      'Severe gale batters the hull. Divert immediately to the nearest commercial port for repairs, skip 1 turn, and pay 5,000 C.U.',
    skipTurns: 1,
    cashDelta: -5000,
    divertTo: 'nearest_port',
  },
  {
    number: 2,
    title: 'Freshwater replenishment',
    description:
      'Potable water tanks run critically low at sea. Put into the nearest commercial port to replenish supplies and skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
    divertTo: 'nearest_port',
  },
  {
    number: 3,
    title: 'SOS distress call received',
    description:
      'International maritime law obliges your vessel to alter course and assist a ship in distress. Skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
  },
  {
    number: 4,
    title: 'Collision with a Liberian tanker',
    description:
      'Heavy-traffic collision inflicts structural damage requiring emergency drydock repairs. Skip 2 turns and pay 15,000 C.U.',
    skipTurns: 2,
    cashDelta: -15000,
  },
  {
    number: 5,
    title: 'Ship sank in the Bermuda Triangle',
    description:
      'Vessel and all loaded cargo are lost without a trace! Skip 3 turns and pay 70,000 C.U. to commission a replacement ship.',
    skipTurns: 3,
    cashDelta: -70000,
    sinksShip: true,
  },
  {
    number: 6,
    title: 'Hull damaged on a coral reef',
    description:
      'Uncharted reef tears the lower hull plating. Divert to Brisbane for drydock repairs, skip 1 turn, and pay 10,000 C.U.',
    skipTurns: 1,
    cashDelta: -10000,
    divertTo: 'brisbane',
  },
  {
    number: 7,
    title: 'Assistance rendered to a passing ship',
    description:
      'Your crew tows a disabled freighter to safety on the high seas. Collect a salvage reward of 7,000 C.U. from the bank.',
    skipTurns: 0,
    cashDelta: 7000,
  },
  {
    number: 8,
    title: 'Crew member fell ill',
    description:
      'Medical emergency aboard requires shore hospitalization. Divert to Santa Cruz (Canary Islands) and skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
    divertTo: 'santa_cruz',
  },
  {
    number: 9,
    title: 'Contraband discovered aboard',
    description:
      'Customs patrol uncovers undeclared goods during inspection. Skip 1 turn and pay a 1,000 C.U. customs fine.',
    skipTurns: 1,
    cashDelta: -1000,
  },
  {
    number: 10,
    title: 'Canal congested',
    description:
      'Heavy convoy traffic bottlenecks the canal approach. Drop anchor in the waiting zone and skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
  },
  {
    number: 11,
    title: 'Dense fog in the strait',
    description:
      'Zero-visibility sea fog halts navigation through the narrow strait. Hold position and skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
  },
  {
    number: 12,
    title: 'Ship trapped in pack ice',
    description:
      'Drifting polar pack ice closes around the hull. Await icebreaker escort and skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
  },
  {
    number: 13,
    title: 'Naval exercises in the sea zone',
    description:
      'Live-fire naval maneuvers temporarily close the maritime sector to merchant shipping. Skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
  },
  {
    number: 14,
    title: 'Poorly mechanized port facilities',
    description:
      'Outdated cranes and shore gear slow cargo operations along the regional feeder lane. Skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
  },
  {
    number: 15,
    title: 'Port congestion',
    description:
      'All deepwater berths are occupied. Wait at outer roadstead anchorage and skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
  },
  {
    number: 16,
    title: "Dockworkers' strike",
    description:
      'Stevedore union walkout halts terminal operations across the harbor approach. Skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
  },
  {
    number: 17,
    title: 'Pirate attack',
    description:
      'Armed speedboats raid the vessel in narrow coastal waters and plunder high-value stores. Pay 13,000 C.U.',
    skipTurns: 0,
    cashDelta: -13000,
  },
  {
    number: 18,
    title: 'Cargo damaged due to improper lashing',
    description:
      'Heavy ocean swells shift improperly secured cargo inside the holds. Pay 18,000 C.U. in damage claims.',
    skipTurns: 0,
    cashDelta: -18000,
  },
  {
    number: 19,
    title: "Ship damaged fishermen's gear",
    description:
      'Propeller fouls commercial drift nets in busy coastal fishing grounds. Pay 5,000 C.U. in compensation.',
    skipTurns: 0,
    cashDelta: -5000,
  },
  {
    number: 20,
    title: 'Engine-room breakdown',
    description:
      'Main propulsion machinery suffers a mid-ocean failure requiring repairs adrift. Skip 1 turn.',
    skipTurns: 1,
    cashDelta: 0,
  },
];

export const SURPRISE_BY_NUMBER: ReadonlyMap<number, SurpriseEventDef> = new Map(
  SURPRISE_EVENTS.map((event) => [event.number, event]),
);
