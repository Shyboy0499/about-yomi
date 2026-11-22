// ---------------------------------------------------------------------------
// The illustrated Yomi: one sitting cat drawn as inline SVG.
// Colours come from CSS variables (--fur, --markings, --chest, --eyes, --nose)
// that main.js sets from `yomi.look`, so nothing here needs editing.
// Parts that move have classes: .tail, .head, .ear-l/.ear-r, .eye, .pupil.
// ---------------------------------------------------------------------------

/**
 * @param {string} id   unique prefix, so several cats can share a page
 * @param {object} opts { head: true } draws just the face (for avatars)
 */
export function catSVG(id, { head = false } = {}) {
    const box = head ? '84 44 232 236' : '30 40 360 410';
    const label = head ? '' : '<title>Yomi, illustrated. Tap to pet.</title>';
    return `
<svg class="cat${head ? ' cat-head-only' : ''}" viewBox="${box}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Yomi">
  ${label}
  <defs>
    <clipPath id="${id}-eye"><ellipse rx="23" ry="21"/></clipPath>
  </defs>

  ${head ? '' : `
  <ellipse class="c-shadow" cx="200" cy="432" rx="142" ry="11"/>

  <g class="tail">
    <path class="c-fur-shade tail-line" d="M300 414 C362 422 386 372 367 322 C355 290 357 262 375 246"/>
    <path class="c-mark tail-stripes" pathLength="100" d="M300 414 C362 422 386 372 367 322 C355 290 357 262 375 246"/>
    <circle class="c-mark" cx="375" cy="246" r="14"/>
  </g>

  <g class="body">
    <ellipse class="c-fur-shade" cx="120" cy="390" rx="52" ry="38"/>
    <ellipse class="c-fur-shade" cx="280" cy="390" rx="52" ry="38"/>
    <path class="c-fur" d="M200 220 C252 220 282 262 292 318 C300 362 312 398 304 428 L96 428 C88 398 100 362 108 318 C118 262 148 220 200 220 Z"/>
    <path class="c-chest" d="M200 246 C232 246 248 286 242 330 C237 368 220 392 200 398 C180 392 163 368 158 330 C152 286 168 246 200 246 Z"/>
    <path class="c-mark-soft" d="M118 300 Q134 306 142 322 M112 330 Q128 334 136 350 M282 300 Q266 306 258 322 M288 330 Q272 334 264 350"/>
    <rect class="c-fur" x="160" y="318" width="41" height="104" rx="20"/>
    <rect class="c-fur" x="199" y="318" width="41" height="104" rx="20"/>
    <path class="c-fur-line" d="M200 338 L200 412"/>
    <ellipse class="c-paw" cx="178" cy="421" rx="24" ry="13"/>
    <ellipse class="c-paw" cx="222" cy="421" rx="24" ry="13"/>
    <path class="c-toe" d="M171 414 L171 426 M185 414 L185 426 M215 414 L215 426 M229 414 L229 426"/>
  </g>

  <path class="c-collar" d="M146 252 Q200 292 254 252"/>
  <circle class="c-tag" cx="200" cy="285" r="10"/>
  <path class="c-tag-mark" d="M196 282 L200 286 L204 282 M200 286 L200 290"/>
  `}

  <g class="head">
    <g class="ear ear-l">
      <path class="c-fur" d="M104 168 C100 120 104 84 116 60 C120 52 128 52 134 58 C152 74 168 90 182 108 Z"/>
      <path class="c-ear" d="M118 150 C116 116 120 92 127 77 C140 90 152 104 162 116 Z"/>
    </g>
    <g class="ear ear-r">
      <path class="c-fur" d="M296 168 C300 120 296 84 284 60 C280 52 272 52 266 58 C248 74 232 90 218 108 Z"/>
      <path class="c-ear" d="M282 150 C284 116 280 92 273 77 C260 90 248 104 238 116 Z"/>
    </g>

    <path class="c-fur" d="M200 98 C262 98 300 132 304 178 C307 210 296 236 272 250 C252 262 228 266 200 266 C172 266 148 262 128 250 C104 236 93 210 96 178 C100 132 138 98 200 98 Z"/>
    <path class="c-muzzle" d="M200 200 C226 200 240 214 238 232 C236 250 220 258 200 258 C180 258 164 250 162 232 C160 214 174 200 200 200 Z"/>
    <path class="c-mark-line" d="M186 112 Q188 124 190 136 M200 106 L200 134 M214 112 Q212 124 210 136"/>
    <path class="c-mark-line thin" d="M98 186 L122 190 M100 202 L121 202 M302 186 L278 190 M300 202 L279 202"/>

    <ellipse class="c-blush" cx="134" cy="222" rx="15" ry="8"/>
    <ellipse class="c-blush" cx="266" cy="222" rx="15" ry="8"/>

    ${eye(id, 'eye-l', 158)}
    ${eye(id, 'eye-r', 242)}

    <path class="c-nose" d="M189 212 Q200 205 211 212 Q207 222 200 224 Q193 222 189 212 Z"/>
    <ellipse class="c-mouth-open" cx="200" cy="241" rx="7.5" ry="6.5"/>
    <path class="c-mouth" d="M200 224 L200 231 M186 234 Q193 241 200 231 Q207 241 214 234"/>
    <path class="c-whisker" d="M128 216 L54 204 M128 224 L50 226 M130 232 L58 248 M272 216 L346 204 M272 224 L350 226 M270 232 L342 248"/>
  </g>
</svg>`;
}

