import type {
  CompanionExpression,
  CompanionState,
  FacingDirection,
} from '../types/companion';

export interface CompanionMachineSnapshot {
  state: CompanionState;
  facing: FacingDirection;
  expression: CompanionExpression;
  wasWalkingBeforeInterrupt: boolean;
  recentClickCount: number;
  lastClickTimestamp: number;
}

export type CompanionEvent =
  | { type: 'START_WALK'; direction?: FacingDirection }
  | { type: 'STOP_WALK' }
  | { type: 'TOGGLE_WALK' }
  | { type: 'CLICK'; timestamp: number }
  | { type: 'REACTION_END' }
  | { type: 'DRAG_START' }
  | { type: 'DRAG_END' }
  | { type: 'HIT_EDGE'; edge: 'left' | 'right' }
  | { type: 'FLIP_DIRECTION' }
  | { type: 'SET_STATE'; state: CompanionState; expression?: CompanionExpression };

const RAPID_CLICK_WINDOW_MS = 4500;

export function getDefaultExpressionForState(state: CompanionState): CompanionExpression {
  switch (state) {
    case 'HAPPY':
      return 'happy';
    case 'SAD':
      return 'sad';
    case 'ANGRY':
      return 'angry';
    case 'CONFUSED':
      return 'confused';
    case 'SURPRISED':
    case 'DRAGGING':
      return 'surprised';
    case 'THINKING':
      return 'thinking';
    case 'TALKING':
      return 'talking';
    case 'SLEEPING':
      return 'sleeping';
    case 'LISTENING':
    case 'IDLE':
    case 'WALKING':
    case 'REACTING':
    default:
      return 'neutral';
  }
}

export function createInitialMachineSnapshot(
  defaultWalk: boolean = false,
): CompanionMachineSnapshot {
  return {
    state: defaultWalk ? 'WALKING' : 'IDLE',
    facing: 'left',
    expression: 'neutral',
    wasWalkingBeforeInterrupt: defaultWalk,
    recentClickCount: 0,
    lastClickTimestamp: 0,
  };
}

export function transitionCompanionState(
  current: CompanionMachineSnapshot,
  event: CompanionEvent,
): CompanionMachineSnapshot {
  switch (event.type) {
    case 'START_WALK': {
      return {
        ...current,
        state: 'WALKING',
        facing: event.direction ?? current.facing,
        expression: 'neutral',
        wasWalkingBeforeInterrupt: true,
      };
    }

    case 'STOP_WALK': {
      return {
        ...current,
        state: 'IDLE',
        expression: 'neutral',
        wasWalkingBeforeInterrupt: false,
      };
    }

    case 'TOGGLE_WALK': {
      if (current.state === 'WALKING') {
        return {
          ...current,
          state: 'IDLE',
          expression: 'neutral',
          wasWalkingBeforeInterrupt: false,
        };
      }
      return {
        ...current,
        state: 'WALKING',
        expression: 'happy',
        wasWalkingBeforeInterrupt: true,
      };
    }

    case 'CLICK': {
      const withinRapidWindow =
        event.timestamp - current.lastClickTimestamp <= RAPID_CLICK_WINDOW_MS;
      const nextClicks = withinRapidWindow ? current.recentClickCount + 1 : 1;

      let expression: CompanionExpression = 'happy';
      if (nextClicks >= 4) {
        expression = 'annoyed';
      } else if (nextClicks === 3) {
        expression = 'surprised';
      } else if (nextClicks === 2) {
        expression = 'smug';
      }

      return {
        ...current,
        state: 'REACTING',
        expression,
        wasWalkingBeforeInterrupt:
          current.state === 'WALKING'
            ? true
            : current.state === 'REACTING'
              ? current.wasWalkingBeforeInterrupt
              : false,
        recentClickCount: nextClicks,
        lastClickTimestamp: event.timestamp,
      };
    }

    case 'REACTION_END': {
      if (current.state !== 'REACTING') {
        return current;
      }
      return {
        ...current,
        state: current.wasWalkingBeforeInterrupt ? 'WALKING' : 'IDLE',
        expression: 'neutral',
      };
    }

    case 'DRAG_START': {
      return {
        ...current,
        state: 'DRAGGING',
        expression: 'surprised',
        wasWalkingBeforeInterrupt:
          current.state === 'WALKING' || current.wasWalkingBeforeInterrupt,
      };
    }

    case 'DRAG_END': {
      if (current.state !== 'DRAGGING') {
        return current;
      }
      return {
        ...current,
        state: current.wasWalkingBeforeInterrupt ? 'WALKING' : 'IDLE',
        expression: 'smug',
      };
    }

    case 'HIT_EDGE': {
      const nextFacing: FacingDirection = event.edge === 'left' ? 'right' : 'left';
      return {
        ...current,
        facing: nextFacing,
      };
    }

    case 'FLIP_DIRECTION': {
      return {
        ...current,
        facing: current.facing === 'left' ? 'right' : 'left',
      };
    }

    case 'SET_STATE': {
      return {
        ...current,
        state: event.state,
        expression: event.expression ?? getDefaultExpressionForState(event.state),
        wasWalkingBeforeInterrupt: event.state === 'WALKING',
      };
    }

    default:
      return current;
  }
}
