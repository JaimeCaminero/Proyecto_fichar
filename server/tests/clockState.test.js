import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  STATES,
  stateFromLastEvent,
  canTransition,
  InvalidTransitionError,
} from '../src/services/clockState.js';

describe('stateFromLastEvent', () => {
  it('returns OUT when there is no previous event', () => {
    assert.equal(stateFromLastEvent(undefined), STATES.OUT);
    assert.equal(stateFromLastEvent(null), STATES.OUT);
  });

  it('maps each event type to its state', () => {
    assert.equal(stateFromLastEvent('in'), STATES.WORKING);
    assert.equal(stateFromLastEvent('pause_end'), STATES.WORKING);
    assert.equal(stateFromLastEvent('pause_start'), STATES.PAUSED);
    assert.equal(stateFromLastEvent('out'), STATES.OUT);
  });

  it('falls back to OUT on unknown event types (defensive)', () => {
    assert.equal(stateFromLastEvent('whatever'), STATES.OUT);
    assert.equal(stateFromLastEvent(''), STATES.OUT);
  });
});

describe('canTransition (state machine matrix)', () => {
  it('OUT only allows clock-in', () => {
    assert.equal(canTransition(STATES.OUT, 'in'), true);
    assert.equal(canTransition(STATES.OUT, 'pause_start'), false);
    assert.equal(canTransition(STATES.OUT, 'pause_end'), false);
    assert.equal(canTransition(STATES.OUT, 'out'), false);
  });

  it('WORKING allows pause and clock-out, but not a second clock-in', () => {
    assert.equal(canTransition(STATES.WORKING, 'pause_start'), true);
    assert.equal(canTransition(STATES.WORKING, 'out'), true);
    assert.equal(canTransition(STATES.WORKING, 'in'), false);
    assert.equal(canTransition(STATES.WORKING, 'pause_end'), false);
  });

  it('PAUSED only allows ending the pause', () => {
    assert.equal(canTransition(STATES.PAUSED, 'pause_end'), true);
    assert.equal(canTransition(STATES.PAUSED, 'in'), false);
    assert.equal(canTransition(STATES.PAUSED, 'pause_start'), false);
    assert.equal(canTransition(STATES.PAUSED, 'out'), false);
  });

  it('rejects everything from an unknown state', () => {
    assert.equal(canTransition('unknown', 'in'), false);
  });
});

describe('InvalidTransitionError', () => {
  it('carries state, event type and a 409 status for the API layer', () => {
    const err = new InvalidTransitionError(STATES.PAUSED, 'out');
    assert.equal(err.name, 'InvalidTransitionError');
    assert.equal(err.statusCode, 409);
    assert.equal(err.state, STATES.PAUSED);
    assert.equal(err.eventType, 'out');
    assert.match(err.message, /paused/);
    assert.match(err.message, /out/);
  });
});
