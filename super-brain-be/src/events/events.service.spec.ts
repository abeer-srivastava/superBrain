import { EventsService } from './events.service';

describe('EventsService', () => {
  const msg = (u: string, id: string) => JSON.stringify({ u, e: { type: 'content', id } });

  it('delivers an event only to that user’s listeners', () => {
    const events = new EventsService();
    const alice = jest.fn();
    const bob = jest.fn();
    events.subscribe('alice', alice);
    events.subscribe('bob', bob);
    events.dispatch(msg('alice', 'item1'));
    expect(alice).toHaveBeenCalledWith({ type: 'content', id: 'item1' });
    expect(bob).not.toHaveBeenCalled();
  });

  it('stops delivering after unsubscribe and tracks connection counts', () => {
    const events = new EventsService();
    const fn = jest.fn();
    const off = events.subscribe('alice', fn);
    expect(events.connections('alice')).toBe(1);
    off();
    expect(events.connections('alice')).toBe(0);
    events.dispatch(msg('alice', 'item1'));
    expect(fn).not.toHaveBeenCalled();
  });

  it('ignores malformed messages and survives a throwing listener', () => {
    const events = new EventsService();
    const good = jest.fn();
    events.subscribe('alice', () => {
      throw new Error('boom');
    });
    events.subscribe('alice', good);
    events.dispatch('not json');
    events.dispatch(JSON.stringify({ e: { type: 'content', id: 'x' } }));
    expect(good).not.toHaveBeenCalled();
    events.dispatch(msg('alice', 'item2'));
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('publishing without Redis (tests, outages) is a silent no-op', () => {
    expect(() => new EventsService().publish('alice', { id: 'x' })).not.toThrow();
  });

  it('ends every open stream on shutdown so restarts never hang', async () => {
    const events = new EventsService();
    const a = jest.fn();
    const b = jest.fn();
    events.trackStream(a);
    const untrackB = events.trackStream(b);
    untrackB(); // closed normally before shutdown
    expect(events.openStreams()).toBe(1);
    await events.onModuleDestroy();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
    expect(events.openStreams()).toBe(0);
  });
});
