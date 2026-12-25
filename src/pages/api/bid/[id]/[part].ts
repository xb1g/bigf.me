import type { APIRoute } from 'astro'

// Passes sealed download pieces from B2 to the bid page, so the bucket needs no CORS rule.
// The pieces are encrypted (scripts/bid-files.mjs); only the page's password opens them.
export const GET: APIRoute = async ({ params }) => {
  const { id = '', part = '' } = params
  if (!/^[0-9a-f]{32}$/.test(id) || !/^\d{1,3}$/.test(part)) return new Response('Not found', { status: 404 })

  const piece = await fetch(`${import.meta.env.B2_BUCKET_PUBLIC_URL}/bid/${id}/${Number(part)}`)
  if (!piece.ok || !piece.body) return new Response('Not found', { status: piece.status === 404 ? 404 : 502 })

  return new Response(piece.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Robots-Tag': 'noindex',
    },
  })
}
