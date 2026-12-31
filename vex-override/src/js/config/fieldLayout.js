// 场地布局数据（原来是被 fetch 的 JSON —— file:// 下不能 fetch，改成模块直接返回对象）
VEX.define("js/config/fieldLayout.js", [], function () {
'use strict';
return {
  "_说明": [
    "20 个点位的初始布置（SPEC 5.6）。拿到新数据时只替换这个 JSON，不改代码。",
    "spots：每个点位一个从下到上的列表，每层 {type:'pin', colors:'RY'|'BY'|'YY'|'RB', up:<朝上的颜色 R/B/Y>} 或 {type:'cup', up:'gray'|'clear'}。",
    "扩展字段（可选）：offset:[dx,dy] 相对点位的水平偏移(mm，GPS 方向)；同一偏移位置上的元素按列表顺序从下往上叠放。",
    "扩展字段（可选）：lying:true 表示横放在地上的 Pin，dir 为第一个颜色那一端指向的 GPS heading（°）。",
    "goals：开局就放在 Goal 里的元素（同样从下到上）。",
    "placeholder:true 时界面角落显示「场地布局为占位数据」。"
  ],
  "placeholder": false,
  "source": "VEX V5RC Override Game Manual 2.0（2026-09-03）Figure FO-2 转写；并排 Cup 的间距与横放 Pin 的位置按图示估计【待核对：CAD】",
  "spots": [
    { "pos": [-600, 1745], "stack": [
      { "type": "cup", "up": "gray", "offset": [-82, 0] },
      { "type": "cup", "up": "gray" },
      { "type": "pin", "colors": "YY", "up": "Y" },
      { "type": "cup", "up": "gray", "offset": [82, 0] }
    ]},
    { "pos": [600, 1745], "stack": [
      { "type": "cup", "up": "gray", "offset": [-82, 0] },
      { "type": "cup", "up": "gray" },
      { "type": "pin", "colors": "YY", "up": "Y" },
      { "type": "cup", "up": "gray", "offset": [82, 0] }
    ]},
    { "pos": [-1200, 1200], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "BY", "lying": true, "dir": 0, "offset": [0, 125] },
      { "type": "pin", "colors": "BY", "lying": true, "dir": 90, "offset": [125, 0] },
      { "type": "pin", "colors": "RY", "lying": true, "dir": 180, "offset": [0, -125] },
      { "type": "pin", "colors": "RY", "lying": true, "dir": 270, "offset": [-125, 0] }
    ]},
    { "pos": [1200, 1200], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "YY", "up": "Y" }
    ]},
    { "pos": [-1745, 600], "stack": [
      { "type": "cup", "up": "gray", "offset": [0, 82] },
      { "type": "cup", "up": "gray" },
      { "type": "pin", "colors": "YY", "up": "Y" },
      { "type": "cup", "up": "gray", "offset": [0, -82] }
    ]},
    { "pos": [-600, 600], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "BY", "lying": true, "dir": 0, "offset": [0, 125] },
      { "type": "pin", "colors": "BY", "lying": true, "dir": 90, "offset": [125, 0] },
      { "type": "pin", "colors": "RY", "lying": true, "dir": 180, "offset": [0, -125] },
      { "type": "pin", "colors": "RY", "lying": true, "dir": 270, "offset": [-125, 0] }
    ]},
    { "pos": [0, 600], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "RB", "up": "B" }
    ]},
    { "pos": [600, 600], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "YY", "up": "Y" }
    ]},
    { "pos": [1745, 600], "stack": [
      { "type": "cup", "up": "gray", "offset": [0, 82] },
      { "type": "cup", "up": "gray" },
      { "type": "pin", "colors": "YY", "up": "Y" },
      { "type": "cup", "up": "gray", "offset": [0, -82] }
    ]},
    { "pos": [-600, 0], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "RB", "up": "R" }
    ]},
    { "pos": [600, 0], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "RB", "up": "B" }
    ]},
    { "pos": [-1745, -600], "stack": [
      { "type": "cup", "up": "gray", "offset": [0, 82] },
      { "type": "cup", "up": "gray" },
      { "type": "pin", "colors": "YY", "up": "Y" },
      { "type": "cup", "up": "gray", "offset": [0, -82] }
    ]},
    { "pos": [-600, -600], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "YY", "up": "Y" }
    ]},
    { "pos": [0, -600], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "RB", "up": "R" }
    ]},
    { "pos": [600, -600], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "BY", "lying": true, "dir": 0, "offset": [0, 125] },
      { "type": "pin", "colors": "BY", "lying": true, "dir": 90, "offset": [125, 0] },
      { "type": "pin", "colors": "RY", "lying": true, "dir": 180, "offset": [0, -125] },
      { "type": "pin", "colors": "RY", "lying": true, "dir": 270, "offset": [-125, 0] }
    ]},
    { "pos": [1745, -600], "stack": [
      { "type": "cup", "up": "gray", "offset": [0, 82] },
      { "type": "cup", "up": "gray" },
      { "type": "pin", "colors": "YY", "up": "Y" },
      { "type": "cup", "up": "gray", "offset": [0, -82] }
    ]},
    { "pos": [-1200, -1200], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "YY", "up": "Y" }
    ]},
    { "pos": [1200, -1200], "stack": [
      { "type": "cup", "up": "clear" },
      { "type": "pin", "colors": "BY", "lying": true, "dir": 0, "offset": [0, 125] },
      { "type": "pin", "colors": "BY", "lying": true, "dir": 90, "offset": [125, 0] },
      { "type": "pin", "colors": "RY", "lying": true, "dir": 180, "offset": [0, -125] },
      { "type": "pin", "colors": "RY", "lying": true, "dir": 270, "offset": [-125, 0] }
    ]},
    { "pos": [-600, -1745], "stack": [
      { "type": "cup", "up": "gray", "offset": [-82, 0] },
      { "type": "cup", "up": "gray" },
      { "type": "pin", "colors": "YY", "up": "Y" },
      { "type": "cup", "up": "gray", "offset": [82, 0] }
    ]},
    { "pos": [600, -1745], "stack": [
      { "type": "cup", "up": "gray", "offset": [-82, 0] },
      { "type": "cup", "up": "gray" },
      { "type": "pin", "colors": "YY", "up": "Y" },
      { "type": "cup", "up": "gray", "offset": [82, 0] }
    ]}
  ],
  "goals": {
    "T0": [ { "type": "pin", "colors": "YY", "up": "Y" } ],
    "S1": [ { "type": "pin", "colors": "YY", "up": "Y" } ],
    "S2": [ { "type": "pin", "colors": "YY", "up": "Y" } ],
    "S3": [ { "type": "pin", "colors": "YY", "up": "Y" } ],
    "S4": [ { "type": "pin", "colors": "YY", "up": "Y" } ]
  }
};
});
