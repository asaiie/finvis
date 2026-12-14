/**
 * A small XML reader, just enough for the files inside an .xlsx (which are machine-written and regular).
 * Works the same in the browser and in tests, which have no DOMParser.
 *
 * Namespace prefixes are dropped ("x:c" is read as "c"): some writers use them, most don't.
 */

export type XmlElement = { name: string; attrs: Record<string, string>; children: XmlElement[]; text: string }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[e] ?? whole
  })
}

const localName = (name: string) => name.slice(name.indexOf(':') + 1)

const ATTR = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g

/** Parses a document and returns its root element. Throws if it isn't XML this reader understands. */
export function parseXml(xml: string): XmlElement {
  const root: XmlElement = { name: '#root', attrs: {}, children: [], text: '' }
  const stack: XmlElement[] = [root]
  let i = 0
  while (i < xml.length) {
    const lt = xml.indexOf('<', i)
    const top = stack[stack.length - 1]
    if (lt === -1) {
      top.text += decodeEntities(xml.slice(i))
      break
    }
    if (lt > i) top.text += decodeEntities(xml.slice(i, lt))

    if (xml.startsWith('<?', lt)) {
      i = end(xml, '?>', lt)
    } else if (xml.startsWith('<!--', lt)) {
      i = end(xml, '-->', lt)
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const close = end(xml, ']]>', lt)
      top.text += xml.slice(lt + 9, close - 3)
      i = close
    } else if (xml.startsWith('<!', lt)) {
      i = end(xml, '>', lt)
    } else if (xml[lt + 1] === '/') {
      const close = end(xml, '>', lt)
      const name = localName(xml.slice(lt + 2, close - 1).trim())
      if (stack.length < 2 || top.name !== name) throw new Error(`Unexpected </${name}>`)
      stack.pop()
      i = close
    } else {
      const close = end(xml, '>', lt)
      const selfClosing = xml[close - 2] === '/'
      const inner = xml.slice(lt + 1, close - (selfClosing ? 2 : 1))
      const nameEnd = inner.search(/[\s/]|$/)
      const element: XmlElement = { name: localName(inner.slice(0, nameEnd)), attrs: {}, children: [], text: '' }
      for (const m of inner.slice(nameEnd).matchAll(ATTR)) element.attrs[localName(m[1])] = decodeEntities(m[3] ?? m[4])
      top.children.push(element)
      if (!selfClosing) stack.push(element)
      i = close
    }
  }
  if (stack.length !== 1 || root.children.length !== 1) throw new Error('Not a complete XML document')
  return root.children[0]
}

function end(xml: string, token: string, from: number): number {
  const at = xml.indexOf(token, from)
  if (at === -1) throw new Error('Not a complete XML document')
  return at + token.length
}

/** Direct children with this name. */
export const childrenNamed = (e: XmlElement | undefined, name: string): XmlElement[] => e?.children.filter((c) => c.name === name) ?? []
export const child = (e: XmlElement | undefined, name: string): XmlElement | undefined => e?.children.find((c) => c.name === name)

/** All the text inside an element, its descendants' included (e.g. a rich-text string split into runs). */
export function allText(e: XmlElement): string {
  return e.text + e.children.map(allText).join('')
}
