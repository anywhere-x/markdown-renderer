type EventCallback = (...args: any[]) => void;

export default class Emitter {
  private _listeners: Record<string, EventCallback[]>;

  constructor() {
    this._listeners = {};
  }

  on(event: string, callback: EventCallback): this {
    if (!this._listeners[event]) this._listeners[event] = [];
    this._listeners[event].push(callback);
    return this;
  }

  off(event: string, callback: EventCallback): this {
    const list = this._listeners[event];
    if (!list) return this;
    this._listeners[event] = list.filter(fn => fn !== callback);
    return this;
  }

  once(event: string, callback: EventCallback): this {
    const wrapper: EventCallback = (...args) => {
      this.off(event, wrapper);
      callback.apply(this, args);
    };
    return this.on(event, wrapper);
  }

  emit(event: string, ...args: any[]): boolean {
    const list = this._listeners[event];
    if (!list) return false;
    list.forEach(fn => fn(...args));
    return true;
  }

  removeAllListeners(event?: string): this {
    if (event) {
      delete this._listeners[event];
    } else {
      this._listeners = {};
    }
    return this;
  }
}
