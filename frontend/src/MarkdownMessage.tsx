import type { ReactNode } from 'react'

function markdownInline(text: string): ReactNode[] {
  const tokens = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|(?<!\*)\*[^*\n]+\*(?!\*)|(?<!_)_[^_\n]+_(?!_)|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g
  const nodes: ReactNode[] = []
  let cursor = 0
  for (const match of text.matchAll(tokens)) {
    const value = match[0]
    const index = match.index ?? 0
    if (index > cursor) nodes.push(text.slice(cursor, index))
    if (value.startsWith('`')) nodes.push(<code key={`code-${index}`}>{value.slice(1, -1)}</code>)
    else if (value.startsWith('**') || value.startsWith('__')) nodes.push(<strong key={`strong-${index}`}>{value.slice(2, -2)}</strong>)
    else if (value.startsWith('[')) {
      const link = value.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/)
      if (link) nodes.push(<a key={`link-${index}`} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>)
      else nodes.push(value)
    } else nodes.push(<em key={`em-${index}`}>{value.slice(1, -1)}</em>)
    cursor = index + value.length
  }
  if (cursor < text.length) nodes.push(text.slice(cursor))
  return nodes
}

export default function MarkdownMessage({ content }: { content: string }) {
  const lines = content.replace(/\r/g, '').split('\n')
  const blocks: ReactNode[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) { index++; continue }
    if (/^\s*```/.test(line)) {
      const language = line.trim().slice(3).trim()
      const code: string[] = []; index++
      while (index < lines.length && !/^\s*```/.test(lines[index])) code.push(lines[index++])
      if (index < lines.length) index++
      blocks.push(<pre key={`pre-${index}`} data-language={language || undefined}><code>{code.join('\n')}</code></pre>)
      continue
    }
    const heading = line.match(/^\s{0,3}(#{1,4})\s+(.+?)\s*#*\s*$/)
    if (heading) {
      const level = heading[1].length
      const children = markdownInline(heading[2])
      blocks.push(level === 1 ? <h2 key={`h-${index}`}>{children}</h2> : level === 2 ? <h3 key={`h-${index}`}>{children}</h3> : <h4 key={`h-${index}`}>{children}</h4>)
      index++; continue
    }
    if (/^\s*([-*_])\1\1+\s*$/.test(line)) { blocks.push(<hr key={`hr-${index}`}/>); index++; continue }
    const tableSeparator = lines[index + 1]?.trim()
    if (line.includes('|') && tableSeparator && /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(tableSeparator)) {
      const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim())
      const headers = cells(line)
      index += 2
      const rows: string[][] = []
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) rows.push(cells(lines[index++]))
      blocks.push(<div className="lesson-chat-table-wrap" key={`table-${index}`}><table><thead><tr>{headers.map((cell, cellIndex) => <th key={cellIndex}>{markdownInline(cell)}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{headers.map((_, cellIndex) => <td key={cellIndex}>{markdownInline(row[cellIndex] ?? '')}</td>)}</tr>)}</tbody></table></div>)
      continue
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = []
      while (index < lines.length && /^\s*>/.test(lines[index])) quote.push(lines[index++].replace(/^\s*>\s?/, ''))
      blocks.push(<blockquote key={`quote-${index}`}>{quote.map((part, partIndex) => <p key={partIndex}>{markdownInline(part)}</p>)}</blockquote>)
      continue
    }
    const unordered = line.match(/^\s*[-*+]\s+(.+)/)
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)/)
    if (unordered || ordered) {
      const listItems: ReactNode[] = []
      const isOrdered = Boolean(ordered)
      while (index < lines.length) {
        const item = lines[index].match(isOrdered ? /^\s*\d+[.)]\s+(.+)/ : /^\s*[-*+]\s+(.+)/)
        if (!item) break
        listItems.push(<li key={`li-${index}`}>{markdownInline(item[1])}</li>); index++
      }
      blocks.push(isOrdered ? <ol key={`ol-${index}`}>{listItems}</ol> : <ul key={`ul-${index}`}>{listItems}</ul>)
      continue
    }
    const paragraph: string[] = [line.trim()]; index++
    while (index < lines.length && lines[index].trim() && !/^\s*(#{1,4}\s|```|>|[-*+]\s+|\d+[.)]\s+)/.test(lines[index])) paragraph.push(lines[index++].trim())
    blocks.push(<p key={`p-${index}`}>{paragraph.map((part, partIndex) => <span key={partIndex}>{partIndex > 0 && <br/>}{markdownInline(part)}</span>)}</p>)
  }
  return <div className="lesson-chat-markdown">{blocks}</div>
}

