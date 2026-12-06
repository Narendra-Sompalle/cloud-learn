import { api } from './api'
import { formatLessonMetadata } from './lessonMetadata'
import lessonMetadataStyles from './lessonMetadata.css?inline'

function removeEmbeddedLessonMetadata(html: string) {
  if (typeof DOMParser === 'undefined') {
    return html.replace(/<div\b[^>]*class=(['"])[^'"]*space-y-1[^'"]*\1[^>]*>[\s\S]*?<strong>\s*Cloud Notes\s*<\/strong>[\s\S]*?Beginner lesson[^<]*<\/div>\s*<\/div>/i, '')
  }
  const document = new DOMParser().parseFromString(html, 'text/html')
  document.querySelector('.cloudpath-lesson-info')?.remove()
  const cloudNotes = [...document.querySelectorAll('strong')].find(element => element.textContent?.trim() === 'Cloud Notes')
  const beginnerMetadata = [...document.querySelectorAll('p,div,small,span')].find(element =>
    /^Beginner lesson\b/i.test((element.textContent ?? '').replace(/\s+/g, ' ').trim()) &&
    !element.querySelector('p,div,small,span'),
  )
  const cloudAncestors = new Set<Element>()
  for (let element = cloudNotes?.parentElement ?? null; element; element = element.parentElement) cloudAncestors.add(element)
  let metadataBlock: Element | null = beginnerMetadata ?? null
  while (metadataBlock && !cloudAncestors.has(metadataBlock)) metadataBlock = metadataBlock.parentElement
  if (metadataBlock === document.body || metadataBlock === document.documentElement) metadataBlock = null
  metadataBlock?.remove()
  return metadataBlock || html.includes('cloudpath-lesson-info')
    ? document.documentElement.outerHTML
    : html
}

/** Builds a restricted preview document for admin and learner lesson HTML. */
export function safeLessonPreviewDocument(html: string, resizeToken?: string) {
  const mediaOrigin = new URL(api.publicUrl('/'), window.location.href).origin
  const withoutEmbeddedMetadata = removeEmbeddedLessonMetadata(formatLessonMetadata(html))
  const withMediaUrls = withoutEmbeddedMetadata.replace(/(\bsrc\s*=\s*)(["'])\/api\/v1\/topic-media\/([0-9a-f-]+)\2/gi, (_match, prefix: string, quote: string, mediaId: string) => `${prefix}${quote}${api.publicUrl(`/api/v1/topic-media/${mediaId}`)}${quote}`)
  // Apply this at render time too, so lessons already stored before the link
  // sanitizer change keep working without requiring an admin to re-upload.
  const withWorkingLinks = withMediaUrls.replace(/<meta\b(?=[^>]*\bhttp-equiv\s*=\s*(["'])content-security-policy\1)[^>]*>/gi, '').replace(/<a\b([^>]*)>/gi, (_match, attributes: string) => {
    const cleanAttributes = attributes
      .replace(/\s+target\s*=\s*(["'])[^"']*\1/gi, '')
      .replace(/\s+rel\s*=\s*(["'])[^"']*\1/gi, '')
    return `<a${cleanAttributes} target="_blank" rel="noopener noreferrer">`
  })
  const nonce = resizeToken ? btoa(resizeToken) : ''
  const scriptPolicy = nonce ? `; script-src 'nonce-${nonce}'` : ''
  const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src 'self' data: ${mediaOrigin}; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'${scriptPolicy}">`
  const styles = '<style>body{font:16px/1.65 system-ui,-apple-system,sans-serif;color:#20354a;max-width:900px;margin:24px auto;padding:0 20px}h1,h2,h3{line-height:1.3;color:#183751}a{color:#236e9a}img,video,table,pre{max-width:100%}video{display:block;width:100%;height:auto;margin:20px 0;border-radius:10px;background:#101923}pre{overflow:auto;background:#f3f6f8;padding:14px;border-radius:8px}code{font-family:ui-monospace,SFMono-Regular,monospace}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd6df;padding:7px 10px;text-align:left}.callout{border-left:4px solid #63a8c9;background:#eff7fb;padding:12px 16px;margin:18px 0;border-radius:5px}</style>'
  const resizeScript = resizeToken ? `<script nonce="${nonce}">(()=>{const token=${JSON.stringify(resizeToken)};const report=()=>{const root=document.documentElement;const body=document.body;parent.postMessage({type:'cloudpath:lesson-height',token,height:Math.max(root.scrollHeight,body?body.scrollHeight:0)},'*')};if(typeof ResizeObserver!=='undefined'){const observer=new ResizeObserver(report);observer.observe(document.documentElement);if(document.body)observer.observe(document.body)}window.addEventListener('message',event=>{const message=event.data;if(event.source===parent&&message?.type==='cloudpath:lesson-height-request'&&message.token===token)report()});window.addEventListener('load',report);document.addEventListener('load',report,true);if(document.fonts?.ready)document.fonts.ready.then(report);report()})()</script>` : ''
  const documentHtml = /<head[^>]*>/i.test(withWorkingLinks)
    ? withWorkingLinks.replace(/<head([^>]*)>/i, `<head$1>${policy}${styles}<style>${lessonMetadataStyles}</style>`)
    : `<!doctype html><html><head>${policy}${styles}<style>${lessonMetadataStyles}</style></head><body>${withWorkingLinks}</body></html>`
  if (!resizeScript) return documentHtml
  if (/<\/body\s*>/i.test(documentHtml)) return documentHtml.replace(/<\/body\s*>/i, `${resizeScript}</body>`)
  if (/<\/html\s*>/i.test(documentHtml)) return documentHtml.replace(/<\/html\s*>/i, `${resizeScript}</html>`)
  return `${documentHtml}${resizeScript}`
}
