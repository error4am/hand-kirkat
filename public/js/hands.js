/**
 * Minimal dark duotone vector SVG hand illustrations for Hand Kirkat:
 * fist, 1, 2, 3, 4, 5, 6 (thumb), 10 (double five), 20 (amber power double hands).
 */

const FINGER_LABELS = {
  fist: 'closed fist',
  1: '1 finger',
  2: '2 fingers',
  3: '3 fingers',
  4: '4 fingers',
  5: '5 fingers',
  6: '6 (thumb)',
  10: '10 (double five)',
  20: '20 (power twenty)'
};

function renderSingleHandInner({
  thumbUp = false,
  indexUp = false,
  middleUp = false,
  ringUp = false,
  pinkyUp = false,
  cuffColor = '#10b981',
  handFill = '#18181d',
  handShade = '#24242b',
  stroke = '#e4e4e7'
}) {
  const fingers = [];

  if (indexUp) {
    fingers.push(`<rect x="44" y="18" width="13" height="54" rx="6.5" fill="${handFill}" stroke="${stroke}" stroke-width="2.2"/>`);
  } else {
    fingers.push(`<rect x="43" y="56" width="14" height="17" rx="7" fill="${handShade}" stroke="${stroke}" stroke-width="2.2"/>`);
  }

  if (middleUp) {
    fingers.push(`<rect x="59" y="10" width="13" height="62" rx="6.5" fill="${handFill}" stroke="${stroke}" stroke-width="2.2"/>`);
  } else {
    fingers.push(`<rect x="58" y="56" width="14" height="17" rx="7" fill="${handShade}" stroke="${stroke}" stroke-width="2.2"/>`);
  }

  if (ringUp) {
    fingers.push(`<rect x="74" y="16" width="13" height="56" rx="6.5" fill="${handFill}" stroke="${stroke}" stroke-width="2.2"/>`);
  } else {
    fingers.push(`<rect x="73" y="57" width="14" height="17" rx="7" fill="${handShade}" stroke="${stroke}" stroke-width="2.2"/>`);
  }

  if (pinkyUp) {
    fingers.push(`<rect x="89" y="27" width="12" height="46" rx="6" fill="${handFill}" stroke="${stroke}" stroke-width="2.2"/>`);
  } else {
    fingers.push(`<rect x="88" y="60" width="13" height="16" rx="6.5" fill="${handShade}" stroke="${stroke}" stroke-width="2.2"/>`);
  }

  const thumbSvg = thumbUp
    ? `<path d="M41 78 C24 72 16 44 26 28 C31 20 42 24 41 36 L44 64 Z" fill="${handFill}" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>`
    : `<path d="M40 76 C28 74 28 58 43 58 L60 60 C65 61 65 72 58 74 Z" fill="${handShade}" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>`;

  return `
    ${fingers.join('')}
    <rect x="40" y="60" width="62" height="48" rx="18" fill="${handFill}" stroke="${stroke}" stroke-width="2.2"/>
    ${thumbSvg}
    <rect x="51" y="102" width="40" height="15" rx="5" fill="${handShade}" stroke="${stroke}" stroke-width="2.2"/>
    <rect x="46" y="114" width="50" height="18" rx="6" fill="${cuffColor}" stroke="${stroke}" stroke-width="2"/>
  `;
}

function getPoseConfig(value, cuffColor, stroke) {
  switch (value) {
    case 1:
      return { indexUp: true, cuffColor, stroke };
    case 2:
      return { indexUp: true, middleUp: true, cuffColor, stroke };
    case 3:
      return { indexUp: true, middleUp: true, ringUp: true, cuffColor, stroke };
    case 4:
      return { indexUp: true, middleUp: true, ringUp: true, pinkyUp: true, cuffColor, stroke };
    case 5:
      return { thumbUp: true, indexUp: true, middleUp: true, ringUp: true, pinkyUp: true, cuffColor, stroke };
    case 6:
      return { thumbUp: true, cuffColor, stroke };
    default:
      return { cuffColor, stroke };
  }
}

/**
 * Generates an SVG string for a hand value ('fist', 1..6, 10, 20).
 */
export function renderHandSvg(value, {
  side = 'left',
  cuffColor = '#10b981',
  decorative = false,
  playerLabel = ''
} = {}) {
  const key = value === 'fist' ? 'fist' : Number(value);
  const labelDesc = FINGER_LABELS[key] || String(key);
  const ariaAttrs = decorative
    ? 'aria-hidden="true"'
    : `role="img" aria-label="${playerLabel ? `${playerLabel} hand showing ` : 'Hand showing '}${labelDesc}"`;

  const flipAttr = side === 'right' ? 'transform="translate(140, 0) scale(-1, 1)"' : '';

  if (key === 10 || key === 20) {
    const isTwenty = key === 20;
    const accent = '#f59e0b';
    const badgeFill = '#111114';
    const badgeText = isTwenty ? '20' : '10';
    const ring = isTwenty
      ? `<circle cx="70" cy="64" r="54" fill="rgba(245, 158, 11, 0.08)" stroke="${accent}" stroke-width="1.5" stroke-dasharray="5 4"/>`
      : `<circle cx="70" cy="64" r="52" fill="rgba(245, 158, 11, 0.05)" stroke="#52525b" stroke-width="1.5" stroke-dasharray="4 4"/>`;
    const strokeColor = isTwenty ? '#fde68a' : '#e4e4e7';
    const fivePose = getPoseConfig(5, isTwenty ? accent : cuffColor, strokeColor);
    const miniHand = renderSingleHandInner(fivePose);

    return `
      <svg viewBox="0 0 140 140" ${ariaAttrs}>
        ${ring}
        <g transform="translate(2, 16) scale(0.56)">
          ${miniHand}
        </g>
        <g transform="translate(138, 16) scale(-0.56, 0.56)">
          ${miniHand}
        </g>
        <rect x="44" y="90" width="52" height="26" rx="8" fill="${badgeFill}" stroke="${accent}" stroke-width="2"/>
        <text x="70" y="108" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-weight="700" font-size="16" fill="#ffb95f">${badgeText}</text>
      </svg>
    `;
  }

  const inner = renderSingleHandInner(getPoseConfig(key, cuffColor, '#e4e4e7'));
  const numberPill = key === 'fist'
    ? ''
    : `<circle cx="114" cy="24" r="15" fill="#111114" stroke="${cuffColor}" stroke-width="2"/>
       <text x="114" y="29" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-weight="700" font-size="14" fill="#fafafa">${key}</text>`;

  return `
    <svg viewBox="0 0 140 140" ${ariaAttrs}>
      <g ${flipAttr}>
        ${inner}
      </g>
      ${numberPill}
    </svg>
  `;
}
