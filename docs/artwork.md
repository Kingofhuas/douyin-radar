# 演示封面

[covers.webp](../public/covers.webp) 使用 OpenAI 内置图像生成工具一次生成，按 4 行 4 列排列，随后用 sharp 转为 WebP（质量 85）。所有画面仅供演示，均为虚构，与真实抖音账号及作品无关。

## 生成提示词

```text
Use case: photorealistic-natural
Asset type: one square sprite atlas of Chinese short-video photography covers for a local demo.
Primary request: Generate ONE edge-to-edge square photograph contact sheet with exactly 16 independent full-color editorial photographs in a perfectly aligned 4-column × 4-row grid. Every tile is a square, exactly a quarter of the width and a quarter of the height. Each new row starts at 25%, 50%, 75% of the total height, each new column starts at 25%, 50%, 75% of the total width. Images touch each other with sharp straight edges. No outer margin, no gutters, no borders, no rounded corners, no titles, text, numbering, logos or watermarks anywhere.
Style: Authentic, appealing lifestyle and travel photography in China with vivid natural colors, dramatic light, accurate textures. High local contrast, simple close compositions, subjects centered in their own tile to read clearly at very small size. People are fully clothed adults.
From left to right in each row, one scene per tile, exactly this order:
Row 1: (1) Candid young adult East Asian woman in a breezy white shirt at the seaside, golden sunset casting warm light across her smiling face and windblown hair. (2) Majestic snow-capped alpine mountains, pines, and brilliant jade lake. (3) Hand holding a dark smartphone taking a photo of a neon-lit street at night with blue and pink bokeh. (4) Warm wood minimalist home studio desk by sunny window, green plant.
Row 2: (5) Candid East Asian adult woman's portrait with a bright red umbrella in a Chinese old town. (6) Black retro mirrorless camera with lens, close-up. (7) Brilliant orange sunset over a silhouetted city skyline. (8) Pour-over coffee cafe still life.
Row 3: (9) Lush misty green forest trail. (10) Fashionably dressed adult East Asian male portrait on an urban overpass. (11) Glowing tent under starry night sky in mountains. (12) Closeup of pink cherry blossoms against clear blue sky.
Row 4: (13) Orange tabby cat by sunny window. (14) Cyclists on a leafy city street in morning sunlight. (15) Airplane wing above fluffy pink clouds. (16) Chinese breakfast spread of bowls of congee, youtiao and steamed buns on a table.
Ensure the 4 by 4 square grid fills the entire canvas with NO spaces or visible lines between photos.
```
