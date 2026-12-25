export interface RendererEventMap {
  mount: [];
  /** 内容更新（setContent / appendContent / clear 后触发） */
  contentUpdate: [];
  /** 流式状态变化 */
  streamingChange: [isStreaming: boolean];
  beforeDestroy: [];
  destroy: [];
}
