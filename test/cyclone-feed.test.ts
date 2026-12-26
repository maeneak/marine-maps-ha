import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CycloneFeed, RETRY_DELAY } from '../src/cyclone-feed';
import type { HomeAssistant } from '../src/types';
import payload from './fixtures/cyclones.json' with { type: 'json' };

/** Home Assistant's connection: records subscriptions, and answers them as told. */
class FakeConnection {
  sent: { type: string; push: (data: unknown) => void; ended: boolean }[] = [];
  error?: unknown;
  listeners: Record<string, Set<() => void>> = { ready: new Set(), disconnected: new Set() };

  subscribeMessage(push: (data: any) => void, message: { type: string }, options?: { resubscribe?: boolean }) {
    expect(options?.resubscribe).toBe(false);
    const entry = { type: message.type, push, ended: false };
    this.sent.push(entry);
    return this.error ? Promise.reject(this.error) : Promise.resolve(async () => void (entry.ended = true));
  }
  addEventListener(event: string, callback: () => void) {
    this.listeners[event].add(callback);
  }
  removeEventListener(event: string, callback: () => void) {
    this.listeners[event].delete(callback);
  }
  fire(event: string) {
    for (const callback of this.listeners[event]) callback();
  }
}

let connection: FakeConnection;
let changed: ReturnType<typeof vi.fn<() => void>>;
let feed: CycloneFeed;
const hass = (components = ['bom_marine']) =>
  ({ states: {}, config: { components }, connection }) as unknown as HomeAssistant;
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  connection = new FakeConnection();
  changed = vi.fn<() => void>();
  feed = new CycloneFeed(changed);
});
afterEach(() => {
  feed.stop();
  vi.useRealTimers();
});

describe('CycloneFeed', () => {
  it('asks for nothing unless the integration is installed', () => {
    feed.start(hass([]));
    expect(connection.sent).toHaveLength(0);
    feed.start(hass());
    feed.start(hass());
    expect(connection.sent.map((s) => s.type)).toEqual(['bom_marine/subscribe_cyclones']);
  });

  it('passes on what is pushed', () => {
    feed.start(hass());
    connection.sent[0].push(payload);
    expect(feed.state.data?.tracks).toHaveLength(1);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('tries again after a failure, and says cyclones could not be checked', async () => {
    connection.error = { code: 'home_assistant_error' };
    feed.start(hass());
    await settle();
    expect(feed.state.data).toMatchObject({ followed: true, complete: false, tracks: [] });
    connection.error = undefined;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY);
    expect(connection.sent).toHaveLength(2);
    connection.sent[1].push(payload);
    expect(feed.state.data?.complete).toBe(true);
  });

  it('stays quiet when the integration has no such command', async () => {
    connection.error = { code: 'unknown_command' };
    feed.start(hass());
    await settle();
    expect(feed.state).toEqual({});
    expect(changed).not.toHaveBeenCalled();
  });

  it('keeps the last track over a reconnect, in doubt until the next', async () => {
    feed.start(hass());
    connection.sent[0].push(payload);
    connection.fire('disconnected');
    expect(feed.state.data).toMatchObject({ complete: false });
    expect(feed.state.data?.tracks).toHaveLength(1);

    connection.fire('ready');
    expect(connection.sent).toHaveLength(2);
    connection.sent[0].push({ ...payload, tracks: [] }); // from the subscription that was replaced
    expect(feed.state.data?.tracks).toHaveLength(1);
    connection.sent[1].push(payload);
    expect(feed.state.data?.complete).toBe(true);
  });

  it('says so when the data is of another version', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    feed.start(hass());
    connection.sent[0].push({ ...payload, v: 2 });
    expect(feed.state).toEqual({ unreadable: true });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('lets go when stopped, and can start again', async () => {
    feed.start(hass());
    feed.stop();
    await settle();
    expect(connection.sent[0].ended).toBe(true);
    expect(connection.listeners.ready.size + connection.listeners.disconnected.size).toBe(0);
    feed.start(hass());
    expect(connection.sent).toHaveLength(2);
  });

  it('does not try again once stopped', async () => {
    connection.error = new Error('gone');
    feed.start(hass());
    await settle();
    feed.stop();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY * 2);
    expect(connection.sent).toHaveLength(1);
  });
});
