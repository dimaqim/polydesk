# Third-party materials

- Onest, Golos Text and IBM Plex Mono are self-hosted WOFF2 fonts. SIL Open Font License files accompany them in `src/app/fonts/` or `public/licenses/`.
- Liquid Metal GLSL was supplied by the user. Its palette is preserved; its lifecycle is adapted to a bounded OffscreenCanvas worker, visibility pausing and reduced motion.
- Animated SVG edge styling is adapted from [xyflow/xyflow](https://github.com/xyflow/xyflow/blob/main/packages/system/src/styles/init.css), MIT, copyright 2019–2025 webkid GmbH. License: `public/licenses/xyflow-MIT.txt`. The full graph-editor library is not bundled.
- Lucide supplies interface SVG icons. Wallet avatars use MetaMask's MIT-licensed Maskicon generator and palette, rendered locally from the owner's EVM address; source revision and attribution are in `src/domain/metamask-avatar.ts` and `public/licenses/metamask-maskicon.txt`.
- MetaMask and Polymarket brand marks identify the providers. Attribution: `public/licenses/provider-logos.txt`. Market artwork comes from public Polymarket metadata; team logos are not fabricated.
- Runtime libraries and their licenses remain in package metadata: Next.js, React, Zustand, Zod, Radix, Motion, Lucide, official Supabase/Polymarket SDKs, viem, next-themes and Undici.
- Agentation 3.1.2, PolyForm Shield 1.0.0, was enabled at the user's request. Its package license remains in node_modules.

- Иконки Dota 2 и Counter-Strike в навигации матчей: [Simple Icons](https://github.com/simple-icons/simple-icons), CC0; `public/game-logos/`, текст лицензии `public/licenses/simple-icons-CC0.txt`.
