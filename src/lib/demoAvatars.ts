export function demoAvatarDataUrl(initials: string, background: string, accent: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" role="img">
  <rect width="128" height="128" fill="${background}"/>
  <circle cx="64" cy="50" r="22" fill="${accent}"/>
  <ellipse cx="64" cy="108" rx="36" ry="28" fill="${accent}"/>
  <text x="64" y="58" text-anchor="middle" font-family="Georgia, serif" font-size="18" fill="${background}">${initials}</text>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
