import { marked, type Token } from 'marked';
import { splitTokens, resolveTentativeTokens, isTailPending, isFenceClosed, isFenceOpen, type TailSplit } from '../streaming/tail';
import type Parser from './Parser';
import type Mounter from './Mounter';
import type Renderer from './Renderer';

/**
 * 流式渲染编排：把追加的内容切分为「已提交 / 暂存」两部分。
 *
 * - 已提交（committed）：追加到永久 DOM，组件实例持久存在；
 * - 暂存（tentative）：每帧清除重绘，组件实例每帧重建；
 * - 尾部未完成结构（未闭合围栏/行内语法/块公式）延迟提交，等下一分块补完；
 * - 暂存帧对未完成行内语法做等长脱敏/临时闭合，呈现终态样式。
 */
export default class StreamingController {
  private _renderer: Renderer;
  private _parser: Parser;
  private _mounter: Mounter;
  private _accumulatedContent: string;
  private _incompleteContent: string;
  private _isStreaming: boolean;

  constructor(renderer: Renderer, parser: Parser, mounter: Mounter) {
    this._renderer = renderer;
    this._parser = parser;
    this._mounter = mounter;
    this._accumulatedContent = '';
    this._incompleteContent = '';
    this._isStreaming = false;
  }

  get accumulatedContent(): string {
    return this._accumulatedContent;
  }

  get isStreaming(): boolean {
    return this._isStreaming;
  }

  append(chunk: string, completeDom: HTMLElement, tentativeDom: HTMLElement): void {
    // 销毁旧的暂存资源
    this._mounter.clearTentative();

    // Mounter 把 pending 节点放在常驻容器中，不能靠 tentativeDom 的清空自动移除。
    // 记录本帧开始时是否仍在等待一个未闭合围栏；闭合后即使同一 chunk 还带有正文，
    // 也必须在本次提交后释放它。
    const wasPendingFence = isFenceOpen(this._incompleteContent);
    this._accumulatedContent += chunk.replace(/\r/g, '');
    const currentContent = this._incompleteContent + chunk.replace(/\r/g, '');
    const tokenList = marked.lexer(currentContent, this._parser.markedOptions);
    const lastToken = tokenList[tokenList.length - 1];

    // 最后一个 token 是已闭合代码块：整段提交（含代码），不必走暂存
    if (lastToken?.type === 'code' && isFenceClosed(lastToken.raw)) {
      this._mounter.setTentativeMode(false);
      this._renderTokens(tokenList, completeDom);
      this._incompleteContent = '';
      this._setStreaming(false);
      tentativeDom.innerHTML = '';
      // 代码已闭合，重置 pending 插槽（下一轮未闭合代码块重新创建节点）
      this._mounter.resetPending();
      return;
    }

    // 分割 token：已提交 vs 暂存
    const split = splitTokens(tokenList);

    // 暂存部分
    this._incompleteContent = currentContent.substring(split.incompleteStartIndex);
    this._setStreaming(true);

    // 渲染暂存 token（每次清除重绘）
    this._mounter.setTentativeMode(true);
    const tentativeTokens = this._tentativeTokens(currentContent, split);
    const tentativeHtml = tentativeTokens.length > 0
      ? this._parser.parse(tentativeTokens)
      : '';
    tentativeDom.innerHTML = tentativeHtml;
    this._mounter.processResources(this._parser.pendingResources, tentativeDom);
    this._mounter.domMounted(tentativeDom, true);

    // 渲染已提交 token（追加到永久 DOM）
    this._mounter.setTentativeMode(false);
    if (split.committedTokens.length > 0) {
      this._renderTokens(split.committedTokens, completeDom);
    }

    const remainsPendingFence = lastToken?.type === 'code' && isFenceOpen(lastToken.raw);
    if (wasPendingFence && !remainsPendingFence) {
      this._mounter.resetPending();
    }
  }

  setContent(content: string, completeDom: HTMLElement, tentativeDom: HTMLElement): void {
    this.reset();
    this._accumulatedContent = content.replace(/\r/g, '');
    this._setStreaming(false);
    this._mounter.setTentativeMode(false);
    const tokenList = marked.lexer(this._accumulatedContent, this._parser.markedOptions);

    // 尾部还有未完成结构（未闭合行内语法 / 块公式 / 代码围栏）时，最后一块不提交，留在暂存区：
    // 1) 这一帧不会把 `[文字](` + 裸 URL、半截围栏之类永久写进 completeDom；
    // 2) 随后的 appendContent 能把闭合部分接上（setContent + appendContent 是支持用法）。
    const split = splitTokens(tokenList);
    const lastToken = split.tentativeTokens[split.tentativeTokens.length - 1];
    const tail = this._accumulatedContent.substring(split.incompleteStartIndex);
    if (isTailPending(tail, lastToken)) {
      this._incompleteContent = tail;
      this._setStreaming(true);

      // 暂存部分（与 append 同一顺序：先暂存、再已提交，保证资源桶归属正确）
      this._mounter.setTentativeMode(true);
      const tentativeTokens = this._tentativeTokens(this._accumulatedContent, split);
      tentativeDom.innerHTML = tentativeTokens.length > 0
        ? this._parser.parse(tentativeTokens)
        : '';
      this._mounter.processResources(this._parser.pendingResources, tentativeDom);
      this._mounter.domMounted(tentativeDom, true);

      this._mounter.setTentativeMode(false);
      if (split.committedTokens.length > 0) {
        this._renderTokens(split.committedTokens, completeDom);
      }
      return;
    }

    this._renderTokens(tokenList, completeDom);
    tentativeDom.innerHTML = '';
  }

  private _renderTokens(tokens: Token[], domTarget: HTMLElement): void {
    const html = this._parser.parse(tokens);
    const nodes = this._parseHtmlToNodes(html);
    domTarget.append(...nodes);
    // DOM 已插入，立即渲染资源
    this._mounter.processResources(this._parser.pendingResources, domTarget);
    this._mounter.domMounted(domTarget, false);
  }

  /**
   * 暂存区 token。默认直接用切分结果；当尾部是未完成的行内语法或块公式时，
   * 用"补齐后"的内容重新 lex 一次，让这一帧直接呈现终态样式（而不是裸露的 `**`、`$`、半截 URL）。
   *
   * 补齐只作用于本次渲染：_incompleteContent 与已提交 token 始终取自原文，
   * 所以下一分块仍能拼回完整语法，闭合后照常走（可能被外部覆盖的）link 渲染器。
   */
  private _tentativeTokens(content: string, split: TailSplit): Token[] {
    return resolveTentativeTokens(content, split, src => marked.lexer(src, this._parser.markedOptions));
  }

  private _parseHtmlToNodes(html: string): Node[] {
    const el = document.createElement('div');
    el.innerHTML = html;
    return Array.from(el.childNodes);
  }

  private _setStreaming(v: boolean): void {
    if (this._isStreaming === v) return;
    this._isStreaming = v;
    this._renderer.emit('streamingChange', v);
  }

  reset(): void {
    this._accumulatedContent = '';
    this._incompleteContent = '';
    this._isStreaming = false;
  }
}
