/** Format a complete metadata block above the title without rewriting its values. */
export function formatLessonMetadata(html: string): string {
  if (typeof DOMParser === 'undefined') return html
  const document = new DOMParser().parseFromString(html, 'text/html')
  if (document.querySelector('.cloudpath-lesson-info')) return html
  const title = document.body.querySelector('h1')
  if (!title) return html
  const fields = [
    { label: 'Course notes', pattern: /^Cloud\s+Notes\b.{0,100}$/i },
    {
      label: 'Learning section',
      pattern: /^.{1,120}\s*\/\s*Topic\s+\d+\s+of\s+\d+$/i,
    },
    {
      label: 'Level & reading time',
      pattern:
        /^(beginner|intermediate|advanced)\s+lesson\s*[·•-]\s*\d+\s*(?:minute|min)s?\s+read$/i,
    },
  ]
  const matches = new Map<number, Element>()
  for (const element of document.body.querySelectorAll(
    'p,div,small,span,header,h2,h3',
  )) {
    if (!(element.compareDocumentPosition(title) & 4)) continue
    if (
      element.querySelector(
        'p,div,header,section,article,h1,h2,h3,ul,ol,table,img,video,figure',
      )
    )
      continue
    if ([...matches.values()].some((parent) => parent.contains(element)))
      continue
    const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim()
    const index = fields.findIndex((field) => field.pattern.test(text))
    if (index >= 0 && !matches.has(index)) matches.set(index, element)
  }
  // Leave partial or mixed content alone rather than guessing at the document structure.
  if (matches.size !== fields.length) return html
  const values = [...matches.values()]
  const parent = values[0].parentElement
  if (!parent || values.some((element) => element.parentElement !== parent))
    return html
  const siblings = [...parent.childNodes]
  const start = siblings.indexOf(values[0])
  const end = siblings.indexOf(values[values.length - 1])
  if (
    siblings
      .slice(start, end + 1)
      .some(
        (node) =>
          !values.includes(node as Element) &&
          (node.nodeType === 1 || node.textContent?.trim()),
      )
  )
    return html

  const section = document.createElement('div')
  section.className = 'cloudpath-lesson-info'
  section.setAttribute('role', 'group')
  section.setAttribute('aria-label', 'Lesson information')
  parent.insertBefore(section, values[0])
  for (const [index, element] of matches) {
    const item = document.createElement('div')
    item.className = 'cloudpath-lesson-info-item'
    const label = document.createElement('span')
    label.className = 'cloudpath-lesson-info-label'
    label.textContent = fields[index].label
    const value = document.createElement('div')
    value.className = 'cloudpath-lesson-info-value'
    value.append(element)
    item.append(label, value)
    section.append(item)
  }
  return document.documentElement.outerHTML
}