function eye(id, cls, x) {
    return `
    <g class="eye ${cls}" transform="translate(${x} 182)">
      <g class="eye-ball" clip-path="url(#${id}-eye)">
        <ellipse class="c-eye" rx="23" ry="21"/>
        <g class="pupil">
          <ellipse class="c-pupil" rx="8.5" ry="15"/>
          <circle class="c-shine" cx="-6" cy="-7" r="4.5"/>
          <circle class="c-shine" cx="5" cy="6" r="2"/>
        </g>
      </g>
      <ellipse class="c-eye-line eye-rim" rx="23" ry="21"/>
      <path class="c-happy" d="M-20 6 Q0 -16 20 6"/>
    </g>`;
}

// Small SVG pictures used around the page. All share one palette via classes.
export const icons = {
    paw: `<svg viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="27" rx="9" ry="7.5"/><ellipse cx="9" cy="17" rx="4" ry="5"/><ellipse cx="16" cy="10" rx="4" ry="5"/><ellipse cx="24" cy="10" rx="4" ry="5"/><ellipse cx="31" cy="17" rx="4" ry="5"/></svg>`,
    heart: `<svg viewBox="0 0 32 30" aria-hidden="true"><path d="M16 29 C6 21 1 15 1 9 C1 4.5 4.6 1 9 1 C12 1 14.6 2.7 16 5.2 C17.4 2.7 20 1 23 1 C27.4 1 31 4.5 31 9 C31 15 26 21 16 29 Z"/></svg>`,

    // A day with Yomi
    morning: `<svg viewBox="0 0 160 120" aria-hidden="true">
        <circle class="i-sun" cx="126" cy="30" r="14"/>
        <path class="i-ray" d="M126 6 V10 M126 50 V54 M102 30 H106 M146 30 H150 M109 13 L112 16 M140 44 L143 47 M143 13 L140 16 M112 44 L109 47"/>
        <ellipse class="i-dark" cx="70" cy="80" rx="46" ry="9"/>
        <circle class="i-kibble" cx="52" cy="78" r="6"/><circle class="i-kibble" cx="66" cy="74" r="6"/><circle class="i-kibble" cx="80" cy="77" r="6"/><circle class="i-kibble" cx="92" cy="80" r="5"/><circle class="i-kibble" cx="60" cy="82" r="5"/>
        <path class="i-bowl" d="M22 80 H118 C116 100 98 110 70 110 C42 110 24 100 22 80 Z"/>
        <path class="i-bowl-band" d="M30 94 H110"/>
        <path class="i-steam" d="M56 58 C50 50 62 46 56 38 M74 56 C68 48 80 44 74 36"/>
    </svg>`,
    noon: `<svg viewBox="0 0 160 120" aria-hidden="true">
        <rect class="i-frame" x="30" y="10" width="100" height="78" rx="8"/>
        <rect class="i-sky" x="38" y="18" width="84" height="62" rx="4"/>
        <circle class="i-sun" cx="80" cy="46" r="16"/>
        <path class="i-frame-line" d="M80 18 V80 M38 49 H122"/>
        <path class="i-beam" d="M38 88 L122 88 L150 116 L10 116 Z"/>
        <path class="i-cushion" d="M36 104 C36 94 124 94 124 104 C124 114 36 114 36 104 Z"/>
    </svg>`,
    afternoon: `<svg viewBox="0 0 160 120" aria-hidden="true">
        <path class="i-thread" d="M98 92 C120 108 136 84 148 104"/>
        <circle class="i-yarn" cx="70" cy="62" r="40"/>
        <path class="i-yarn-line" d="M38 40 C58 54 66 82 62 100 M52 26 C74 42 88 72 86 98 M74 22 C92 36 104 58 108 76 M34 70 C54 66 82 72 104 90 M40 88 C58 84 78 88 92 98"/>
        <path class="i-spark" d="M128 30 L131 40 L141 43 L131 46 L128 56 L125 46 L115 43 L125 40 Z"/>
    </svg>`,
    night: `<svg viewBox="0 0 160 120" aria-hidden="true">
        <path class="i-moon" d="M92 14 C70 20 58 44 66 66 C74 88 98 98 120 92 C100 108 66 104 50 82 C32 58 44 22 74 12 C80 10 86 11 92 14 Z"/>
        <path class="i-star" d="M120 26 L122 32 L128 34 L122 36 L120 42 L118 36 L112 34 L118 32 Z"/>
        <path class="i-star" d="M138 58 L139.5 62 L143.5 63.5 L139.5 65 L138 69 L136.5 65 L132.5 63.5 L136.5 62 Z"/>
        <circle class="i-star" cx="30" cy="30" r="2.5"/><circle class="i-star" cx="140" cy="16" r="2"/>
        <text class="i-z" x="104" y="80">z</text><text class="i-z small" x="120" y="66">z</text>
        <path class="i-bed" d="M30 108 C30 96 130 96 130 108 Z"/>
    </svg>`,

    // Favourite things
    fish: `<svg viewBox="0 0 64 64" aria-hidden="true"><path class="i-fill" d="M8 32 C18 18 38 16 50 32 C38 48 18 46 8 32 Z"/><path class="i-fill" d="M48 32 L60 22 L58 32 L60 42 Z"/><circle class="i-dot" cx="18" cy="30" r="2.6"/><path class="i-line" d="M30 24 C34 28 34 36 30 40"/></svg>`,
    feather: `<svg viewBox="0 0 64 64" aria-hidden="true"><path class="i-fill" d="M50 8 C30 10 16 26 16 44 L22 48 C40 48 54 32 56 12 Z"/><path class="i-line" d="M50 14 L10 58 M38 24 L30 22 M44 30 L34 30 M34 40 L26 38"/></svg>`,
    box: `<svg viewBox="0 0 64 64" aria-hidden="true"><path class="i-fill" d="M10 26 L32 34 L54 26 L54 50 L32 58 L10 50 Z"/><path class="i-fill alt" d="M10 26 L32 18 L54 26 L32 34 Z"/><path class="i-line" d="M10 26 L2 16 L24 10 L32 18 M54 26 L62 16 L40 10 L32 18 M32 34 L32 58"/></svg>`,
    drop: `<svg viewBox="0 0 64 64" aria-hidden="true"><path class="i-fill" d="M32 6 C40 20 50 30 50 42 C50 52 42 58 32 58 C22 58 14 52 14 42 C14 30 24 20 32 6 Z"/><path class="i-line no" d="M8 8 L56 56"/></svg>`,
};
