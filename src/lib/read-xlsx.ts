// A small reader for Excel files in the browser: the text of every sheet, nothing else.

type Entry = { method: number; start: number; size: number }

/** The files inside a zip, from its central directory. */
function zipEntries(bytes: Uint8Array): Map<string, Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('Not an Excel file')
  const entries = new Map<string, Entry>()
  let at = view.getUint32(end + 16, true)
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('Damaged file')
    const nameLength = view.getUint16(at + 28, true)
    const local = view.getUint32(at + 42, true)
    entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), {
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      start: local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true),
    })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return entries
}

async function readXml(bytes: Uint8Array, entry: Entry): Promise<Document> {
  const data = bytes.slice(entry.start, entry.start + entry.size)
  let text: string
  if (entry.method === 0) text = new TextDecoder().decode(data)
  else if (entry.method === 8) text = await new Response(new Response(data).body!.pipeThrough(new DecompressionStream('deflate-raw'))).text()
  else throw new Error('Unsupported file')
  return new DOMParser().parseFromString(text, 'application/xml')
}

const elements = (parent: Document | Element, name: string) => [...parent.getElementsByTagNameNS('*', name)]
/** Joined text of a string, leaving out phonetic guides. */
const textOf = (el: Element) => elements(el, 't').filter(t => t.parentElement?.localName !== 'rPh').map(t => t.textContent ?? '').join('')

/** "AB12" → 27 */
function columnIndex(ref: string): number {
  let n = 0
  for (const ch of ref.replace(/[^A-Z]/g, '')) n = n * 26 + ch.charCodeAt(0) - 64
  return n - 1
}

/** Every sheet as rows of trimmed cells. Throws when the file can't be read. */
export async function readXlsx(data: ArrayBuffer): Promise<string[][][]> {
  const bytes = new Uint8Array(data)
  const entries = zipEntries(bytes)
  const stringsEntry = entries.get('xl/sharedStrings.xml')
  const strings = stringsEntry ? elements(await readXml(bytes, stringsEntry), 'si').map(textOf) : []
  const names = [...entries.keys()].filter(n => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const sheets: string[][][] = []
  for (const name of names) {
    const doc = await readXml(bytes, entries.get(name)!)
    sheets.push(elements(doc, 'row').map(row => {
      const cells: string[] = []
      for (const c of elements(row, 'c')) {
        const type = c.getAttribute('t')
        const value = elements(c, 'v')[0]?.textContent ?? ''
        const ref = c.getAttribute('r')
        const i = ref ? columnIndex(ref) : cells.length
        while (cells.length < i) cells.push('')
        cells[i] = (type === 's' ? strings[Number(value)] ?? '' : type === 'inlineStr' ? textOf(c) : value).trim()
      }
      return cells
    }))
  }
  return sheets
}
