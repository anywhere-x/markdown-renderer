# ECharts 图表测试

## 柱状图

```echarts
{
  "title": { "text": "月度销售额" },
  "xAxis": {
    "type": "category",
    "data": ["1月", "2月", "3月", "4月", "5月", "6月"]
  },
  "yAxis": { "type": "value" },
  "series": [{
    "data": [120, 200, 150, 80, 70, 110],
    "type": "bar"
  }]
}
```

## 折线图

```echarts
{
  "title": { "text": "用户增长趋势" },
  "xAxis": {
    "type": "category",
    "data": ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
  },
  "yAxis": { "type": "value" },
  "series": [{
    "data": [820, 932, 901, 934, 1290, 1330, 1320],
    "type": "line",
    "smooth": true
  }]
}
```

## 饼图

```echarts
{
  "title": { "text": "技术栈分布", "left": "center" },
  "series": [{
    "type": "pie",
    "radius": "50%",
    "data": [
      { "value": 40, "name": "JavaScript" },
      { "value": 25, "name": "Python" },
      { "value": 15, "name": "Java" },
      { "value": 10, "name": "Go" },
      { "value": 10, "name": "Rust" }
    ]
  }]
}
```

## 散点图

```echarts
{
  "title": { "text": "数据分布" },
  "xAxis": { "type": "value" },
  "yAxis": { "type": "value" },
  "series": [{
    "type": "scatter",
    "data": [[10,20],[30,40],[50,30],[40,60],[20,50],[60,70],[80,90],[70,80]],
    "symbolSize": 10
  }]
}
```
