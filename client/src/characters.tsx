// 各 AI 部门的原创拟人化角色设计：参考各家品牌色与标志性元素，
// 3D 楼层人物与部门卡片头像共用同一套设定。
export interface CharSpec {
  hair: string;
  hairAlt?: string;
  hairStyle: "twintails" | "long" | "ponytail" | "bun" | "short" | "bob";
  outfit: string;
  inner: string;
  accent: string;
  skin: string;
  accessory: "bean" | "whale" | "moon" | "cloud" | "hairpin" | "twinstar" | "hexagon" | "sunglasses" | "headphones" | "folder" | null;
  skirt: boolean;
  trait: string;
}

export const CHARACTERS: Record<string, CharSpec> = {
  // 豆包：活泼少女感，粉橙双马尾 + 豆子发夹
  doubao: { hair: "#fb923c", hairAlt: "#f472b6", hairStyle: "twintails", outfit: "#f472b6", inner: "#fff7ed", accent: "#fbbf24", skin: "#ffe3c2", accessory: "bean", skirt: true, trait: "活泼少女 · 豆子发夹" },
  // DeepSeek：深海蓝长发 + 鲸鱼尾
  deepseek: { hair: "#1d4ed8", hairAlt: "#38bdf8", hairStyle: "long", outfit: "#1e3a8a", inner: "#dbeafe", accent: "#38bdf8", skin: "#f2c9a4", accessory: "whale", skirt: true, trait: "深海蓝 · 鲸鱼尾" },
  // Kimi：银紫长发 + 月亮发夹
  kimi: { hair: "#c4b5fd", hairAlt: "#8b5cf6", hairStyle: "long", outfit: "#4c1d95", inner: "#ede9fe", accent: "#fde68a", skin: "#ffe9d6", accessory: "moon", skirt: true, trait: "月亮发夹 · 星夜紫" },
  // 通义千问：紫色高马尾 + 云纹发饰
  qwen: { hair: "#7c3aed", hairStyle: "ponytail", outfit: "#6d28d9", inner: "#f5f3ff", accent: "#c4b5fd", skin: "#f2c9a4", accessory: "cloud", skirt: false, trait: "紫色高马尾 · 云纹" },
  // 文心一言：红金丸子头 + 发簪，交领汉元素
  ernie: { hair: "#292524", hairStyle: "bun", outfit: "#b91c1c", inner: "#fef3c7", accent: "#f59e0b", skin: "#ffe3c2", accessory: "hairpin", skirt: true, trait: "红金汉元素 · 发簪" },
  // Gemini：双子星，蓝粉双色双马尾 + 双星发夹
  gemini: { hair: "#60a5fa", hairAlt: "#f472b6", hairStyle: "twintails", outfit: "#312e81", inner: "#e0e7ff", accent: "#facc15", skin: "#ffe9d6", accessory: "twinstar", skirt: true, trait: "双子星 · 蓝粉双马尾" },
  // ChatGPT：薄荷绿短发 + 六边形结发夹
  chatgpt: { hair: "#10b981", hairAlt: "#065f46", hairStyle: "short", outfit: "#065f46", inner: "#ecfdf5", accent: "#34d399", skin: "#f2c9a4", accessory: "hexagon", skirt: false, trait: "薄荷绿 · 六边形结" },
  // Grok：黑色酷感长发 + 墨镜黑夹克
  grok: { hair: "#111827", hairAlt: "#e5e7eb", hairStyle: "long", outfit: "#111827", inner: "#f9fafb", accent: "#e5e7eb", skin: "#e8b98f", accessory: "sunglasses", skirt: false, trait: "黑长直 · 墨镜酷感" },
  // Copilot：多彩渐变发带 + 耳机
  copilot: { hair: "#8b5cf6", hairAlt: "#ec4899", hairStyle: "bob", outfit: "#2563eb", inner: "#eff6ff", accent: "#f472b6", skin: "#ffe3c2", accessory: "headphones", skirt: false, trait: "多彩渐变 · 耳机" },
  // Muse：温暖秘书，暖棕长发 + 金色发夹 + 文件夹
  Muse: { hair: "#92400e", hairAlt: "#d97706", hairStyle: "long", outfit: "#b45309", inner: "#fffbeb", accent: "#f5c451", skin: "#ffe3c2", accessory: "folder", skirt: true, trait: "温暖秘书 · 抱文件夹" },
};

