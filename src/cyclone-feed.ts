import { parseCyclones, type CyclonesPayload } from './cyclones';
import type { Connection, HomeAssistant } from './types';

/** How long to wait before subscribing again after a subscription failed. */
export const RETRY_DELAY = 30_000;

export interface FeedState {
  /** The last data read, if any. After a failure it stays, marked incomplete. */
  data?: CyclonesPayload;
  /** The integration sends a version this card does not know. */
  unreadable?: boolean;
}

/**
 * Keeps the BOM Marine integration's cyclone tracks current for the card.
 *
 * It subscribes only when the integration is installed. It subscribes again by
 * itself after a reconnect: Home Assistant's own way of doing that gives up
 * for good if the integration is still starting at that moment.
 */
export class CycloneFeed {
  state: FeedState = {};
  private _connection?: Connection;
  private _subscription?: Promise<() => Promise<void>>;
  private _timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly _changed: () => void) {}

  /** Start following, if the integration is there. Cheap enough to call on every state update. */
  start(hass: HomeAssistant | undefined): void {
    const connection = hass?.connection;
    if (!connection || !hass?.config?.components?.includes('bom_marine')) return;
    if (this._connection === connection) return;
    this.stop();
    this._connection = connection;
    connection.addEventListener('disconnected', this._onDisconnected);
    connection.addEventListener('ready', this._onReady);
    this._subscribe();
  }

  stop(): void {
    this._connection?.removeEventListener('disconnected', this._onDisconnected);
    this._connection?.removeEventListener('ready', this._onReady);
    this._connection = undefined;
    this._drop();
  }

  private _subscribe(): void {
    const connection = this._connection;
    if (!connection) return;
    this._drop();
    const subscription: Promise<() => Promise<void>> = connection.subscribeMessage<unknown>(
      (data) => {
        if (this._subscription === subscription) this._receive(data);
      },
      { type: 'bom_marine/subscribe_cyclones' },
      { resubscribe: false },
    );
    this._subscription = subscription;
    subscription.catch((err: unknown) => {
      if (this._subscription !== subscription) return;
      this._subscription = undefined;
      this._timer = setTimeout(() => this._subscribe(), RETRY_DELAY);
      // An integration too old for this command, or still starting, has nothing to show yet.
      const unknown = (err as { code?: string } | null)?.code === 'unknown_command';
      if (!unknown || this.state.data) this._doubt();
    });
  }

  private _drop(): void {
    clearTimeout(this._timer);
    const subscription = this._subscription;
    this._subscription = undefined;
    subscription?.then((unsubscribe) => unsubscribe()).catch(() => undefined);
  }

  private _receive(data: unknown): void {
    try {
      this.state = { data: parseCyclones(data) };
    } catch (err) {
      console.warn('marine-map-card: could not read the cyclone data', err);
      this.state = { unreadable: true };
    }
    this._changed();
  }

  /** What is shown may no longer be all there is. */
  private _doubt(): void {
    const data = this.state.data ?? { v: 1, followed: true, complete: false, tracks: [] };
    this.state = { ...this.state, data: { ...data, complete: false } };
    this._changed();
  }

  private readonly _onDisconnected = (): void => {
    this._drop();
    if (this.state.data) this._doubt();
  };

  private readonly _onReady = (): void => this._subscribe();
}
