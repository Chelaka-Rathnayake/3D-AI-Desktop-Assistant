import { describe, expect, it } from 'vitest';
import {
  createInitialMachineSnapshot,
  transitionCompanionState,
} from '../src/state/companionStateMachine';

describe('companionStateMachine', () => {
  it('starts in IDLE by default and toggles cleanly to WALKING and back', () => {
    const initial = createInitialMachineSnapshot(false);
    expect(initial.state).toBe('IDLE');

    const walking = transitionCompanionState(initial, { type: 'TOGGLE_WALK' });
    expect(walking.state).toBe('WALKING');

    const stopped = transitionCompanionState(walking, { type: 'TOGGLE_WALK' });
    expect(stopped.state).toBe('IDLE');
  });

  it('resumes WALKING after a click reaction finishes if she was walking before', () => {
    let snap = createInitialMachineSnapshot(true);
    snap = transitionCompanionState(snap, { type: 'CLICK', timestamp: 1000 });
    expect(snap.state).toBe('REACTING');
    expect(snap.expression).toBe('happy');

    snap = transitionCompanionState(snap, { type: 'REACTION_END' });
    expect(snap.state).toBe('WALKING');
    expect(snap.expression).toBe('neutral');
  });

  it('escalates expression on rapid consecutive pokes', () => {
    let snap = createInitialMachineSnapshot(false);
    snap = transitionCompanionState(snap, { type: 'CLICK', timestamp: 1000 });
    expect(snap.expression).toBe('happy');

    snap = transitionCompanionState(snap, { type: 'CLICK', timestamp: 1800 });
    expect(snap.expression).toBe('smug');

    snap = transitionCompanionState(snap, { type: 'CLICK', timestamp: 2600 });
    expect(snap.expression).toBe('surprised');

    snap = transitionCompanionState(snap, { type: 'CLICK', timestamp: 3200 });
    expect(snap.expression).toBe('annoyed');
    expect(snap.recentClickCount).toBe(4);
  });

  it('reverses facing direction upon hitting a desktop edge', () => {
    let snap = createInitialMachineSnapshot(true);
    expect(snap.facing).toBe('left');

    snap = transitionCompanionState(snap, { type: 'HIT_EDGE', edge: 'left' });
    expect(snap.facing).toBe('right');

    snap = transitionCompanionState(snap, { type: 'HIT_EDGE', edge: 'right' });
    expect(snap.facing).toBe('left');
  });

  it('pauses walking while dragging and restores walking when released', () => {
    let snap = createInitialMachineSnapshot(true);
    snap = transitionCompanionState(snap, { type: 'DRAG_START' });
    expect(snap.state).toBe('DRAGGING');
    expect(snap.expression).toBe('surprised');

    snap = transitionCompanionState(snap, { type: 'DRAG_END' });
    expect(snap.state).toBe('WALKING');
    expect(snap.expression).toBe('smug');
  });
});
