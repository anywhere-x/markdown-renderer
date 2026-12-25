# 混合内容综合测试

## 项目介绍

这是一个功能丰富的 **Markdown 渲染器**，支持以下特性：

- 流式渲染
- 代码高亮
- 数学公式
- 图表渲染
- 流程图

## 核心代码

```javascript
const renderer = new MarkdownRenderer(container, {
  libraries: { echarts, mermaid, katex },
});
renderer.setContent(markdownContent);
```

## 架构图

```mermaid
graph LR
    A[Markdown 输入] --> B[Parser]
    B --> C[Token 列表]
    C --> D[Renderer]
    D --> E[HTML 输出]
    D --> F[Component]
    F --> G[ECharts]
    F --> H[Mermaid]
    F --> I[KaTeX]
```

## 性能数据

```echarts
{
  "title": { "text": "渲染性能 (ms)" },
  "xAxis": { "type": "category", "data": ["10行", "100行", "500行", "1000行", "5000行"] },
  "yAxis": { "type": "value", "name": "ms" },
  "series": [{
    "data": [5, 15, 45, 80, 320],
    "type": "bar",
    "itemStyle": { "color": "#598FFA" }
  }]
}
```

## 数学公式

贝叶斯定理：

$$
P(A|B) = \frac{P(B|A) \cdot P(A)}{P(B)}
$$

其中 $P(A|B)$ 是后验概率，$P(B|A)$ 是似然函数。

## 数据表格

| 指标 | 值 | 状态 |
|------|-----|------|
| 首次渲染 | 12ms | 优秀 |
| 流式延迟 | 5ms | 良好 |
| 内存占用 | 2.4MB | 正常 |
| CPU 占用 | 3% | 优秀 |

## CSV 数据

```csv
城市,人口(万),GDP(亿)
北京,2189,41610
上海,2487,44652
深圳,1756,32387
广州,1881,28839
```

## 总结

这个渲染器已经可以处理：

1. 基础 Markdown 语法
2. 代码块与语法高亮
3. 数学公式（行内和块级）
4. ECharts 图表
5. Mermaid 流程图
6. CSV 数据表格
7. 增强表格（复制、下载、全屏）

> 以上所有内容均支持流式增量渲染。
