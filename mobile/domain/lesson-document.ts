import { Element, isTag } from 'domhandler'
import { parseDocument, DomUtils } from 'htmlparser2'
import type { CatalogTopic } from '@/types/catalog'

export type ReadingSection = { id: string; title: string; text?: string; terms?: string[] }
export type LessonMedia = { id: string; kind: 'video' | 'external'; title: string; sources: { url: string; type?: string }[]; poster?: string }

/** Render the same published article as web, as one native reading document. */
export function lessonDocument(topic: CatalogTopic) {
  const document = parseDocument(topic.content_html ?? '')
  const media: LessonMedia[] = []
  const blocked = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'iframe', 'object', 'embed', 'form', 'input', 'button'])
  const clean = (nodes: typeof document.children) => {
    for (const node of [...nodes]) {
      if (isTag(node) && (node.name === 'video' || node.name === 'iframe')) {
        const sources = [
          ...(node.attribs.src ? [{ url: node.attribs.src, type: node.attribs.type }] : []),
          ...DomUtils.findAll(child => child.name === 'source' && Boolean(child.attribs.src), node.children).map(child => ({ url: child.attribs.src, type: child.attribs.type })),
        ].filter(source => /^(?:https?:\/\/|\/|\.\.?\/|data:video\/)/i.test(source.url) || !/^[a-z][a-z\d+.-]*:/i.test(source.url))
        const id = String(media.length)
        media.push({ id, kind: node.name === 'video' ? 'video' : 'external', title: node.attribs.title || `Lesson video ${media.length + 1}`, sources, poster: node.attribs.poster })
        DomUtils.replaceElement(node, new Element('lesson-video', { 'data-media-id': id }, []))
        continue
      }
      if (node.type === 'comment' || isTag(node) && blocked.has(node.name)) { DomUtils.removeElement(node); continue }
      if (isTag(node)) {
        for (const name of Object.keys(node.attribs)) if (/^on/i.test(name)) delete node.attribs[name]
        clean(node.children)
      }
    }
  }
  clean(document.children)
  // Imported packages may append <video> after </html>. Browsers reparent it;
  // preserve those trailing nodes in the native document as well.
  const unwrap = (nodes: typeof document.children): string => nodes.map(node => isTag(node) && ['html', 'body'].includes(node.name) ? unwrap(node.children) : DomUtils.getOuterHTML(node)).join('')
  const html = unwrap(document.children).trim()
  const hasArticle = Boolean(media.length || DomUtils.textContent(document).trim() || /<(img|svg)\b/i.test(html))
  const heading = DomUtils.findOne(node => /^h[1-2]$/.test(node.name), document.children, true)
  const containsTitle = Boolean(heading && DomUtils.textContent(heading).trim().toLocaleLowerCase() === topic.title.trim().toLocaleLowerCase())
  const sections: ReadingSection[] = []
  if (!hasArticle) {
    const seen = new Set<string>()
    for (const [id, title, raw] of [
      ['overview', 'What you’ll learn', topic.summary], ['example', 'An everyday example', topic.example],
      ['simple', 'In simple terms', topic.simple_explanation], ['simple-example', 'Another example', topic.simple_example],
    ] as const) {
      const text = raw?.trim()
      if (text && !seen.has(text)) { sections.push({ id, title, text }); seen.add(text) }
    }
    if (topic.terms?.length) sections.push({ id: 'terms', title: 'Terms to know', terms: topic.terms })
  }
  return { html: hasArticle ? html : '', containsTitle, sections, media }
}

export function studyPrompts(topicTitle: string) {
  return [
    { label: 'Simple English', text: `Explain “${topicTitle}” in simple English, using short sentences and one familiar everyday analogy.` },
    { label: 'Real example', text: `Give me one clear real-world example of “${topicTitle}” and explain how each part maps to the concept.` },
    { label: 'How billing works', text: `Explain how billing works for “${topicTitle}” in simple English. Describe pay-as-you-go, what usage affects the cost, and give one clear everyday example.` },
  ]
}
