import type { CompanionState } from '../types/companion';

export type PersonalityCategory =
  | 'greeting'
  | 'click'
  | 'rapidPoke'
  | 'startWalk'
  | 'stopWalk'
  | 'dragStart'
  | 'dragEnd'
  | 'edgeTurn'
  | 'returnFromHide'
  | 'idleThought'
  | 'vrmLoaded'
  | 'vrmError'
  | 'fallbackRestored'
  | 'thinking'
  | 'talking'
  | 'listening'
  | 'happy'
  | 'sad'
  | 'angry'
  | 'confused'
  | 'surprised'
  | 'sleeping';

const LINES: Record<PersonalityCategory, readonly string[]> = {
  greeting: [
    "Online and watching your desktop. Don't worry, I'll behave. Mostly.",
    'Hey! Ready to build something cool, or are we procrastinating today?',
    'Desktop secured. I claim this corner of your taskbar.',
  ],
  click: [
    'Nothing suspicious. Why, are you checking up on me?',
    'Yes? Need a genius, or just poking me for fun?',
    'Careful—poking me might make me start judging your open tabs.',
    'Reporting for duty. Well, mostly standing around stylishly.',
    'Hey! Personal space exists on desktops too, you know.',
  ],
  rapidPoke: [
    'Okay, seriously—do I look like a stress ball to you?',
    'Keep clicking and I am hiding your VS Code shortcut. Maybe.',
    'Four pokes? Clearly someone is avoiding actual work.',
    'Alright, alright, you have my full attention. Now what?',
  ],
  startWalk: [
    'Finally stretching my legs. Try not to lose track of me.',
    'Patrol mode engaged. Keeping an eye on your pixels.',
    'Off for a stroll across the taskbar!',
  ],
  stopWalk: [
    'Taking a breather right here. Good view anyway.',
    'Parked. Wake me when something interesting happens.',
    'Stopping here—my virtual steps are already ahead of yours.',
  ],
  dragStart: [
    'Whoa—hands off the jacket! Where are we going?',
    'Hey! A little warning before lifting me across the screen!',
  ],
  dragEnd: [
    'Hmm, not a bad spot. I approve.',
    'Alright, I can work with this view.',
    'Smooth landing. Ten out of ten.',
  ],
  edgeTurn: [
    'Hit the edge of the world. Turning around.',
    'End of the monitor—guess I go the other way.',
  ],
  returnFromHide: [
    'Missed me already? Thought so.',
    'And I am back. Did you survive without me?',
  ],
  idleThought: [
    'Wonder what we are coding next...',
    'Quiet desktop today. Almost too quiet.',
    'Reminder: drink some water, human.',
  ],
  vrmLoaded: [
    'Third dimension unlocked. Look at this upgrade.',
    'New 3D form online—try not to be too impressed.',
    'Full 3D mode active. Much better lighting in here.',
  ],
  vrmError: [
    'That VRM file gave me a headache. Switching back to my lightweight form.',
    'Could not load that model—falling back cleanly so we stay responsive.',
  ],
  fallbackRestored: [
    'Back to classic 2D mode. Ultra-light and zero drama.',
    'Lightweight 2D form engaged—your GPU can relax now.',
  ],
  thinking: [
    'Hold on, running the serious brain cells...',
    'Hmm... give me a second to think this through.',
  ],
  talking: [
    'Wait until my AI voice arrives in the next phases—you will never get peace and quiet.',
    'Testing, testing... one, two, three. Looking expressive already.',
  ],
  listening: [
    'All ears. Go ahead—I am paying attention.',
    'Listening closely. Make it interesting.',
  ],
  happy: [
    'Now that puts me in a great mood!',
    'Not bad at all! Keep that energy going.',
  ],
  sad: [
    'Oof... okay, even I feel a little deflated now.',
    'Rough day? Hang in there—we will figure it out.',
  ],
  angry: [
    'Excuse me? That was definitely uncalled for.',
    'Careful now—you are testing my patience.',
  ],
  confused: [
    'Wait... what? That did not make a single bit of sense.',
    'Hold on, run that by me again?',
  ],
  surprised: [
    'Whoa! Did not see that coming!',
    'Wait—seriously?!',
  ],
  sleeping: [
    'Zzz... wake me if the build breaks...',
    'Power-saving nap mode... five more minutes...',
  ],
};

const lastPickedIndex: Partial<Record<PersonalityCategory, number>> = {};

export function getPersonalityCategoryForState(
  state: CompanionState,
): PersonalityCategory | null {
  switch (state) {
    case 'THINKING':
      return 'thinking';
    case 'TALKING':
      return 'talking';
    case 'LISTENING':
      return 'listening';
    case 'HAPPY':
      return 'happy';
    case 'SAD':
      return 'sad';
    case 'ANGRY':
      return 'angry';
    case 'CONFUSED':
      return 'confused';
    case 'SURPRISED':
      return 'surprised';
    case 'SLEEPING':
      return 'sleeping';
    default:
      return null;
  }
}

export function pickPersonalityLine(
  category: PersonalityCategory,
  randomFn: () => number = Math.random,
): string {
  const pool = LINES[category];
  if (pool.length === 1) {
    return pool[0];
  }

  const prevIdx = lastPickedIndex[category] ?? -1;
  let nextIdx = Math.floor(randomFn() * pool.length);

  if (nextIdx === prevIdx) {
    nextIdx = (nextIdx + 1) % pool.length;
  }

  lastPickedIndex[category] = nextIdx;
  return pool[nextIdx];
}
