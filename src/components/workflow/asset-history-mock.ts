import type { Asset, HistoryItem } from "./asset-history-types";

function svgDataUrl(svg: string) {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function productSvg(seed: number, accent = "#f4f1ec") {
  const shapes = [
    `<path d="M72 78c18-20 31-20 50 0l28 34-22 20-14-17v107H80V115l-14 17-22-20 28-34z" fill="${accent}" stroke="#dedede" stroke-width="3"/><path d="M92 85c7 8 18 8 26 0" fill="none" stroke="#d8d8d8" stroke-width="3"/>`,
    `<path d="M70 54h76l26 44-22 18-14-23v112H80V93l-14 23-22-18 26-44z" fill="${accent}" stroke="#dedede" stroke-width="3"/><path d="M96 58v145M120 58v145" stroke="#e5e5e5" stroke-width="2"/>`,
    `<path d="M79 52h54l14 156H62L79 52z" fill="${accent}" stroke="#dedede" stroke-width="3"/><path d="M106 52v156" stroke="#e5e5e5" stroke-width="2"/>`,
    `<path d="M72 48h68c14 42 24 88 29 158H43c5-70 15-116 29-158z" fill="${accent}" stroke="#dedede" stroke-width="3"/><path d="M86 58c10 13 31 13 41 0" fill="none" stroke="#d8d8d8" stroke-width="3"/>`,
    `<path d="M83 44h46l38 162H45L83 44z" fill="${accent}" stroke="#dedede" stroke-width="3"/><path d="M83 44c11 18 35 18 46 0" fill="none" stroke="#d8d8d8" stroke-width="3"/>`,
  ];
  const shape = shapes[seed % shapes.length];
  return svgDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 220 240">
      <rect width="220" height="240" rx="14" fill="#f8f8f7"/>
      <ellipse cx="110" cy="219" rx="62" ry="9" fill="#e9e9e6"/>
      <g transform="translate(${(seed % 3) * 4 - 4} 2)">${shape}</g>
    </svg>
  `);
}

function historySvg(seed: number) {
  const panels = [
    ["#f8f4ec", "#d6c7ae", "#9e8f78"],
    ["#f5eee2", "#cdbfa6", "#836f57"],
    ["#f7f2e8", "#e0d4c0", "#a59378"],
  ][seed % 3];

  return svgDataUrl(`
    <svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300">
      <rect width="480" height="300" rx="12" fill="${panels[0]}"/>
      <rect x="20" y="22" width="130" height="110" rx="8" fill="#fffdf8" stroke="${panels[1]}" stroke-width="3"/>
      <rect x="174" y="22" width="130" height="110" rx="8" fill="#fffdf8" stroke="${panels[1]}" stroke-width="3"/>
      <rect x="328" y="22" width="130" height="110" rx="8" fill="#fffdf8" stroke="${panels[1]}" stroke-width="3"/>
      <rect x="20" y="160" width="205" height="118" rx="8" fill="#fffdf8" stroke="${panels[1]}" stroke-width="3"/>
      <rect x="254" y="160" width="204" height="118" rx="8" fill="#fffdf8" stroke="${panels[1]}" stroke-width="3"/>
      <circle cx="86" cy="76" r="34" fill="none" stroke="${panels[2]}" stroke-width="8"/>
      <path d="M70 160c58 14 95 47 122 102" fill="none" stroke="${panels[2]}" stroke-width="9" stroke-linecap="round"/>
      <path d="M318 174h91M318 202h91M318 230h64" stroke="${panels[2]}" stroke-width="8" stroke-linecap="round"/>
      <path d="M194 82c32-20 66-20 96 0M210 102c20-11 42-11 64 0" stroke="${panels[2]}" stroke-width="7" stroke-linecap="round"/>
    </svg>
  `);
}

const assetNames = [
  "白色短袖连帽卫衣",
  "白色硬袖连体短裤_02",
  "白色高腰束脚裤",
  "白色泡泡袖连体短裤",
  "白色无袖西装连衣裙",
  "白色无袖针织连衣裙",
  "薄荷绿短袖连体裤",
  "白T恤黑色牛仔背带裤",
  "藏青色直筒西装裤",
  "藏青色双排扣风衣",
  "粉色镂空褶皱连衣裙",
  "粉色蕾丝白纱吊带裙",
  "粉色交叉挂脖背心",
  "粉色新中式盘扣上衣",
  "浅粉色蓬蓬半身裙",
  "格纹高腰半身裙",
  "黑白拼接长裙",
  "黑色工装连体裤",
  "黑色基础圆领T恤",
  "黑色棒球领短袖",
];

export function createMockAssets(): Asset[] {
  const now = "2026-03-19T10:00:00.000Z";
  return assetNames.map((name, index) => {
    const url = productSvg(index, index === 6 ? "#b6ded3" : index > 9 && index < 15 ? "#f7d8d5" : "#f7f7f3");
    return {
      id: `asset_${String(index + 1).padStart(3, "0")}`,
      userId: "user_001",
      canvasId: "canvas_001",
      name,
      description: "我的资产库 mock 服装素材",
      mediaType: "image",
      category: index < 7 ? "object" : index < 11 ? "person" : index < 15 ? "style" : "object",
      scope: "personal",
      source: "upload",
      url,
      thumbnailUrl: url,
      previewUrl: url,
      mimeType: "image/svg+xml",
      tags: ["服装", "白底", name.slice(0, 2)],
      isFavorite: false,
      isDeleted: false,
      usedCount: index % 4,
      lastUsedAt: index % 3 === 0 ? "2026-03-19T12:00:00.000Z" : null,
      createdAt: now,
      updatedAt: now,
      metadata: { mock: true },
    };
  });
}

export function createMockHistory(): HistoryItem[] {
  return [0, 1, 2].map((index) => {
    const url = historySvg(index);
    return {
      id: `history_${String(index + 1).padStart(3, "0")}`,
      userId: "user_001",
      canvasId: "canvas_001",
      mediaType: "image",
      status: "success",
      source: "text_to_image",
      title: ["窗帘安装方案 01", "窗帘细节推演 02", "窗帘组合版式 03"][index],
      url,
      thumbnailUrl: url,
      previewUrl: url,
      prompt: "modern curtain installation instruction poster",
      modelName: "gpt-image-2",
      width: 480,
      height: 300,
      seed: 2048 + index,
      isSavedToAsset: false,
      isDeleted: false,
      createdAt: `2026-03-19T09:${30 + index * 7}:00.000Z`,
      updatedAt: `2026-03-19T09:${30 + index * 7}:00.000Z`,
    };
  });
}
