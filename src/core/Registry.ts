import type { ComponentFactory } from '../types';

/**
 * 语言标识 → 组件工厂 的注册表。
 * 框架零内置组件：所有组件由产品侧通过 options.components 或 registerComponent 注入。
 */
export default class Registry {
  private _components: Map<string, ComponentFactory>;

  constructor() {
    this._components = new Map();
  }

  register(name: string, factory: ComponentFactory): this {
    if (!name || !factory) return this;
    this._components.set(name, factory);
    return this;
  }

  registerMany(map: Record<string, ComponentFactory>): this {
    if (!map) return this;
    for (const [name, factory] of Object.entries(map)) {
      this.register(name, factory);
    }
    return this;
  }

  get(name: string): ComponentFactory | undefined {
    return this._components.get(name);
  }

  has(name: string): boolean {
    return this._components.has(name);
  }

  unregister(name: string): this {
    this._components.delete(name);
    return this;
  }

  getAll(): Map<string, ComponentFactory> {
    return this._components;
  }
}