export const BOSS_CHAR: CharSpec = {
  hair: "#1f2937", hairStyle: "short", outfit: "#1f2a44", inner: "#f8fafc",
  accent: "#f5c451", skin: "#f2c9a4", accessory: null, skirt: false, trait: "董事长",
};
export const GENERIC_CHAR: CharSpec = {
  hair: "#44403c", hairStyle: "bob", outfit: "#b45309", inner: "#fffbeb",
  accent: "#f5c451", skin: "#ffe3c2", accessory: null, skirt: true, trait: "前台",
};

export function charFor(slug: string): CharSpec {
  return CHARACTERS[slug] ?? GENERIC_CHAR;
}

/** 部门头像：与 3D 人物同设定的 SVG 半身像。 */
export function Avatar({ slug, size = 44 }: { slug: string; size?: number }) {
  const c = charFor(slug);
  const hairAlt = c.hairAlt ?? c.hair;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={`${slug} 拟人化头像`} className="shrink-0">
      <circle cx="32" cy="32" r="31" fill={c.outfit} opacity="0.28" />
      <circle cx="32" cy="32" r="30.5" fill="none" stroke={c.accent} strokeWidth="1.6" opacity="0.85" />
      {/* 双马尾 / 长发后层 */}
      {c.hairStyle === "twintails" && (
        <>
          <ellipse cx="13" cy="38" rx="6.5" ry="15" fill={c.hair} transform="rotate(10 13 38)" />
          <ellipse cx="51" cy="38" rx="6.5" ry="15" fill={hairAlt} transform="rotate(-10 51 38)" />
          <circle cx="17" cy="22" r="3.4" fill={c.accent} />
          <circle cx="47" cy="22" r="3.4" fill={c.accent} />
        </>
      )}
      {c.hairStyle === "long" && <path d="M16 20 Q12 44 17 58 L47 58 Q52 44 48 20 Q32 8 16 20Z" fill={c.hair} />}
      {c.hairStyle === "ponytail" && <ellipse cx="50" cy="34" rx="6" ry="16" fill={c.hair} transform="rotate(-14 50 34)" />}
      {c.hairStyle === "bob" && <path d="M15 22 Q13 42 18 46 L46 46 Q51 42 49 22 Q32 9 15 22Z" fill={c.hair} />}
      {/* 身体 */}
      <path d="M18 64 Q20 50 32 49 Q44 50 46 64Z" fill={c.outfit} />
      <path d="M27 50 L32 58 L37 50 Q32 48.5 27 50Z" fill={c.inner} />
      {/* 脸 */}
      <circle cx="32" cy="33" r="13.5" fill={c.skin} />
      {/* 刘海 */}
      <path d="M18.5 32 Q18 16 32 15.5 Q46 16 45.5 32 Q42 22 36 24.5 Q32 20 27 24.5 Q21 22 18.5 32Z" fill={c.hair} />
      {c.hairStyle === "bun" && (
        <>
          <circle cx="32" cy="13" r="6" fill={c.hair} />
          <line x1="24" y1="10" x2="42" y2="15" stroke={c.accent} strokeWidth="2" strokeLinecap="round" />
          <circle cx="43" cy="15.5" r="2.6" fill="#dc2626" />
        </>
      )}
      {c.hairStyle === "short" && <path d="M18.5 30 Q19 15 32 15 Q45 15 45.5 30 Q40 20 32 21 Q24 20 18.5 30Z" fill={c.hair} />}
      {/* 眼睛 / 腮红 / 嘴 */}
      {c.accessory === "sunglasses" ? (
        <>
          <rect x="20" y="30" width="10" height="6.5" rx="2" fill="#0b0f16" />
          <rect x="34" y="30" width="10" height="6.5" rx="2" fill="#0b0f16" />
          <rect x="29.5" y="32" width="5" height="1.8" fill="#0b0f16" />
        </>
      ) : (
        <>
          <ellipse cx="26.5" cy="34" rx="1.9" ry="2.6" fill="#26221f" />
          <ellipse cx="37.5" cy="34" rx="1.9" ry="2.6" fill="#26221f" />
          <circle cx="27.2" cy="33" r="0.7" fill="#fff" />
          <circle cx="38.2" cy="33" r="0.7" fill="#fff" />
        </>
      )}
      <ellipse cx="22.5" cy="39" rx="3" ry="1.7" fill="#fda4af" opacity="0.75" />
      <ellipse cx="41.5" cy="39" rx="3" ry="1.7" fill="#fda4af" opacity="0.75" />
      <path d="M29.5 40.5 Q32 42.5 34.5 40.5" fill="none" stroke="#b45309" strokeWidth="1.6" strokeLinecap="round" />
      {/* 标志性配饰 */}
      {c.accessory === "bean" && <ellipse cx="45" cy="21" rx="4.6" ry="3.4" fill="#fde68a" stroke="#f59e0b" strokeWidth="1.4" transform="rotate(-24 45 21)" />}
      {c.accessory === "moon" && <path d="M47 14 A7 7 0 1 0 47 27 A5.6 5.6 0 1 1 47 14Z" fill="#fde68a" />}
      {c.accessory === "whale" && (
        <g fill="#38bdf8">
          <path d="M46 50 Q54 44 55 52 Q51 55 47 54Z" />
          <path d="M46 50 Q40 42 38 49 Q42 53 46 54Z" />
          <circle cx="46" cy="52" r="2.6" fill="#1d4ed8" />
        </g>
      )}
      {c.accessory === "cloud" && (
        <g fill="#f5f3ff">
          <circle cx="43" cy="19" r="3.6" /><circle cx="47.5" cy="20.5" r="2.8" /><circle cx="39" cy="20.5" r="2.6" />
        </g>
      )}
      {c.accessory === "twinstar" && (
        <g fill="#facc15">
          <path d="M15 14 l1.8 3.8 4.2.5 -3.1 2.9.8 4.1 -3.7-2-3.7 2 .8-4.1-3.1-2.9 4.2-.5Z" />
          <path d="M49 14 l1.8 3.8 4.2.5 -3.1 2.9.8 4.1 -3.7-2-3.7 2 .8-4.1-3.1-2.9 4.2-.5Z" fill="#93c5fd" />
        </g>
      )}
      {c.accessory === "hexagon" && (
        <polygon points="45,16 49.5,18.6 49.5,23.8 45,26.4 40.5,23.8 40.5,18.6" fill="none" stroke="#34d399" strokeWidth="2.2" />
      )}
      {c.accessory === "headphones" && (
        <>
          <path d="M17 34 A16 16 0 0 1 47 34" fill="none" stroke="#ec4899" strokeWidth="3.4" />
          <rect x="13.5" y="31" width="6" height="10" rx="3" fill="#2563eb" />
          <rect x="44.5" y="31" width="6" height="10" rx="3" fill="#8b5cf6" />
        </>
      )}
      {c.accessory === "folder" && (
        <g>
          <rect x="38" y="46" width="15" height="11" rx="1.6" fill="#f5c451" transform="rotate(-8 45 51)" />
          <rect x="40" y="43.5" width="7" height="4" rx="1.2" fill="#d97706" transform="rotate(-8 45 51)" />
        </g>
      )}
      {c.accessory === "hairpin" && <circle cx="45" cy="22" r="3" fill="#f59e0b" />}
    </svg>
  );
}
