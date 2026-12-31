// Small editorial illustrations, all drawn on the same baseline.
export function PlanArt({ index }: { index: number }) {
  const paper = 'var(--q-card)';
  const wash = 'var(--plan-wash)';
  const ink = 'var(--plan-ink)';
  const mid = 'var(--plan-mid)';
  return <svg className="plan-art" aria-hidden="true" viewBox="0 0 128 84" fill="none" stroke={ink}
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="61" cy="43" r="37" fill={wash} stroke="none" />
    {index === 0 && <>
      <path fill={mid} d="M18 65q-12-5-3-16 2-14 10-16 11 4 10 22l-3 10z"/>
      <path d="M25 47v24m-5-17 5 5"/>
      <path fill={paper} d="M35 70V36L58 15l22 21v34Z"/>
      <path fill={mid} d="M58 15h26l19 21H80z"/>
      <path fill={wash} d="M80 36h20v34H80z"/>
      <path d="m30 39 28-25 24 24M44 70V50h11v20M47 59h1M61 49h10v10H61z"/>
      <circle cx="58" cy="34" r="4" fill={mid}/>
      <path fill={paper} d="M63 66v-5q0-5 10-6l6-9h20l8 9q8 0 8 6v5z"/>
      <path fill={mid} d="m78 55 5-6h14l5 6z"/>
      <path d="M90 49v6m-26 5h4m42 0h4"/>
      <circle cx="75" cy="66" r="5" fill={ink}/><circle cx="104" cy="66" r="5" fill={ink}/>
    </>}
    {index === 1 && <>
      <path fill={mid} d="m24 20 48-8 9 53-48 7z"/>
      <path fill={paper} d="M35 12h35l12 12v47H35z"/>
      <path fill={wash} d="M70 12v12h12Z"/>
      <path d="M45 28h14m-14 9h25m-25 7h19m-19 7h14m-14 11q4-10 6-4t6 1"/>
      <path fill={mid} d="M84 31q10 7 21 8 0 25-21 33-20-8-20-33 11-1 20-8Z"/>
      <path fill={paper} d="M84 37q10 6 15 6-1 15-15 23-13-7-14-23 6-1 14-6Z"/>
      <path d="m78 51 5 5 10-11" strokeWidth="2.8"/>
      <path d="M96 16v9m-4-5h8M20 43v6m-3-3h6"/>
    </>}
    {index === 2 && <>
      <circle cx="40" cy="33" r="11" fill={mid}/>
      <path d="M40 16v-4M23 33h-4m8-12-3-3m29 3 3-3"/>
      <path d="m12 66 31-27 14 12 29-30 28 44v6H12z" fill={paper}/>
      <path fill={mid} d="m86 21 28 44v6H89L75 45l7 2-4-7z"/>
      <path d="m70 38 9-3 4 4 5-5 9 4M86 21V5l15 4-15 5"/>
      <path fill={wash} d="M12 64Q37 46 64 59q30-14 51 5v7H12z"/>
      <path fill={paper} d="M47 71q34-9 15-13-4-2 11-6-11 4-4 6 20 6 2 13z"/>
      <path d="M28 61v10m-5-8 5-10 5 10zm77 2v6m-4-6 4-9 4 9z"/>
    </>}
    {index === 3 && <>
      <path fill={paper} d="M27 32h69v39H27z"/>
      <path fill={mid} d="M34 14h56l12 21H22z"/>
      <path fill={paper} d="M45 14h11l-2 21H38zm22 0h12l7 21H70z"/>
      <path fill={paper} d="M22 35h80v2a8 8 0 0 1-16 0 8 8 0 0 1-16 0 8 8 0 0 1-16 0 8 8 0 0 1-16 0 8 8 0 0 1-16 0z"/>
      <path fill={wash} d="M35 50h16v21H35zm24 0h28v13H59z"/>
      <path d="M47 60h1m17-2 4-4m3 5 5-5"/>
      <path fill={mid} d="M83 71v-7h25v7zM88 64v-7h25v7zM83 57v-7h25v7z"/>
      <path d="M102 53v2m5 5v2m-6 4v2M106 13v10m-5-5h10"/>
    </>}
    <path d="M10 71h107m-113 0h2m115 0h3"/>
  </svg>;
}
