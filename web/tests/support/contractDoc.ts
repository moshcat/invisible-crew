// Reads docs/api.md (the Contract) for tests: its JSON examples, its endpoint
// index, and a structural comparison of a response against an example.
// Test-only: imported by test files, never by app code.

import apiDoc from '../../../docs/api.md?raw'

/** One fenced ```json block of docs/api.md. */
export type ContractBlock = {
  /** The `###` heading the block sits under, e.g. `GET /crew` or `Shared shapes`. */
  heading: string
  /** The last bold label (`**...**` line) before the block under the same heading, or `''`. */
  label: string
  /** The last non-empty line before the block. */
  caption: string
  /** 1-based line of the opening fence. */
  line: number
  json: unknown
}

export type ContractEndpoint = {
  method: string
  /** Path as written in the index, e.g. `/events/{slug}/today`. */
  path: string
  /** `Public`, `Organizer`, or `Organizer, then Public`. */
  auth: string
  kind: string
}

const lines = apiDoc.split(/\r?\n/)

/** `### \`GET /crew\`: Public` gives `GET /crew`; other headings give their text. */
function headingText(line: string): string {
  const text = line.replace(/^#+\s*/, '')
  const code = /^`([^`]+)`/.exec(text)
  return code === null ? text : code[1]
}

function parseBlocks(): ContractBlock[] {
  const blocks: ContractBlock[] = []
  let heading = ''
  let label = ''
  let caption = ''
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^#{1,3} /.test(line)) {
      heading = headingText(line)
      label = ''
      caption = ''
      continue
    }
    if (line.startsWith('```')) {
      const start = i
      const body: string[] = []
      for (i += 1; i < lines.length && !lines[i].startsWith('```'); i += 1) body.push(lines[i])
      if (line.trim() === '```json') {
        blocks.push({ heading, label, caption, line: start + 1, json: JSON.parse(body.join('\n')) })
      }
      continue
    }
    if (line.trim() === '') continue
    caption = line
    if (line.startsWith('**')) label = line
  }
  return blocks
}

const blocks = parseBlocks()

/**
 * The one JSON example under `heading` whose label (or, with `byCaption`, its
 * caption) starts with `prefix`. Throws when there is not exactly one, so a
 * contract edit that moves an example fails loudly instead of testing nothing.
 */
export function contractExample(heading: string, prefix: string, byCaption = false): unknown {
  const matches = blocks.filter((b) => b.heading === heading && (byCaption ? b.caption : b.label).startsWith(prefix))
  if (matches.length !== 1) {
    throw new Error(`docs/api.md: expected one example under "${heading}" starting "${prefix}", found ${matches.length}`)
  }
  return structuredClone(matches[0].json)
}

/** The rows of the "Endpoint index" table. */
export function contractEndpoints(): ContractEndpoint[] {
  const start = lines.findIndex((line) => line.trim() === '## Endpoint index')
  if (start === -1) throw new Error('docs/api.md: no "Endpoint index" section')
  const endpoints: ContractEndpoint[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break
    const row = /^\|\s*(GET|POST|PUT|PATCH|DELETE)\s*\|\s*`([^`]+)`\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/.exec(line)
    if (row !== null) endpoints.push({ method: row[1], path: row[2], auth: row[3], kind: row[4] })
  }
  return endpoints
}

// ---------------------------------------------------------------------------
// Structural comparison
// ---------------------------------------------------------------------------

type Shape =
  | { t: 'null' }
  | { t: 'any' }
  | { t: 'string' | 'number' | 'boolean' }
  | { t: 'array'; item: Shape | null }
  | { t: 'object'; keys: Map<string, Shape> }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Combines two shapes seen for the same position, e.g. the items of one array. */
function merge(a: Shape | null, b: Shape | null): Shape | null {
  if (a === null || a.t === 'null') return b ?? a
  if (b === null || b.t === 'null') return a
  if (a.t === 'array' && b.t === 'array') return { t: 'array', item: merge(a.item, b.item) }
  if (a.t === 'object' && b.t === 'object') {
    const keys = new Map(a.keys)
    for (const [key, shape] of b.keys) keys.set(key, merge(keys.get(key) ?? null, shape) ?? shape)
    return { t: 'object', keys }
  }
  return a.t === b.t ? a : { t: 'any' }
}

function shapeOf(value: unknown): Shape {
  if (value === null) return { t: 'null' }
  if (Array.isArray(value)) {
    return { t: 'array', item: value.reduce<Shape | null>((acc, item) => merge(acc, shapeOf(item)), null) }
  }
  if (isObject(value)) return { t: 'object', keys: new Map(Object.entries(value).map(([k, v]) => [k, shapeOf(v)])) }
  const type = typeof value
  if (type === 'string' || type === 'number' || type === 'boolean') return { t: type }
  return { t: 'any' }
}

/** `phases[3].sessions[0].id` becomes `phases[].sessions[].id`, the form `ignore` uses. */
function patternOf(path: string): string {
  return path.replace(/\[\d+\]/g, '[]')
}

function compare(actual: unknown, shape: Shape, path: string, ignore: ReadonlySet<string>, out: string[]): void {
  if (ignore.has(patternOf(path))) return
  // A null in the example means the field is nullable; a null in the response is allowed
  // wherever the example has a value, because examples show one case of a nullable field.
  if (shape.t === 'null' || shape.t === 'any' || actual === null) return
  const where = path === '' ? '(root)' : path
  switch (shape.t) {
    case 'string':
    case 'number':
    case 'boolean':
      if (typeof actual !== shape.t) out.push(`${where}: expected ${shape.t}, got ${JSON.stringify(actual)}`)
      return
    case 'array':
      if (!Array.isArray(actual)) {
        out.push(`${where}: expected an array`)
        return
      }
      if (shape.item !== null) actual.forEach((item, i) => compare(item, shape.item as Shape, `${path}[${i}]`, ignore, out))
      return
    case 'object': {
      if (!isObject(actual)) {
        out.push(`${where}: expected an object`)
        return
      }
      const prefix = path === '' ? '' : `${path}.`
      for (const key of shape.keys.keys()) {
        if (!Object.hasOwn(actual, key) && !ignore.has(patternOf(`${prefix}${key}`))) out.push(`${prefix}${key}: missing`)
      }
      for (const [key, value] of Object.entries(actual)) {
        const child = shape.keys.get(key)
        if (child === undefined) {
          if (!ignore.has(patternOf(`${prefix}${key}`))) out.push(`${prefix}${key}: not in the contract example`)
        } else compare(value, child, `${prefix}${key}`, ignore, out)
      }
    }
  }
}

/**
 * Differences between `actual` and the structure of `example`: missing keys,
 * keys the example does not have (mock-only fields), and primitive type
 * changes. Array items are compared with the merged shape of all example
 * items. `ignore` lists free-form paths such as `plugins[].config` or `counts`.
 * Returns `[]` when the shapes match.
 */
export function shapeMismatches(actual: unknown, example: unknown, ignore: readonly string[] = []): string[] {
  const out: string[] = []
  compare(actual, shapeOf(example), '', new Set(ignore), out)
  return out
}
